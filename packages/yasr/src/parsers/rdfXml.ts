/**
 * A small RDF/XML parser (https://www.w3.org/TR/rdf-syntax-grammar/) on top of the browser's DOMParser, so that
 * CONSTRUCT / DESCRIBE results in RDF/XML can be shown and converted without a parser library in the bundle.
 * Covers what endpoints write: node elements (typed or rdf:Description), rdf:about / rdf:ID / rdf:nodeID,
 * property attributes, rdf:resource, rdf:datatype, xml:lang, xml:base, rdf:li, nested nodes and
 * rdf:parseType Resource / Literal / Collection. Reification of statements (rdf:ID on a property) is not produced.
 */
import * as N3 from "n3";

const { namedNode, blankNode, literal, quad } = N3.DataFactory;

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const XML_NS = "http://www.w3.org/XML/1998/namespace";
const XMLNS_NS = "http://www.w3.org/2000/xmlns/";
const RDF_TYPE = namedNode(RDF + "type");
const RDF_FIRST = namedNode(RDF + "first");
const RDF_REST = namedNode(RDF + "rest");
const RDF_NIL = namedNode(RDF + "nil");
const XML_LITERAL = namedNode(RDF + "XMLLiteral");

/** rdf: attributes that are syntax, not properties */
const SYNTAX_ATTRIBUTES = new Set(["about", "ID", "nodeID", "resource", "datatype", "parseType", "bagID", "aboutEach"]);

export interface RdfXmlEnvironment {
  DOMParser: { new (): DOMParser };
  XMLSerializer: { new (): XMLSerializer };
}

export interface ParsedRdf {
  quads: N3.Quad[];
  prefixes: { [label: string]: string };
}

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const CDATA_SECTION_NODE = 4;

function resolve(iri: string, base: string | undefined): string {
  if (!base || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(iri)) return iri;
  try {
    return new URL(iri, base).href;
  } catch {
    return iri;
  }
}

function elementChildren(el: Element): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const node = el.childNodes[i];
    if (node.nodeType === ELEMENT_NODE) out.push(node as Element);
  }
  return out;
}

function textContent(el: Element): string {
  let text = "";
  for (let i = 0; i < el.childNodes.length; i++) {
    const node = el.childNodes[i];
    if (node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE) text += node.nodeValue ?? "";
  }
  return text;
}

function iriOf(el: Element | Attr): string {
  return (el.namespaceURI ?? "") + (el.localName ?? "");
}

