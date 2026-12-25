import type * as N3 from "n3";
import type { PrefixMap } from "./prefixes";

const RDF_NS = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";

/** Thrown when the data can't be written as RDF/XML, with a message for the user */
export class RdfXmlError extends Error {}

// XML 1.0 NameStartChar / NameChar without ":" (NCName), as character classes for a non-unicode RegExp
const NAME_START =
  "A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD";
const NAME_CHAR = NAME_START + "\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040";
const IS_NAME_START = new RegExp(`[${NAME_START}]`);
const IS_NAME_CHAR = new RegExp(`[${NAME_CHAR}]`);
const NCNAME = new RegExp(`^[${NAME_START}][${NAME_CHAR}]*$`);
// Characters XML 1.0 can't hold at all, not even escaped
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/;

/**
 * Split a predicate IRI into namespace and local name, where the local name is the longest valid NCName at the end.
 * Returns undefined when the IRI ends in something that can't start an XML name (a digit, `/`, `#`, ...).
 */
export function splitIri(iri: string): [string, string] | undefined {
  let start = iri.length;
  while (start > 0 && IS_NAME_CHAR.test(iri[start - 1])) start--;
  while (start < iri.length && !IS_NAME_START.test(iri[start])) start++;
  if (start >= iri.length || start === 0) return undefined;
  return [iri.slice(0, start), iri.slice(start)];
}

function escapeText(text: string): string {
  if (INVALID_XML_CHARS.test(text)) {
    throw new RdfXmlError("A literal contains a control character that XML can't hold. Use another format.");
  }
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#13;");
}

function escapeAttribute(text: string): string {
  return escapeText(text).replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\t/g, "&#9;");
}

/**
 * Serialize quads as RDF/XML: one `rdf:Description` per subject with its properties. Named graphs are merged,
 * since RDF/XML has none. Throws an [[RdfXmlError]] for a predicate that can't be written as an XML element name.
 */
export function writeRdfXml(quads: readonly N3.Quad[], prefixes: PrefixMap): string {
  // namespace -> prefix label; rdf is fixed
  const labels = new Map<string, string>([[RDF_NS, "rdf"]]);
  const usedLabels = new Set(["rdf", "xml"]);
  for (const [label, namespace] of Object.entries(prefixes)) {
    if (labels.has(namespace) || usedLabels.has(label) || !NCNAME.test(label) || /^xml/i.test(label)) continue;
    labels.set(namespace, label);
    usedLabels.add(label);
  }
  const declared = new Map<string, string>([[RDF_NS, "rdf"]]);
  let generated = 0;
  const qname = (iri: string): string => {
    const split = splitIri(iri);
    if (!split) {
      throw new RdfXmlError(
        `The property <${iri}> can't be written in RDF/XML, because its IRI doesn't end in a valid XML name. Use another format, such as Turtle.`,
      );
    }
    const [namespace, local] = split;
    let label = declared.get(namespace);
    if (!label) {
      label = labels.get(namespace);
      while (!label || (usedLabels.has(label) && !labels.has(namespace))) label = `ns${++generated}`;
      usedLabels.add(label);
      declared.set(namespace, label);
    }
    return `${label}:${local}`;
  };

  // Blank node labels become valid, stable rdf:nodeID values
  const nodeIds = new Map<string, string>();
  const nodeId = (term: N3.Term) => {
    let found = nodeIds.get(term.value);
    if (!found) nodeIds.set(term.value, (found = `b${nodeIds.size}`));
    return found;
  };

  // Group by subject, in first-seen order, and drop duplicates created by merging graphs
  const subjects = new Map<string, { subject: N3.Term; lines: string[]; seen: Set<string> }>();
  for (const quad of quads) {
    const key = `${quad.subject.termType}|${quad.subject.value}`;
    let entry = subjects.get(key);
    if (!entry) subjects.set(key, (entry = { subject: quad.subject, lines: [], seen: new Set() }));
    const object = quad.object;
    const tripleKey = `${quad.predicate.value} ${object.termType} ${object.value} ${
      object.termType === "Literal"
        ? `${(object as N3.Literal).language}|${(object as N3.Literal).datatype?.value}`
        : ""
    }`;
    if (entry.seen.has(tripleKey)) continue;
    entry.seen.add(tripleKey);

    const element = qname(quad.predicate.value);
    if (object.termType === "NamedNode") {
      entry.lines.push(`    <${element} rdf:resource="${escapeAttribute(object.value)}"/>`);
    } else if (object.termType === "BlankNode") {
      entry.lines.push(`    <${element} rdf:nodeID="${nodeId(object)}"/>`);
    } else {
      const literal = object as N3.Literal;
      const datatype = literal.datatype?.value;
      let attributes = "";
      if (literal.language) attributes = ` xml:lang="${escapeAttribute(literal.language)}"`;
      else if (datatype && datatype !== XSD_STRING) attributes = ` rdf:datatype="${escapeAttribute(datatype)}"`;
      entry.lines.push(`    <${element}${attributes}>${escapeText(literal.value)}</${element}>`);
    }
  }

  const body: string[] = [];
  for (const { subject, lines } of subjects.values()) {
    const about =
      subject.termType === "BlankNode"
        ? `rdf:nodeID="${nodeId(subject)}"`
        : `rdf:about="${escapeAttribute(subject.value)}"`;
    body.push(`  <rdf:Description ${about}>`, ...lines, "  </rdf:Description>");
  }

  const namespaces = [...declared].map(([namespace, label]) => `\n    xmlns:${label}="${escapeAttribute(namespace)}"`);
  return ['<?xml version="1.0" encoding="utf-8"?>', `<rdf:RDF${namespaces.join("")}>`, ...body, "</rdf:RDF>", ""].join(
    "\n",
  );
}
