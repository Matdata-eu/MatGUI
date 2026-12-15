import * as chai from "chai";
import { describe, it } from "mocha";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { JsonLdParser } from "jsonld-streaming-parser";
import { RdfXmlParser } from "rdfxml-streaming-parser";
import { isomorphic } from "rdf-isomorphic";
import * as N3 from "n3";

import { parseRdfXml } from "../../packages/yasr/src/parsers/rdfXml.js";
import { parseJsonLd, canonicalDouble } from "../../packages/yasr/src/parsers/jsonLd.js";
import { parseRdfJson } from "../../packages/yasr/src/parsers/rdfJson.js";
import { rdfSyntaxOf } from "../../packages/yasr/src/parsers/rdfSyntaxes.js";
import { serializeRdf } from "../../packages/yasr/src/rdfExport/index.js";

const expect = chai.expect;
const env = { DOMParser: DOMParser as any, XMLSerializer: XMLSerializer as any };

function parseStream(parser: any, text: string): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const quads: any[] = [];
    parser.on("data", (q: any) => quads.push(q));
    parser.on("error", reject);
    parser.on("end", () => resolve(quads));
    parser.write(text);
    parser.end();
  });
}

function show(quads: any[]) {
  return new N3.Writer({ format: "N-Quads" }).quadsToString(quads as N3.Quad[]);
}

async function expectSameAsReference(ours: N3.Quad[], reference: any[]) {
  if (!isomorphic(ours as any, reference)) {
    throw new Error(`Not isomorphic.\nOurs:\n${show(ours)}\nReference:\n${show(reference)}`);
  }
}

const RDF_XML_FIXTURES: { [name: string]: string } = {
  "flat descriptions (Jena / Virtuoso style)": `<?xml version="1.0" encoding="utf-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:ex="http://example.org/" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#">
  <rdf:Description rdf:about="http://example.org/a">
    <rdf:type rdf:resource="http://example.org/Thing"/>
    <rdfs:label xml:lang="en">A &amp; B</rdfs:label>
    <ex:count rdf:datatype="http://www.w3.org/2001/XMLSchema#integer">42</ex:count>
    <ex:note>Line 1
Line 2 &lt;tag&gt;</ex:note>
    <ex:link rdf:resource="http://example.org/b?x=1&amp;y=2"/>
    <ex:node rdf:nodeID="n1"/>
  </rdf:Description>
  <rdf:Description rdf:nodeID="n1">
    <ex:p>blank</ex:p>
  </rdf:Description>
</rdf:RDF>`,
  "typed nodes, nesting, property attributes and xml:base": `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:ex="http://example.org/" xml:base="http://example.org/base/" xml:lang="nl">
  <ex:Person rdf:about="alice" ex:name="Alice">
    <ex:knows>
      <ex:Person rdf:ID="bob" ex:name="Bob"/>
    </ex:knows>
    <ex:address ex:city="Brussel" ex:zip="1000"/>
    <ex:empty/>
    <ex:en xml:lang="en-GB">English</ex:en>
  </ex:Person>
</rdf:RDF>`,
  "parse types and containers": `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:ex="http://example.org/">
  <rdf:Description rdf:about="http://example.org/a">
    <ex:res rdf:parseType="Resource"><ex:x>1</ex:x><ex:y rdf:resource="http://example.org/y"/></ex:res>
    <ex:list rdf:parseType="Collection">
      <rdf:Description rdf:about="http://example.org/one"/>
      <rdf:Description rdf:about="http://example.org/two"/>
    </ex:list>
    <ex:emptyList rdf:parseType="Collection"/>
    <ex:bag><rdf:Bag><rdf:li>first</rdf:li><rdf:li>second</rdf:li></rdf:Bag></ex:bag>
  </rdf:Description>
</rdf:RDF>`,
};

const JSON_LD_FIXTURES: { [name: string]: object } = {
  "compacted with prefixes (endpoint style)": {
    "@context": {
      ex: "http://example.org/",
      rdfs: "http://www.w3.org/2000/01/rdf-schema#",
      xsd: "http://www.w3.org/2001/XMLSchema#",
    },
    "@graph": [
      {
        "@id": "ex:a",
        "@type": ["ex:Thing", "ex:Other"],
        "rdfs:label": [{ "@value": "A", "@language": "EN" }, "plain"],
        "ex:count": { "@value": "42", "@type": "xsd:integer" },
        "ex:link": { "@id": "ex:b" },
        "ex:node": { "@id": "_:n1" },
      },
      { "@id": "_:n1", "ex:p": "blank" },
    ],
  },
  "expanded (Virtuoso / RDF4J style)": [
    {
      "@id": "http://example.org/a",
      "@type": ["http://example.org/Thing"],
      "http://example.org/name": [{ "@value": "A" }, { "@value": "Ä", "@language": "de" }],
      "http://example.org/n": [{ "@value": 3 }, { "@value": 1.5 }, { "@value": true }],
      "http://example.org/nested": [{ "http://example.org/p": [{ "@id": "http://example.org/b" }] }],
    },
  ],
  "terms, vocab, typed terms, lists, language maps, reverse": {
    "@context": {
      "@vocab": "http://schema.org/",
      "@language": "en",
      ex: "http://example.org/",
      knows: { "@id": "ex:knows", "@type": "@id" },
      born: { "@id": "ex:born", "@type": "http://www.w3.org/2001/XMLSchema#date" },
      steps: { "@id": "ex:steps", "@container": "@list" },
      title: { "@id": "ex:title", "@container": "@language" },
      parentOf: { "@reverse": "ex:childOf" },
      nolang: { "@id": "ex:nolang", "@language": null },
    },
    "@id": "ex:alice",
    "@type": "Person",
    name: "Alice",
    nolang: "x",
    knows: ["ex:bob", "http://other.example/carol"],
    born: "1990-01-01",
    steps: ["one", "two"],
    title: { nl: "Titel", fr: ["Titre"] },
    parentOf: { "@id": "ex:dave" },
    height: 1.7,
    "@reverse": { "ex:likes": { "@id": "ex:erin" } },
  },
  "named graphs": {
    "@context": { ex: "http://example.org/" },
    "@graph": [
      { "@id": "ex:g", "ex:label": "graph", "@graph": [{ "@id": "ex:a", "ex:p": "in g" }] },
      { "@id": "ex:b", "ex:p": "default" },
    ],
  },
};