export function parseRdfXml(text: string, env?: Partial<RdfXmlEnvironment>): ParsedRdf {
  const Parser = env?.DOMParser ?? DOMParser;
  const Serializer = env?.XMLSerializer ?? XMLSerializer;
  let errorMessage: string | undefined;
  // xmldom reports errors through a callback, browsers through a <parsererror> element
  const doc = new (Parser as any)({
    onError: (level: string, message: string) => {
      if (level !== "warning") errorMessage ??= message;
    },
  }).parseFromString(text, "application/xml") as Document;
  const root = doc?.documentElement;
  const parserError = root?.getElementsByTagName?.("parsererror")?.[0];
  if (!root || errorMessage || parserError || root.localName === "parsererror") {
    throw new Error(`Invalid XML: ${(errorMessage || parserError?.textContent || "can't parse the response").trim()}`);
  }

  const quads: N3.Quad[] = [];
  const prefixes: { [label: string]: string } = {};
  let bnodeCount = 0;
  const freshBlank = () => blankNode(`rx${bnodeCount++}`);
  const nodeIds = new Map<string, N3.BlankNode>();
  const namedBlank = (id: string) => {
    let node = nodeIds.get(id);
    if (!node) nodeIds.set(id, (node = blankNode(`rxn_${id}`)));
    return node;
  };
  const emit = (s: N3.Quad_Subject, p: N3.NamedNode, o: N3.Quad_Object) => quads.push(quad(s, p, o));

  const collectPrefixes = (el: Element) => {
    for (let i = 0; i < el.attributes.length; i++) {
      const attr = el.attributes[i];
      if (attr.prefix === "xmlns" && attr.localName && attr.value && !(attr.localName in prefixes)) {
        prefixes[attr.localName] = attr.value;
      }
    }
  };
  const scope = (el: Element, base: string | undefined, lang: string) => {
    collectPrefixes(el);
    const xmlBase = el.getAttributeNS(XML_NS, "base");
    const xmlLang = el.hasAttributeNS(XML_NS, "lang") ? el.getAttributeNS(XML_NS, "lang") || "" : lang;
    return { base: xmlBase ? resolve(xmlBase, base) : base, lang: xmlLang };
  };
  const rdfAttr = (el: Element, name: string) => (el.hasAttributeNS(RDF, name) ? el.getAttributeNS(RDF, name) : null);
  /** Attributes that are properties (not rdf: syntax, xml:, or namespace declarations) */
  const propertyAttributes = (el: Element): Attr[] => {
    const out: Attr[] = [];
    for (let i = 0; i < el.attributes.length; i++) {
      const attr = el.attributes[i];
      const ns = attr.namespaceURI;
      if (!ns || ns === XML_NS || ns === XMLNS_NS || attr.prefix === "xmlns" || attr.name === "xmlns") continue;
      if (ns === RDF && SYNTAX_ATTRIBUTES.has(attr.localName)) continue;
      out.push(attr);
    }
    return out;
  };
  const addPropertyAttributes = (el: Element, subject: N3.Quad_Subject, lang: string) => {
    for (const attr of propertyAttributes(el)) {
      if (attr.namespaceURI === RDF && attr.localName === "type") emit(subject, RDF_TYPE, namedNode(attr.value));
      else emit(subject, namedNode(iriOf(attr)), literal(attr.value, lang || undefined));
    }
  };

  const nodeElement = (el: Element, parentBase: string | undefined, parentLang: string): N3.Quad_Subject => {
    const { base, lang } = scope(el, parentBase, parentLang);
    const about = rdfAttr(el, "about");
    const id = rdfAttr(el, "ID");
    const nodeId = rdfAttr(el, "nodeID");
    const subject: N3.Quad_Subject =
      about !== null
        ? namedNode(resolve(about, base))
        : id !== null
          ? namedNode(resolve("#" + id, base))
          : nodeId !== null
            ? namedBlank(nodeId)
            : freshBlank();
    if (!(el.namespaceURI === RDF && el.localName === "Description")) emit(subject, RDF_TYPE, namedNode(iriOf(el)));
    addPropertyAttributes(el, subject, lang);
    let li = 1;
    for (const child of elementChildren(el)) {
      const isLi = child.namespaceURI === RDF && child.localName === "li";
      propertyElement(child, subject, isLi ? namedNode(`${RDF}_${li++}`) : namedNode(iriOf(child)), base, lang);
    }
    return subject;
  };

  const propertyElement = (
    el: Element,
    subject: N3.Quad_Subject,
    predicate: N3.NamedNode,
    parentBase: string | undefined,
    parentLang: string,
  ) => {
    const { base, lang } = scope(el, parentBase, parentLang);
    const parseType = rdfAttr(el, "parseType");
    const children = elementChildren(el);

    if (parseType === "Resource") {
      const object = freshBlank();
      emit(subject, predicate, object);
      let li = 1;
      for (const child of children) {
        const isLi = child.namespaceURI === RDF && child.localName === "li";
        propertyElement(child, object, isLi ? namedNode(`${RDF}_${li++}`) : namedNode(iriOf(child)), base, lang);
      }
      return;
    }
    if (parseType === "Collection") {
      const items = children.map((child) => nodeElement(child, base, lang));
      let head: N3.Quad_Object = RDF_NIL;
      const cells = items.map(() => freshBlank());
      if (cells.length) head = cells[0];
      emit(subject, predicate, head);
      cells.forEach((cell, i) => {
        emit(cell, RDF_FIRST, items[i]);
        emit(cell, RDF_REST, i + 1 < cells.length ? cells[i + 1] : RDF_NIL);
      });
      return;
    }
    if (parseType !== null) {
      // "Literal" and any other parse type: the content as an XML literal
      const serializer = new Serializer();
      let xml = "";
      for (let i = 0; i < el.childNodes.length; i++) xml += serializer.serializeToString(el.childNodes[i]);
      emit(subject, predicate, literal(xml, XML_LITERAL));
      return;
    }
    if (children.length) {
      emit(subject, predicate, nodeElement(children[0], base, lang));
      return;
    }

    const resource = rdfAttr(el, "resource");
    const nodeId = rdfAttr(el, "nodeID");
    const datatype = rdfAttr(el, "datatype");
    const extra = propertyAttributes(el);
    if (resource !== null || nodeId !== null || (extra.length && datatype === null && !textContent(el))) {
      const object: N3.Quad_Subject =
        resource !== null ? namedNode(resolve(resource, base)) : nodeId !== null ? namedBlank(nodeId) : freshBlank();
      emit(subject, predicate, object);
      addPropertyAttributes(el, object, lang);
      return;
    }
    const value = textContent(el);
    if (datatype !== null) emit(subject, predicate, literal(value, namedNode(resolve(datatype, base))));
    else emit(subject, predicate, literal(value, lang || undefined));
  };

  const { base, lang } = scope(root, undefined, "");
  if (root.namespaceURI === RDF && root.localName === "RDF") {
    for (const child of elementChildren(root)) nodeElement(child, base, lang);
  } else {
    nodeElement(root, undefined, "");
  }
  return { quads, prefixes };
}
