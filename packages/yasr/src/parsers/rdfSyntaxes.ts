import { parseRdfXml, type ParsedRdf } from "./rdfXml";
import { parseJsonLd } from "./jsonLd";
import { parseRdfJson } from "./rdfJson";

export type RdfSyntax = "rdfxml" | "jsonld" | "rdfjson";

const LABELS: { [syntax in RdfSyntax]: string } = { rdfxml: "RDF/XML", jsonld: "JSON-LD", rdfjson: "RDF/JSON" };

/** The RDF syntax of a response that isn't in the Turtle family, from its content type */
export function rdfSyntaxOf(contentType: string | undefined): RdfSyntax | undefined {
  const type = (contentType || "").toLowerCase();
  if (type.includes("application/rdf+xml")) return "rdfxml";
  if (type.includes("application/ld+json")) return "jsonld";
  if (type.includes("application/rdf+json")) return "rdfjson";
  return undefined;
}

export function parseRdfSyntax(data: unknown, syntax: RdfSyntax): ParsedRdf {
  try {
    if (syntax === "rdfxml") return parseRdfXml(typeof data === "string" ? data : String(data ?? ""));
    const json = typeof data === "string" ? data : (data ?? {});
    return syntax === "jsonld" ? parseJsonLd(json as string | object) : parseRdfJson(json as string | object);
  } catch (error) {
    throw new Error(`Could not read the ${LABELS[syntax]} response: ${(error as Error)?.message || error}`);
  }
}
