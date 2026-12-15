import type * as N3 from "n3";
import { usedPrefixes, type PrefixMap } from "./prefixes";

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";
const RDF_LANG_STRING = "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString";

type JsonValue = string | { [key: string]: unknown };
type NodeObject = { "@id": string; "@type"?: string[]; [key: string]: unknown };

/**
 * Serialize quads as compacted JSON-LD: one node object per subject, the used prefixes as `@context`, and named
 * graphs as nested `@graph` objects. Literals keep their exact lexical form (`@value` plus `@type` / `@language`),
 * so parsing the output gives back the same quads.
 */
export function writeJsonLd(quads: readonly N3.Quad[], prefixes: PrefixMap): string {
  const context = usedPrefixes(quads, prefixes);
  const contextEntries = Object.entries(context).sort((a, b) => b[1].length - a[1].length);

  /** Compact an IRI with the longest matching namespace; an empty local name or a `//` start stays absolute */
  const compact = (iri: string): string => {
    for (const [label, namespace] of contextEntries) {
      if (iri.startsWith(namespace)) {
        const local = iri.slice(namespace.length);
        if (local && !local.startsWith("//")) return `${label}:${local}`;
      }
    }
    return iri;
  };
  const id = (term: N3.Term): string => (term.termType === "BlankNode" ? `_:${term.value}` : compact(term.value));

  const value = (term: N3.Term): JsonValue => {
    if (term.termType === "Literal") {
      const literal = term as N3.Literal;
      if (literal.language) return { "@value": literal.value, "@language": literal.language };
      const datatype = literal.datatype?.value;
      if (!datatype || datatype === XSD_STRING || datatype === RDF_LANG_STRING) return literal.value;
      return { "@value": literal.value, "@type": compact(datatype) };
    }
    return { "@id": id(term) };
  };

  // graph id ("" = default graph) -> subject id -> node object, in first-seen order
  const graphs = new Map<string, Map<string, NodeObject>>();
  for (const quad of quads) {
    const graphId = quad.graph.termType === "DefaultGraph" ? "" : id(quad.graph);
    let nodes = graphs.get(graphId);
    if (!nodes) graphs.set(graphId, (nodes = new Map()));
    const subjectId = id(quad.subject);
    let node = nodes.get(subjectId);
    if (!node) nodes.set(subjectId, (node = { "@id": subjectId }));
    if (quad.predicate.value === RDF_TYPE && quad.object.termType !== "Literal") {
      (node["@type"] ??= []).push(id(quad.object));
    } else {
      const key = compact(quad.predicate.value);
      ((node[key] ??= []) as JsonValue[]).push(value(quad.object));
    }
  }

  /** Single values without the array, for readability */
  const tidy = (node: NodeObject) => {
    for (const key of Object.keys(node)) {
      const val = node[key];
      if (Array.isArray(val) && val.length === 1) node[key] = val[0];
    }
    return node;
  };

  const graph: NodeObject[] = [...(graphs.get("") ?? new Map<string, NodeObject>()).values()].map(tidy);
  for (const [graphId, nodes] of graphs) {
    if (graphId === "") continue;
    const named = graph.find((node) => node["@id"] === graphId);
    const nested = [...nodes.values()].map(tidy);
    if (named) named["@graph"] = nested;
    else graph.push({ "@id": graphId, "@graph": nested });
  }

  const document: { [key: string]: unknown } = {};
  if (contextEntries.length) {
    // JSON-LD 1.1 only uses a plain term as a prefix when its IRI ends in a gen-delim (`/`, `#`, `:`, ...). Other
    // namespaces (e.g. OBO's `.../GO_`) must say so explicitly, or `GO:0008150` would be read as an IRI itself.
    const jsonLdContext: { [label: string]: unknown } = {};
    for (const [label, namespace] of Object.entries(context)) {
      jsonLdContext[label] = /[:/?#[\]@]$/.test(namespace) ? namespace : { "@id": namespace, "@prefix": true };
    }
    document["@context"] = jsonLdContext;
  }
  document["@graph"] = graph;
  return JSON.stringify(document, null, 2) + "\n";
}
