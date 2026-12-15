import * as N3 from "n3";
import { getRdfFormat, type RdfFormatId } from "./formats";
import { usedPrefixes, type PrefixMap } from "./prefixes";
import { writeJsonLd } from "./jsonld";
import { writeRdfXml } from "./rdfxml";

export { RDF_FORMATS, getRdfFormat, extensionForContentType } from "./formats";
export type { RdfFormat, RdfFormatId } from "./formats";
export { mergePrefixes } from "./prefixes";
export type { PrefixMap } from "./prefixes";
export { RdfXmlError } from "./rdfxml";

const N3_FORMATS: { [id: string]: string } = {
  turtle: "Turtle",
  ntriples: "N-Triples",
  trig: "TriG",
  nquads: "N-Quads",
};

/** Whether any quad is in a named graph */
export function hasNamedGraphs(quads: readonly N3.Quad[]): boolean {
  return quads.some((quad) => quad.graph.termType !== "DefaultGraph");
}

function termKey(term: N3.Term): string {
  if (term.termType !== "Literal") return `${term.termType}|${term.value}`;
  const literal = term as N3.Literal;
  return `Literal|${literal.value}|${literal.language}|${literal.datatype?.value}`;
}

/** The quads with their graph names dropped, without duplicates */
function mergeGraphs(quads: readonly N3.Quad[]): N3.Quad[] {
  if (!hasNamedGraphs(quads)) return quads as N3.Quad[];
  const seen = new Set<string>();
  const merged: N3.Quad[] = [];
  for (const quad of quads) {
    const key = [quad.subject, quad.predicate, quad.object].map(termKey).join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(N3.DataFactory.quad(quad.subject, quad.predicate, quad.object));
  }
  return merged;
}

function writeWithN3(quads: readonly N3.Quad[], format: string, prefixes: PrefixMap): string {
  const lineBased = format === "N-Triples" || format === "N-Quads";
  const writer = new N3.Writer({ format, prefixes: lineBased ? {} : usedPrefixes(quads, prefixes) });
  writer.addQuads(quads as N3.Quad[]);
  let output = "";
  // Without an output stream, N3's writer calls back synchronously
  writer.end((error, result) => {
    if (error) throw error;
    output = result;
  });
  return output;
}

/**
 * Serialize parsed RDF in one of the [[RDF_FORMATS]]. Formats without named graphs get the graphs merged.
 * Throws when the data can't be written in that format (an [[RdfXmlError]] for RDF/XML).
 */
export function serializeRdf(quads: readonly N3.Quad[], formatId: RdfFormatId, prefixes: PrefixMap = {}): string {
  const format = getRdfFormat(formatId);
  if (!format) throw new Error(`Unknown RDF format: ${formatId}`);
  const input = format.keepsGraphs ? quads : mergeGraphs(quads);
  if (N3_FORMATS[formatId]) return writeWithN3(input, N3_FORMATS[formatId], prefixes);
  if (formatId === "jsonld") return writeJsonLd(input, prefixes);
  return writeRdfXml(input, prefixes);
}
