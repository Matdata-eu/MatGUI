import * as chai from "chai";
import { describe, it } from "mocha";

import { matchingEndpoints, resolveTypedEndpoint, KnownEndpoint } from "../../packages/yasgui/src/endpointInput.js";

const expect = chai.expect;

const known: KnownEndpoint[] = [
  { endpoint: "https://dbpedia.org/sparql", text: "DBpedia" },
  { endpoint: "https://query.wikidata.org/sparql", text: "Wikidata" },
  { endpoint: "https://data-interop.era.europa.eu/api/sparql", text: "ERA knowledge graph" },
  { endpoint: "https://publications.europa.eu/webapi/rdf/sparql", text: "EU Publications Office" },
];

describe("Endpoint picker - resolveTypedEndpoint", () => {
  it("keeps the current endpoint for an empty field", () => {
    expect(resolveTypedEndpoint("", known)).to.deep.equal({ kind: "empty" });
    expect(resolveTypedEndpoint("   ", known)).to.deep.equal({ kind: "empty" });
  });

  it("accepts a known endpoint and any http(s) URL", () => {
    expect(resolveTypedEndpoint("https://dbpedia.org/sparql", known)).to.deep.equal({
      kind: "endpoint",
      endpoint: "https://dbpedia.org/sparql",
    });
    expect(resolveTypedEndpoint(" http://example.org:8890/sparql ", known)).to.deep.equal({
      kind: "endpoint",
      endpoint: "http://example.org:8890/sparql",
    });
  });

  it("maps a known endpoint typed without its scheme to that endpoint", () => {
    expect(resolveTypedEndpoint("dbpedia.org/sparql", known)).to.deep.equal({
      kind: "endpoint",
      endpoint: "https://dbpedia.org/sparql",
    });
  });

  it("adds https:// to a host name, and http:// for localhost", () => {
    expect(resolveTypedEndpoint("example.org/sparql", known)).to.deep.equal({
      kind: "endpoint",
      endpoint: "https://example.org/sparql",
    });
    expect(resolveTypedEndpoint("localhost:7878/query", known)).to.deep.equal({
      kind: "endpoint",
      endpoint: "http://localhost:7878/query",
    });
    expect(resolveTypedEndpoint("127.0.0.1:3030/ds/sparql", known)).to.deep.equal({
      kind: "endpoint",
      endpoint: "http://127.0.0.1:3030/ds/sparql",
    });
  });

  it("accepts a path on the site that hosts MatGUI", () => {
    expect(resolveTypedEndpoint("/sparql", known)).to.deep.equal({ kind: "endpoint", endpoint: "/sparql" });
  });

  it("picks the single endpoint that matches the typed text", () => {
    expect(resolveTypedEndpoint("wikidata", known)).to.deep.equal({
      kind: "endpoint",
      endpoint: "https://query.wikidata.org/sparql",
    });
    expect(resolveTypedEndpoint("era graph", known)).to.deep.equal({
      kind: "endpoint",
      endpoint: "https://data-interop.era.europa.eu/api/sparql",
    });
  });

  it("refuses text that matches several endpoints or none", () => {
    expect(resolveTypedEndpoint("europa", known).kind).to.equal("invalid");
    expect(resolveTypedEndpoint("not a url", known).kind).to.equal("invalid");
    expect(resolveTypedEndpoint("dbpedia sparql endpoint please", known).kind).to.equal("invalid");
    expect(resolveTypedEndpoint("ftp://example.org/sparql", known).kind).to.equal("invalid");
    expect(resolveTypedEndpoint("javascript:alert(1)", known).kind).to.equal("invalid");
  });
});

describe("Endpoint picker - matchingEndpoints", () => {
  it("matches every word, case-insensitively, once per endpoint", () => {
    const withDuplicate = [...known, { endpoint: "https://query.wikidata.org/sparql" }];
    expect(matchingEndpoints("WIKIDATA", withDuplicate)).to.deep.equal(["https://query.wikidata.org/sparql"]);
    expect(matchingEndpoints("europa sparql", known)).to.have.length(2);
    expect(matchingEndpoints("", known)).to.deep.equal([]);
  });
});
