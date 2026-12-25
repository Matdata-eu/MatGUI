import * as chai from "chai";
import { afterEach, beforeEach, describe, it } from "mocha";

import SparqlWorkspaceBackend from "../../packages/yasgui/src/queryManagement/backends/SparqlWorkspaceBackend.js";
import type { SparqlWorkspaceConfig } from "../../packages/yasgui/src/queryManagement/types.js";

const expect = chai.expect;

type Sent = { params: URLSearchParams };

describe("Query management - SPARQL workspace with a default graph (issue 301)", () => {
  const originalFetch = globalThis.fetch;
  let sent: Sent[];

  beforeEach(() => {
    sent = [];
    globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
      sent.push({ params: new URLSearchParams(String(init?.body || "")) });
      return new Response(JSON.stringify({ head: { vars: [] }, results: { bindings: [] } }), {
        status: 200,
        headers: { "Content-Type": "application/sparql-results+json" },
      });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  const config = (defaultGraph?: string) =>
    ({
      id: "w",
      type: "sparql",
      label: "w",
      endpoint: "https://example.org/sparql",
      workspaceIri: "https://example.org/ws",
      defaultGraph,
    }) as unknown as SparqlWorkspaceConfig;

  const updates = () => sent.filter((s) => s.params.has("update"));

  it("names the graph in the update instead of sending default-graph-uri", async () => {
    const backend = new SparqlWorkspaceBackend(config("https://example.org/g"));
    await backend.writeQuery("https://example.org/ws_mq_1", "SELECT 1 WHERE {}", { label: "q", folderId: "f" });
    await backend.moveQuery("https://example.org/ws_mq_1", "g").catch(() => undefined);
    await backend.deleteQuery("https://example.org/ws_mq_1");
    await backend.renameFolder("f", "f2");

    const sentUpdates = updates();
    expect(sentUpdates.length).to.be.greaterThan(0);
    for (const { params } of sentUpdates) {
      expect(params.has("default-graph-uri")).to.equal(false);
      expect(params.has("using-graph-uri")).to.equal(false);
      const text = params.get("update")!;
      if (/INSERT DATA/.test(text)) expect(text).to.match(/INSERT DATA \{\s*GRAPH <https:\/\/example\.org\/g> \{/);
      else expect(text).to.match(/WITH <https:\/\/example\.org\/g>\s*DELETE/);
    }

    // Queries still read from the workspace graph
    for (const { params } of sent.filter((s) => s.params.has("query"))) {
      expect(params.get("default-graph-uri")).to.equal("https://example.org/g");
    }
  });

  it("leaves updates unchanged without a default graph", async () => {
    const backend = new SparqlWorkspaceBackend(config());
    await backend.writeQuery("https://example.org/ws_mq_1", "SELECT 1 WHERE {}", { label: "q" });
    await backend.deleteQuery("https://example.org/ws_mq_1");

    for (const { params } of updates()) {
      const text = params.get("update")!;
      expect(text).not.to.match(/GRAPH|WITH/);
      expect(params.has("default-graph-uri")).to.equal(false);
    }
  });
});
