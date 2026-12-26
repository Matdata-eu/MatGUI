import * as chai from "chai";
import * as http from "http";
import type { AddressInfo } from "net";
import { afterEach, beforeEach, describe, it } from "mocha";

import { getWorkspaceBackend } from "../../packages/yasgui/src/queryManagement/backends/getWorkspaceBackend.js";
import type { SparqlWorkspaceConfig } from "../../packages/yasgui/src/queryManagement/types.js";

const expect = chai.expect;

type Received = { path: string; headers: http.IncomingHttpHeaders };

/** A SPARQL endpoint that answers every request with an empty result, or sends it on to another address */
async function startEndpoint() {
  const received: Received[] = [];
  const state: { redirectTo?: string } = {};
  const server = http.createServer((request, response) => {
    received.push({ path: request.url || "", headers: request.headers });
    if (state.redirectTo) {
      response.writeHead(307, { Location: state.redirectTo }).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "application/sparql-results+json" });
    response.end(JSON.stringify({ head: { vars: [] }, results: { bindings: [] } }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { received, state, origin, endpoint: `${origin}/sparql`, server };
}

describe("Query management - headers of the embedding page for a SPARQL workspace", () => {
  let own: Awaited<ReturnType<typeof startEndpoint>>;
  let other: Awaited<ReturnType<typeof startEndpoint>>;
  let asked: string[];
  let stored: any;

  beforeEach(async () => {
    own = await startEndpoint();
    other = await startEndpoint();
    asked = [];
    stored = undefined;
  });

  afterEach(async () => {
    for (const { server } of [own, other]) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  function backendFor(endpoint: string) {
    const config: SparqlWorkspaceConfig = {
      id: "w",
      type: "sparql",
      label: "w",
      endpoint,
      workspaceIri: "https://example.org/ws",
    };
    const persistentConfig: any = {
      getEndpointConfig: () => stored,
      getWorkspaceHeaders: async (address: string) => {
        asked.push(address);
        return new URL(address).origin === own.origin ? { "X-API-Key": "page-key" } : undefined;
      },
    };
    return getWorkspaceBackend(config, { persistentConfig });
  }

  it("sends them with queries and updates to the address they are given for", async () => {
    const backend = backendFor(own.endpoint);
    await backend.listFolder();
    await backend.deleteQuery("https://example.org/ws_mq_1");
    expect(own.received.length).to.be.greaterThan(1);
    for (const { headers } of own.received) expect(headers["x-api-key"]).to.equal("page-key");
    expect(asked.length).to.equal(own.received.length);
    expect(new Set(asked)).to.deep.equal(new Set([own.endpoint]));
  });

  it("sends none to a workspace on another origin", async () => {
    await backendFor(other.endpoint).listFolder();
    expect(other.received.length).to.be.greaterThan(0);
    for (const { headers } of other.received) expect(headers).to.not.have.property("x-api-key");
  });

  it("does not follow a redirect to another origin with them", async () => {
    own.state.redirectTo = other.endpoint;
    let failed: any;
    await backendFor(own.endpoint)
      .validateAccess()
      .catch((e) => (failed = e));
    expect(failed?.code).to.equal("NETWORK_ERROR");
    expect(own.received).to.have.length(1);
    expect(other.received).to.have.length(0);
  });

  it("uses the authentication the user stored for the endpoint instead", async () => {
    stored = { endpoint: own.endpoint, authentication: { type: "bearer", token: "stored" } };
    await backendFor(own.endpoint).validateAccess();
    expect(own.received[0].headers.authorization).to.equal("Bearer stored");
    expect(own.received[0].headers).to.not.have.property("x-api-key");
    expect(asked).to.deep.equal([]);
  });
});
