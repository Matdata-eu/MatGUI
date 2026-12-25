import * as chai from "chai";
import { describe, it } from "mocha";

import InMemoryWorkspaceBackend from "../../packages/yasgui/src/queryManagement/backends/InMemoryWorkspaceBackend.js";
import { saveManagedQuery } from "../../packages/yasgui/src/queryManagement/saveManagedQuery.js";

const expect = chai.expect;

const gitSave = (backend: InMemoryWorkspaceBackend, queryText: string, extra: Record<string, unknown> = {}) =>
  saveManagedQuery({
    backend,
    backendType: "git",
    workspaceId: "w1",
    folderPath: "folder",
    filename: "q",
    queryText,
    ...extra,
  });

async function errorCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (e) {
    return (e as any)?.code;
  }
  return undefined;
}

describe("Query management - save overwrite", () => {
  it("overwrites when saving to the same path after the user confirmed it (FR-021)", async () => {
    const backend = new InMemoryWorkspaceBackend();

    await gitSave(backend, "SELECT 1 WHERE {}", { message: "v1" });
    await gitSave(backend, "SELECT 2 WHERE {}", { message: "v2", overwrite: true });

    const entries = await backend.listFolder("folder");
    expect(entries.filter((e) => e.kind === "query").map((e) => e.id)).to.deep.equal(["folder/q.rq"]);

    const read = await backend.readQuery("folder/q.rq");
    expect(read.queryText).to.equal("SELECT 2 WHERE {}");
  });

  it("refuses to replace another existing file without confirmation (issue 302)", async () => {
    const backend = new InMemoryWorkspaceBackend();
    await gitSave(backend, "SELECT 1 WHERE {}");

    expect(await errorCode(gitSave(backend, "SELECT 2 WHERE {}"))).to.equal("ALREADY_EXISTS");
    expect(await errorCode(gitSave(backend, "SELECT 2 WHERE {}", { currentQueryId: "other.rq" }))).to.equal(
      "ALREADY_EXISTS",
    );
    expect((await backend.readQuery("folder/q.rq")).queryText).to.equal("SELECT 1 WHERE {}");
  });

  it("writes a new version when saving to the query the tab came from", async () => {
    const backend = new InMemoryWorkspaceBackend();
    await gitSave(backend, "SELECT 1 WHERE {}");

    await gitSave(backend, "SELECT 2 WHERE {}", { currentQueryId: "folder/q.rq", expectedVersionTag: "v1" });
    expect((await backend.readQuery("folder/q.rq")).queryText).to.equal("SELECT 2 WHERE {}");
  });

  it("ignores the version tag of the tab's query when saving to another query", async () => {
    const backend = new InMemoryWorkspaceBackend();
    await gitSave(backend, "SELECT 1 WHERE {}");
    await gitSave(backend, "SELECT 2 WHERE {}", { overwrite: true });

    // The tab's own query is at v1, the target at v2: the tag must not cause a conflict.
    await gitSave(backend, "SELECT 3 WHERE {}", {
      currentQueryId: "other.rq",
      expectedVersionTag: "v1",
      overwrite: true,
    });
    expect((await backend.readQuery("folder/q.rq")).queryText).to.equal("SELECT 3 WHERE {}");
  });

  it("asks before saving over a SPARQL workspace query with the same name", async () => {
    const backend = new InMemoryWorkspaceBackend();
    await backend.writeQuery("folder/Query", "SELECT 1 WHERE {}");

    const sparqlSave = (extra: Record<string, unknown> = {}) =>
      saveManagedQuery({
        backend,
        backendType: "sparql",
        workspaceId: "w1",
        workspaceIri: "https://example.org/ws",
        folderPath: "folder",
        name: "query",
        filename: "query",
        queryText: "SELECT 2 WHERE {}",
        ...extra,
      });

    expect(await errorCode(sparqlSave())).to.equal("ALREADY_EXISTS");
    expect((await backend.readQuery("folder/Query")).queryText).to.equal("SELECT 1 WHERE {}");

    const saved = await sparqlSave({ currentQueryId: "folder/Query" });
    expect(saved.queryId).to.equal("folder/Query");
    expect((await backend.readQuery("folder/Query")).queryText).to.equal("SELECT 2 WHERE {}");
    // The query IRI doesn't hold the folder: it is kept for the breadcrumbs (issue 300)
    expect(saved.managedMetadata.folderPath).to.equal("folder");
  });
});
