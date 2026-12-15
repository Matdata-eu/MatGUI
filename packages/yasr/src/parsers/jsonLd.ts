/**
 * A small JSON-LD to RDF reader for what SPARQL endpoints return for CONSTRUCT / DESCRIBE: expanded or compacted
 * documents with inline contexts. Supports prefixes and terms (`@id`, `@type` incl. `@id`/`@vocab`, `@language`,
 * `@container` `@list`/`@set`/`@language`, `@reverse`), `@vocab`, `@base`, `@language`, embedded contexts,
 * `@graph` (default and named), `@reverse`, `@list`, `@set`, value objects and native numbers and booleans.
 * Remote contexts (a context given as a URL) are not fetched: such a document is refused with a clear message.
 */
import * as N3 from "n3";
import type { ParsedRdf } from "./rdfXml";

const { namedNode, blankNode, literal, quad, defaultGraph } = N3.DataFactory;

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const RDF_TYPE = namedNode(RDF + "type");
const RDF_FIRST = namedNode(RDF + "first");
const RDF_REST = namedNode(RDF + "rest");
const RDF_NIL = namedNode(RDF + "nil");

interface TermDefinition {
  id?: string;
  type?: string;
  language?: string | null;
  container?: string[];
  reverse?: boolean;
}

interface Context {
  terms: { [term: string]: TermDefinition };
  vocab?: string;
  base?: string;
  language?: string;
}

type Graph = N3.Quad_Graph;

const isAbsoluteIri = (value: string) => /^[A-Za-z][A-Za-z0-9+.-]*:/.test(value);
const isKeyword = (value: string) => value.startsWith("@");

/** JSON-LD's canonical lexical form of a double, e.g. 1.1 -> "1.1E0" */
export function canonicalDouble(value: number): string {
  if (!isFinite(value)) return value > 0 ? "INF" : value < 0 ? "-INF" : "NaN";
  const [mantissa, exponent] = value.toExponential().split("e");
  const digits = mantissa.includes(".") ? mantissa.replace(/0+$/, "").replace(/\.$/, ".0") : mantissa + ".0";
  return `${digits}E${Number(exponent)}`;
}

