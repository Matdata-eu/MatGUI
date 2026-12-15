/**
 * The RDF formats a graph result (CONSTRUCT / DESCRIBE) can be downloaded or copied as.
 */
export type RdfFormatId = "turtle" | "ntriples" | "trig" | "nquads" | "jsonld" | "rdfxml";

export interface RdfFormat {
  id: RdfFormatId;
  label: string;
  extension: string;
  mediaType: string;
  /** False when the format has no named graphs, so the graphs of a dataset are merged */
  keepsGraphs: boolean;
}

export const RDF_FORMATS: readonly RdfFormat[] = [
  { id: "turtle", label: "Turtle", extension: "ttl", mediaType: "text/turtle", keepsGraphs: false },
  { id: "ntriples", label: "N-Triples", extension: "nt", mediaType: "application/n-triples", keepsGraphs: false },
  { id: "trig", label: "TriG", extension: "trig", mediaType: "application/trig", keepsGraphs: true },
  { id: "nquads", label: "N-Quads", extension: "nq", mediaType: "application/n-quads", keepsGraphs: true },
  { id: "jsonld", label: "JSON-LD", extension: "jsonld", mediaType: "application/ld+json", keepsGraphs: true },
  { id: "rdfxml", label: "RDF/XML", extension: "rdf", mediaType: "application/rdf+xml", keepsGraphs: false },
];

export function getRdfFormat(id: string | null | undefined): RdfFormat | undefined {
  return RDF_FORMATS.find((format) => format.id === id);
}

/** Media types of response formats that are not in RDF_FORMATS but have a well-known extension */
const OTHER_EXTENSIONS: { [mediaType: string]: string } = {
  "text/n3": "n3",
  "application/rdf+json": "rj",
  "application/json": "json",
  "application/sparql-results+json": "srj",
  "application/sparql-results+xml": "srx",
  "text/csv": "csv",
  "text/tab-separated-values": "tsv",
};

/** File extension for a response's content type, e.g. `application/n-triples; charset=utf-8` gives `nt` */
export function extensionForContentType(contentType: string | undefined): string | undefined {
  if (!contentType) return undefined;
  const mediaType = contentType.split(";")[0].trim().toLowerCase();
  const format = RDF_FORMATS.find((f) => f.mediaType === mediaType);
  if (format) return format.extension;
  if (mediaType === "application/x-turtle") return "ttl";
  if (mediaType === "application/xml" || mediaType === "text/xml") return "xml";
  return OTHER_EXTENSIONS[mediaType];
}
