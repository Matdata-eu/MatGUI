/**
 * RDF/JSON (https://www.w3.org/TR/rdf-json/): `{ subject: { predicate: [ { type, value, lang, datatype } ] } }`.
 */
import * as N3 from "n3";
import type { ParsedRdf } from "./rdfXml";

const { namedNode, blankNode, literal, quad } = N3.DataFactory;

export function parseRdfJson(input: string | object): ParsedRdf {
  const doc = typeof input === "string" ? JSON.parse(input) : input;
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("Invalid RDF/JSON: expected an object");
  const term = (value: string) => (value.startsWith("_:") ? blankNode(value.slice(2)) : namedNode(value));
  const quads: N3.Quad[] = [];
  for (const [subject, predicates] of Object.entries(doc as { [s: string]: { [p: string]: any[] } })) {
    for (const [predicate, objects] of Object.entries(predicates ?? {})) {
      for (const object of Array.isArray(objects) ? objects : []) {
        if (!object || typeof object.value !== "string") continue;
        let o: N3.Quad_Object;
        if (object.type === "uri") o = namedNode(object.value);
        else if (object.type === "bnode") o = blankNode(object.value.replace(/^_:/, ""));
        else if (object.lang) o = literal(object.value, String(object.lang));
        else if (object.datatype) o = literal(object.value, namedNode(object.datatype));
        else o = literal(object.value);
        quads.push(quad(term(subject), namedNode(predicate), o));
      }
    }
  }
  return { quads, prefixes: {} };
}
