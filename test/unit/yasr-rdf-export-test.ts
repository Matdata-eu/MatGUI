import * as chai from "chai";
import { describe, it } from "mocha";
import * as N3 from "n3";
import { JsonLdParser } from "jsonld-streaming-parser";
import { RdfXmlParser } from "rdfxml-streaming-parser";

import {
  RDF_FORMATS,
  extensionForContentType,
  mergePrefixes,
  serializeRdf,
  RdfXmlError,
} from "../../packages/yasr/src/rdfExport/index.js";
import { usedPrefixes } from "../../packages/yasr/src/rdfExport/prefixes.js";
import { splitIri } from "../../packages/yasr/src/rdfExport/rdfxml.js";
import { getTurtleAsStatements } from "../../packages/yasr/src/parsers/turtleFamily.js";

const expect = chai.expect;
const EX = "http://example.org/";
const { namedNode, blankNode, literal, quad, defaultGraph } = N3.DataFactory;

const PREFIXES = { ex: EX, xsd: "http://www.w3.org/2001/XMLSchema#", unused: "http://unused.example/" };

const TURTLE = `
@prefix ex: <${EX}> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
ex:a a ex:Thing, ex:Other ;
  ex:name "Plain", "Tekst"@nl, "Text"@en-GB ;
  ex:count "42"^^xsd:integer ;
  ex:when "2026-12-15T09:00:00Z"^^xsd:dateTime ;
  ex:tricky "Quote \\" and <tag> & amp\\nnew line\\ttab\\r\\nCRLF ünïcödé 🚆" ;
  ex:link <http://other.example/x?y=1&z=2> ;
  ex:node [ ex:p "in blank" ; ex:q _:shared ] .
_:shared ex:name "shared" .
<http://other.example/x?y=1&z=2> ex:back ex:a .
`;

function canonical(quads: N3.Quad[]): string[] {
  // Blank node labels differ between parsers, so name them by first appearance
  const labels = new Map<string, string>();
  const term = (t: N3.Term) => {
    if (t.termType === "BlankNode") {
      if (!labels.has(t.value)) labels.set(t.value, `_:b${labels.size}`);
      return labels.get(t.value);
    }
    if (t.termType === "Literal") {
      const l = t as N3.Literal;
      return `"${l.value}"@${l.language}^^${l.language ? "" : l.datatype.value}`;
    }
    if (t.termType === "DefaultGraph") return "";
    return `<${t.value}>`;
  };
  return quads.map((q) => [q.subject, q.predicate, q.object, q.graph].map(term).join(" ")).sort();
}

function parseN3(text: string, format: string): N3.Quad[] {
  return new N3.Parser({ format }).parse(text);
}

function parseStream(parser: any, text: string): Promise<N3.Quad[]> {
  return new Promise((resolve, reject) => {
    const quads: N3.Quad[] = [];
    parser.on("data", (q: N3.Quad) => quads.push(q));
    parser.on("error", reject);
    parser.on("end", () => resolve(quads));
    parser.write(text);
    parser.end();
  });
}

async function parseBack(text: string, formatId: string): Promise<N3.Quad[]> {
  if (formatId === "jsonld") return parseStream(new JsonLdParser(), text);
  if (formatId === "rdfxml") return parseStream(new RdfXmlParser(), text);
  const n3Format = { turtle: "Turtle", ntriples: "N-Triples", trig: "TriG", nquads: "N-Quads" }[formatId];
  return parseN3(text, n3Format);
}

