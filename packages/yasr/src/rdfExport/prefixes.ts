import type * as N3 from "n3";

export type PrefixMap = { [prefix: string]: string };

/** Prefix labels that look like IRI schemes: using them would make full IRIs ambiguous in JSON-LD */
const SCHEME_LIKE = new Set(["http", "https", "urn", "mailto", "file", "tag", "data", "ftp", "geo", "_"]);

/** Valid prefix label in Turtle, JSON-LD and XML alike (a conservative subset of PN_PREFIX and NCName) */
const PREFIX_LABEL = /^[A-Za-z][A-Za-z0-9_-]*$/;

/**
 * Merge prefix maps: earlier maps win on both the label and the namespace, so each namespace keeps one label.
 * Invalid labels, empty namespaces and scheme-like labels are dropped.
 */
export function mergePrefixes(...maps: (PrefixMap | undefined)[]): PrefixMap {
  const merged: PrefixMap = {};
  const seenNamespaces = new Set<string>();
  for (const map of maps) {
    if (!map) continue;
    for (const [label, namespace] of Object.entries(map)) {
      if (typeof namespace !== "string" || !namespace) continue;
      if (!PREFIX_LABEL.test(label) || SCHEME_LIKE.has(label.toLowerCase())) continue;
      if (label in merged || seenNamespaces.has(namespace)) continue;
      merged[label] = namespace;
      seenNamespaces.add(namespace);
    }
  }
  return merged;
}

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
/** Datatypes no format writes out: plain and language-tagged strings */
const IMPLICIT_DATATYPES = new Set([
  "http://www.w3.org/2001/XMLSchema#string",
  "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString",
]);

/**
 * The IRIs a quad uses in positions where a prefix can shorten them. `rdf:type` is left out, since Turtle writes
 * it as `a` and JSON-LD as `@type`.
 */
export function* iris(quad: N3.Quad): Generator<string> {
  for (const term of [quad.subject, quad.predicate, quad.object, quad.graph]) {
    if (term.termType === "NamedNode" && term.value !== RDF_TYPE) yield term.value;
    if (term.termType === "Literal") {
      const datatype = (term as N3.Literal).datatype?.value;
      if (datatype && !IMPLICIT_DATATYPES.has(datatype)) yield datatype;
    }
  }
}

/** Keep only the prefixes that at least one IRI in the quads starts with, so the output stays clean */
export function usedPrefixes(quads: readonly N3.Quad[], prefixes: PrefixMap): PrefixMap {
  const entries = Object.entries(prefixes);
  const usedLabels = new Set<string>();
  const seen = new Set<string>();
  for (const quad of quads) {
    if (usedLabels.size === entries.length) break;
    for (const iri of iris(quad)) {
      if (seen.has(iri)) continue;
      seen.add(iri);
      for (const [label, namespace] of entries) {
        if (iri.startsWith(namespace) && iri.length > namespace.length) usedLabels.add(label);
      }
    }
  }
  const used: PrefixMap = {};
  for (const [label, namespace] of entries) if (usedLabels.has(label)) used[label] = namespace;
  return used;
}