describe("Yasr reading RDF/XML, JSON-LD and RDF/JSON", () => {
  for (const [name, xml] of Object.entries(RDF_XML_FIXTURES)) {
    it(`reads RDF/XML: ${name}`, async () => {
      const ours = parseRdfXml(xml, env).quads;
      const reference = await parseStream(new RdfXmlParser(), xml);
      expect(ours.length).to.equal(reference.length);
      await expectSameAsReference(ours, reference);
    });
  }

  it("keeps the RDF/XML namespace prefixes", () => {
    const { prefixes } = parseRdfXml(RDF_XML_FIXTURES["flat descriptions (Jena / Virtuoso style)"], env);
    expect(prefixes).to.deep.equal({
      rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
      ex: "http://example.org/",
      rdfs: "http://www.w3.org/2000/01/rdf-schema#",
    });
  });

  it("reads an XML literal", () => {
    const xml = `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:ex="http://example.org/">
      <rdf:Description rdf:about="http://example.org/a"><ex:x rdf:parseType="Literal"><b>bold</b> text</ex:x></rdf:Description></rdf:RDF>`;
    const [q] = parseRdfXml(xml, env).quads;
    expect((q.object as N3.Literal).datatype.value).to.equal("http://www.w3.org/1999/02/22-rdf-syntax-ns#XMLLiteral");
    expect(q.object.value).to.contain("<b>bold</b> text");
  });

  it("refuses invalid XML", () => {
    expect(() => parseRdfXml("<rdf:RDF><unclosed></rdf:RDF>", env)).to.throw();
  });

  for (const [name, doc] of Object.entries(JSON_LD_FIXTURES)) {
    it(`reads JSON-LD: ${name}`, async () => {
      const text = JSON.stringify(doc);
      const ours = parseJsonLd(text).quads;
      const reference = await parseStream(new JsonLdParser(), text);
      expect(ours.length).to.equal(reference.length);
      await expectSameAsReference(ours, reference);
    });
  }

  it("keeps JSON-LD context prefixes", () => {
    const { prefixes } = parseJsonLd(JSON_LD_FIXTURES["compacted with prefixes (endpoint style)"]);
    expect(prefixes).to.include({ ex: "http://example.org/", xsd: "http://www.w3.org/2001/XMLSchema#" });
  });

  it("refuses remote JSON-LD contexts with a clear message", () => {
    expect(() => parseJsonLd({ "@context": "https://schema.org/", name: "x" })).to.throw("remote context");
  });

  it("writes doubles the way JSON-LD does", () => {
    expect(canonicalDouble(1.5)).to.equal("1.5E0");
    expect(canonicalDouble(1234.5)).to.equal("1.2345E3");
    expect(canonicalDouble(0.001)).to.equal("1.0E-3");
  });

  it("reads back our own JSON-LD and RDF/XML downloads", async () => {
    const turtle = `@prefix ex: <http://example.org/> . @prefix obo: <http://purl.obolibrary.org/obo/GO_> .
      ex:a a ex:T ; ex:name "A"@en, "B" ; ex:n 3 ; ex:k [ ex:p obo:0008150 ] ; ex:d "1.5"^^<http://www.w3.org/2001/XMLSchema#decimal> .`;
    const quads = new N3.Parser().parse(turtle);
    const prefixes = { ex: "http://example.org/", obo: "http://purl.obolibrary.org/obo/GO_" };
    await expectSameAsReference(parseJsonLd(serializeRdf(quads, "jsonld", prefixes)).quads, quads);
    const xmlQuads = quads.filter((q) => !q.predicate.value.endsWith("/p")); // ex:p is fine, obo object is fine too
    await expectSameAsReference(parseRdfXml(serializeRdf(xmlQuads, "rdfxml", prefixes), env).quads, xmlQuads);
  });

  it("reads RDF/JSON", () => {
    const { quads } = parseRdfJson({
      "http://example.org/a": {
        "http://example.org/p": [
          { type: "uri", value: "http://example.org/b" },
          { type: "literal", value: "x", lang: "en" },
          { type: "literal", value: "1", datatype: "http://www.w3.org/2001/XMLSchema#integer" },
          { type: "bnode", value: "_:b1" },
        ],
      },
      "_:b1": { "http://example.org/q": [{ type: "literal", value: "y" }] },
    });
    expect(quads.length).to.equal(5);
    expect(quads[3].object.termType).to.equal("BlankNode");
    expect(quads[4].subject.equals(quads[3].object)).to.equal(true);
  });

  it("recognises the content types", () => {
    expect(rdfSyntaxOf("application/rdf+xml; charset=utf-8")).to.equal("rdfxml");
    expect(rdfSyntaxOf("application/ld+json")).to.equal("jsonld");
    expect(rdfSyntaxOf("application/rdf+json")).to.equal("rdfjson");
    expect(rdfSyntaxOf("application/sparql-results+xml")).to.equal(undefined);
  });
});