describe("Yasr RDF export", () => {
  const quads = getTurtleAsStatements(TURTLE);

  for (const format of RDF_FORMATS) {
    it(`round-trips ${format.label}`, async () => {
      const output = serializeRdf(quads, format.id, PREFIXES);
      const back = await parseBack(output, format.id);
      // The blank-node canonicalisation is order-based, so compare counts and the triples without blank nodes
      expect(back.length).to.equal(quads.length);
      const noBlank = (list: string[]) => list.filter((line) => !line.includes("_:"));
      expect(noBlank(canonical(back))).to.deep.equal(noBlank(canonical(quads)));
      expect(new Set(back.filter((q) => q.subject.termType === "BlankNode").map((q) => q.subject.value)).size).to.equal(
        2,
      );
    });
  }

  it("writes JSON-LD that keeps namespaces not ending in / or # (e.g. OBO's GO_)", async () => {
    const turtle = `
      @prefix GO: <http://purl.obolibrary.org/obo/GO_> .
      @prefix q: <http://example.org/q?id=> .
      @prefix ex: <${EX}> .
      GO:0008150 a GO:0000001 ; ex:see q:5 ; GO:part "x"^^GO:dt .`;
    const prefixes: { [label: string]: string } = {};
    const quads = getTurtleAsStatements(turtle, prefixes);
    const jsonld = serializeRdf(quads, "jsonld", prefixes);
    expect(JSON.parse(jsonld)["@context"].GO).to.deep.equal({
      "@id": "http://purl.obolibrary.org/obo/GO_",
      "@prefix": true,
    });
    expect(JSON.parse(jsonld)["@context"].ex).to.equal(EX);
    expect(canonical(await parseBack(jsonld, "jsonld"))).to.deep.equal(canonical(quads));
  });

  it("only writes the prefixes that are used", () => {
    const turtle = serializeRdf(quads, "turtle", PREFIXES);
    expect(turtle).to.contain("@prefix ex: <http://example.org/>");
    expect(turtle).not.to.contain("unused");
    expect(turtle).to.contain("ex:a");
    const jsonld = JSON.parse(serializeRdf(quads, "jsonld", PREFIXES));
    expect(jsonld["@context"]).to.deep.equal({ ex: EX, xsd: PREFIXES.xsd });
    const node = jsonld["@graph"].find((n: any) => n["@id"] === "ex:a");
    expect(node["@type"]).to.deep.equal(["ex:Thing", "ex:Other"]);
    expect(node["ex:count"]).to.deep.equal({ "@value": "42", "@type": "xsd:integer" });
    expect(node["ex:name"]).to.deep.include({ "@value": "Tekst", "@language": "nl" });
    expect(usedPrefixes(quads, PREFIXES)).to.deep.equal({ ex: EX, xsd: PREFIXES.xsd });
  });

  describe("named graphs", () => {
    const g = namedNode(EX + "g");
    const dataset = [
      quad(namedNode(EX + "a"), namedNode(EX + "p"), literal("1"), defaultGraph()),
      quad(namedNode(EX + "a"), namedNode(EX + "p"), literal("1"), g),
      quad(namedNode(EX + "b"), namedNode(EX + "p"), blankNode("x"), g),
      quad(g, namedNode(EX + "label"), literal("the graph"), defaultGraph()),
    ];

    for (const id of ["trig", "nquads", "jsonld"] as const) {
      it(`keeps them in ${id}`, async () => {
        const back = await parseBack(serializeRdf(dataset, id, { ex: EX }), id);
        expect(back.length).to.equal(4);
        expect(back.filter((q) => q.graph.value === EX + "g").length).to.equal(2);
      });
    }

    for (const id of ["turtle", "ntriples", "rdfxml"] as const) {
      it(`merges them in ${id}, without duplicates`, async () => {
        const back = await parseBack(serializeRdf(dataset, id, { ex: EX }), id);
        expect(back.length).to.equal(3);
        expect(back.every((q) => q.graph.termType === "DefaultGraph")).to.equal(true);
      });
    }
  });

  describe("RDF/XML", () => {
    it("splits IRIs into a namespace and an XML name", () => {
      expect(splitIri(EX + "name")).to.deep.equal([EX, "name"]);
      expect(splitIri("http://e.org/ns#has-part")).to.deep.equal(["http://e.org/ns#", "has-part"]);
      expect(splitIri("http://e.org/p123")).to.deep.equal(["http://e.org/", "p123"]);
      expect(splitIri("http://e.org/123")).to.equal(undefined);
      expect(splitIri("http://e.org/a/")).to.equal(undefined);
    });

    it("generates prefixes for unknown namespaces", async () => {
      const data = [quad(namedNode(EX + "a"), namedNode("http://nopfx.example/ns#prop"), literal("x"))];
      const xml = serializeRdf(data, "rdfxml", {});
      expect(xml).to.contain('xmlns:ns1="http://nopfx.example/ns#"');
      expect(xml).to.contain("<ns1:prop>x</ns1:prop>");
      expect((await parseBack(xml, "rdfxml")).length).to.equal(1);
    });

    it("refuses a property it can't write, naming it", () => {
      const data = [quad(namedNode(EX + "a"), namedNode("http://e.org/123"), literal("x"))];
      expect(() => serializeRdf(data, "rdfxml", {})).to.throw(RdfXmlError, "http://e.org/123");
    });

    it("refuses control characters XML can't hold", () => {
      const data = [quad(namedNode(EX + "a"), namedNode(EX + "p"), literal("bell\u0007"))];
      expect(() => serializeRdf(data, "rdfxml", {})).to.throw(RdfXmlError);
    });
  });

  it("merges prefixes, keeping the first label and namespace and dropping unsafe labels", () => {
    expect(
      mergePrefixes(
        { ex: EX, schema: "https://schema.org/" },
        {
          ex: "http://other.org/",
          ex2: EX,
          http: "http://x/",
          "bad label": "http://y/",
          foaf: "http://xmlns.com/foaf/0.1/",
        },
      ),
    ).to.deep.equal({ ex: EX, schema: "https://schema.org/", foaf: "http://xmlns.com/foaf/0.1/" });
  });

  it("picks the extension of a response's content type", () => {
    expect(extensionForContentType("text/turtle; charset=utf-8")).to.equal("ttl");
    expect(extensionForContentType("application/n-triples")).to.equal("nt");
    expect(extensionForContentType("application/ld+json")).to.equal("jsonld");
    expect(extensionForContentType("application/rdf+xml")).to.equal("rdf");
    expect(extensionForContentType("text/plain")).to.equal(undefined);
  });

  it("keeps the prefixes a Turtle response declares", () => {
    const prefixes: { [label: string]: string } = {};
    getTurtleAsStatements(TURTLE, prefixes);
    expect(prefixes).to.deep.equal({ ex: EX, xsd: "http://www.w3.org/2001/XMLSchema#" });
  });
});