export function parseJsonLd(input: string | object): ParsedRdf {
  const doc = typeof input === "string" ? JSON.parse(input) : input;
  const quads: N3.Quad[] = [];
  const prefixes: { [label: string]: string } = {};
  let bnodeCount = 0;
  const bnodes = new Map<string, N3.BlankNode>();
  const blank = (label?: string) => {
    if (!label) return blankNode(`jl${bnodeCount++}`);
    let node = bnodes.get(label);
    if (!node) bnodes.set(label, (node = blankNode(`jl_${label.replace(/[^A-Za-z0-9_-]/g, "_")}_${bnodes.size}`)));
    return node;
  };

  const expandIri = (value: string, ctx: Context, vocab: boolean, local?: { [term: string]: unknown }): string => {
    if (isKeyword(value)) return value;
    if (local && value in local && !(value in ctx.terms)) defineTerm(ctx, value, local[value], local);
    const term = ctx.terms[value];
    if (vocab && term && term.id !== undefined) return term.id;
    const colon = value.indexOf(":");
    if (colon > 0) {
      const prefix = value.slice(0, colon);
      const suffix = value.slice(colon + 1);
      if (prefix === "_" || suffix.startsWith("//")) return value;
      if (local && prefix in local && !(prefix in ctx.terms)) defineTerm(ctx, prefix, local[prefix], local);
      const prefixTerm = ctx.terms[prefix];
      if (prefixTerm?.id !== undefined) return prefixTerm.id + suffix;
      return value;
    }
    if (vocab && ctx.vocab !== undefined) return ctx.vocab + value;
    if (!vocab && ctx.base) {
      try {
        return new URL(value, ctx.base).href;
      } catch {}
    }
    return value;
  };

  const defineTerm = (ctx: Context, term: string, definition: unknown, local: { [term: string]: unknown }) => {
    if (definition === null) {
      ctx.terms[term] = {};
      return;
    }
    ctx.terms[term] = {}; // guards against cycles
    if (typeof definition === "string") {
      ctx.terms[term] = { id: expandIri(definition, ctx, true, local) };
      return;
    }
    if (typeof definition !== "object") return;
    const def = definition as { [key: string]: any };
    const result: TermDefinition = {};
    if (typeof def["@reverse"] === "string") {
      result.id = expandIri(def["@reverse"], ctx, true, local);
      result.reverse = true;
    } else if (typeof def["@id"] === "string") {
      result.id = expandIri(def["@id"], ctx, true, local);
    } else if (def["@id"] === undefined) {
      result.id = term.includes(":")
        ? expandIri(term, ctx, true, local)
        : ctx.vocab !== undefined
          ? ctx.vocab + term
          : undefined;
    }
    if (typeof def["@type"] === "string") {
      result.type = isKeyword(def["@type"]) ? def["@type"] : expandIri(def["@type"], ctx, true, local);
    }
    if ("@language" in def) result.language = def["@language"] === null ? null : String(def["@language"]).toLowerCase();
    if (def["@container"] !== undefined) result.container = [].concat(def["@container"]);
    ctx.terms[term] = result;
  };

  const processContext = (active: Context, local: unknown, isTopLevel: boolean): Context => {
    const contexts = Array.isArray(local) ? local : [local];
    let result: Context = { ...active, terms: { ...active.terms } };
    for (const item of contexts) {
      if (item === null) {
        result = { terms: {} };
        continue;
      }
      if (typeof item === "string") {
        throw new Error(
          `This JSON-LD response uses a remote context (${item}), which MatGUI doesn't load. Ask for Turtle instead, or use an endpoint that inlines its context.`,
        );
      }
      if (typeof item !== "object") continue;
      const def = item as { [key: string]: unknown };
      if ("@base" in def)
        result.base = def["@base"] === null ? undefined : resolveBase(String(def["@base"]), result.base);
      if ("@vocab" in def)
        result.vocab = def["@vocab"] === null ? undefined : expandIri(String(def["@vocab"]), result, true);
      if ("@language" in def)
        result.language = def["@language"] === null ? undefined : String(def["@language"]).toLowerCase();
      const pending = Object.keys(def).filter((key) => !isKeyword(key));
      for (const key of pending) delete result.terms[key];
      for (const key of pending) if (!(key in result.terms)) defineTerm(result, key, def[key], def);
      if (isTopLevel) {
        for (const key of pending) {
          const value = def[key];
          const iri = typeof value === "string" ? value : (value as { [k: string]: unknown })?.["@id"];
          const isPrefix =
            (typeof value === "string" && /[/#:?]$/.test(value)) ||
            (typeof value === "object" && (value as { [k: string]: unknown })?.["@prefix"] === true);
          if (isPrefix && typeof iri === "string" && !key.includes(":") && !(key in prefixes)) {
            prefixes[key] = result.terms[key]?.id ?? iri;
          }
        }
      }
    }
    return result;
  };

  const resolveBase = (value: string, base: string | undefined) => {
    if (isAbsoluteIri(value) || !base) return value;
    try {
      return new URL(value, base).href;
    } catch {
      return value;
    }
  };

  const toSubject = (id: string): N3.Quad_Subject => (id.startsWith("_:") ? blank(id.slice(2)) : namedNode(id));

  const makeList = (items: unknown[], ctx: Context, graph: Graph, def?: TermDefinition): N3.Quad_Object => {
    const objects = items.flatMap((item) => toObjects(item, ctx, graph, def));
    if (!objects.length) return RDF_NIL;
    const cells = objects.map(() => blank());
    cells.forEach((cell, i) => {
      quads.push(quad(cell, RDF_FIRST, objects[i], graph));
      quads.push(quad(cell, RDF_REST, i + 1 < cells.length ? cells[i + 1] : RDF_NIL, graph));
    });
    return cells[0];
  };

  /** The RDF objects for one JSON value of a property with term definition `def` */
  const toObjects = (value: unknown, ctx: Context, graph: Graph, def?: TermDefinition): N3.Quad_Object[] => {
    if (value === null || value === undefined) return [];
    if (Array.isArray(value)) {
      if (def?.container?.includes("@list")) return [makeList(value, ctx, graph)];
      return value.flatMap((item) => toObjects(item, ctx, graph, def));
    }
    if (typeof value === "string") {
      if (def?.type === "@id") return [toSubject(expandIri(value, ctx, false))];
      if (def?.type === "@vocab") return [toSubject(expandIri(value, ctx, true))];
      if (def?.type && !isKeyword(def.type)) return [literal(value, namedNode(def.type))];
      const language = def && def.language !== undefined ? def.language : ctx.language;
      return [language ? literal(value, language) : literal(value)];
    }
    if (typeof value === "number" || typeof value === "boolean") {
      if (def?.type && !isKeyword(def.type)) return [literal(String(value), namedNode(def.type))];
      if (typeof value === "boolean") return [literal(String(value), namedNode(XSD + "boolean"))];
      if (Number.isInteger(value) && Math.abs(value) < 1e21)
        return [literal(String(value), namedNode(XSD + "integer"))];
      return [literal(canonicalDouble(value), namedNode(XSD + "double"))];
    }
    if (typeof value !== "object") return [];
    const obj = value as { [key: string]: any };
    const keyword = (name: string) => {
      const key = Object.keys(obj).find((k) => k === name || expandIri(k, ctx, true) === name);
      return key === undefined ? undefined : obj[key];
    };
    if (keyword("@value") !== undefined) {
      const raw = keyword("@value");
      if (raw === null) return [];
      const type = keyword("@type");
      const language = keyword("@language");
      if (typeof type === "string")
        return [
          literal(
            typeof raw === "number" && type === XSD + "double" ? canonicalDouble(raw) : String(raw),
            namedNode(expandIri(type, ctx, true)),
          ),
        ];
      if (typeof language === "string") return [literal(String(raw), language.toLowerCase())];
      return toObjects(raw, ctx, graph);
    }
    if (keyword("@list") !== undefined) {
      const list = keyword("@list");
      return [makeList(Array.isArray(list) ? list : [list], ctx, graph, def && { ...def, container: [] })];
    }
    if (keyword("@set") !== undefined) return toObjects(keyword("@set"), ctx, graph, def && { ...def, container: [] });
    if (def?.container?.includes("@language")) {
      return Object.entries(obj).flatMap(([lang, texts]) =>
        ([] as unknown[])
          .concat(texts)
          .filter((t) => typeof t === "string")
          .map((t) => literal(t as string, lang.toLowerCase())),
      );
    }
    return [processNode(obj, ctx, graph)];
  };

  /** Write a node object's triples into `graph` and return its subject */
  const processNode = (obj: { [key: string]: any }, parentCtx: Context, graph: Graph): N3.Quad_Subject => {
    const ctx = "@context" in obj ? processContext(parentCtx, obj["@context"], false) : parentCtx;
    const keys = Object.keys(obj);
    const keyFor = (name: string) =>
      keys.find((k) => k === name || (!isKeyword(k) && expandIri(k, ctx, true) === name));
    const idKey = keyFor("@id");
    const subject = idKey && typeof obj[idKey] === "string" ? toSubject(expandIri(obj[idKey], ctx, false)) : blank();

    for (const key of keys) {
      const value = obj[key];
      const expanded = isKeyword(key) ? key : expandIri(key, ctx, true);
      if (expanded === "@type") {
        for (const type of ([] as unknown[]).concat(value)) {
          if (typeof type === "string")
            quads.push(quad(subject, RDF_TYPE, toSubject(expandIri(type, ctx, true)), graph));
        }
      } else if (expanded === "@graph") {
        const named = subject.termType === "NamedNode" ? subject : (subject as N3.BlankNode);
        for (const item of ([] as unknown[]).concat(value)) {
          if (item && typeof item === "object") processNode(item as { [key: string]: any }, ctx, named);
        }
      } else if (expanded === "@reverse") {
        for (const [reverseKey, reverseValue] of Object.entries(value ?? {})) {
          const predicate = expandIri(reverseKey, ctx, true);
          if (!isAbsoluteIri(predicate)) continue;
          for (const object of toObjects(reverseValue, ctx, graph)) {
            if (object.termType !== "Literal")
              quads.push(quad(object as N3.Quad_Subject, namedNode(predicate), subject, graph));
          }
        }
      } else if (!isKeyword(expanded) && isAbsoluteIri(expanded) && !expanded.startsWith("_:")) {
        const def = ctx.terms[key];
        const objects = toObjects(value, ctx, graph, def);
        for (const object of objects) {
          if (def?.reverse) {
            if (object.termType !== "Literal")
              quads.push(quad(object as N3.Quad_Subject, namedNode(expanded), subject, graph));
          } else {
            quads.push(quad(subject, namedNode(expanded), object, graph));
          }
        }
      }
    }
    return subject;
  };

  const processTop = (item: unknown, ctx: Context) => {
    if (Array.isArray(item)) {
      item.forEach((entry) => processTop(entry, ctx));
      return;
    }
    if (!item || typeof item !== "object") return;
    const obj = item as { [key: string]: any };
    const nodeCtx = "@context" in obj ? processContext(ctx, obj["@context"], true) : ctx;
    const keys = Object.keys(obj).filter((key) => key !== "@context");
    // A document that only wraps a default-graph @graph
    if (keys.length === 1 && keys[0] === "@graph") {
      ([] as unknown[]).concat(obj["@graph"]).forEach((entry) => {
        if (entry && typeof entry === "object") processNode(entry as { [key: string]: any }, nodeCtx, defaultGraph());
      });
      return;
    }
    const { "@context": _ignored, ...rest } = obj;
    processNode(rest, nodeCtx, defaultGraph());
  };

  processTop(doc, { terms: {} });
  return { quads, prefixes };
}
