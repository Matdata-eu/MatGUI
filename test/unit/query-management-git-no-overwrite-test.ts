import * as chai from "chai";
import { describe, it } from "mocha";

import GitWorkspaceBackend, {
  type GitProviderClient,
} from "../../packages/yasgui/src/queryManagement/backends/GitWorkspaceBackend.js";
import { WorkspaceBackendError } from "../../packages/yasgui/src/queryManagement/backends/errors.js";
import type { GitWorkspaceConfig } from "../../packages/yasgui/src/queryManagement/types.js";

const expect = chai.expect;

/** A provider client like the real ones: writing without a version tag updates an existing file. */
function fakeClient(files: Map<string, string>): GitProviderClient {
  return {
    async validateAccess() {},
    async listFolder() {
      return [];
    },
    async readQuery(_config, queryId) {
      const text = files.get(queryId);
      if (text === undefined) throw new WorkspaceBackendError("NOT_FOUND", "Query not found");
      return { queryText: text, versionTag: `sha-${queryId}` };
    },
    async writeQuery(_config, queryId, queryText) {
      files.set(queryId, queryText);
    },
    async listVersions() {
      return [];
    },
    async readVersion() {
      throw new WorkspaceBackendError("NOT_FOUND", "Version not found");
    },
    async deleteQuery(_config, queryId) {
      files.delete(queryId);
    },
  };
}

const config = {
  id: "w",
  type: "git",
  label: "w",
  remoteUrl: "https://github.com/o/r",
} as unknown as GitWorkspaceConfig;

async function errorCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (e) {
    return (e as any)?.code;
  }
  return undefined;
}

describe("Query management - git workspaces don't overwrite other files (issue 302)", () => {
  it("writeQuery with createOnly refuses an existing file", async () => {
    const files = new Map([["Query.rq", "old"]]);
    const backend = new GitWorkspaceBackend(config, fakeClient(files));

    expect(await errorCode(backend.writeQuery("Query.rq", "new", { createOnly: true }))).to.equal("ALREADY_EXISTS");
    expect(files.get("Query.rq")).to.equal("old");

    await backend.writeQuery("Other.rq", "new", { createOnly: true });
    expect(files.get("Other.rq")).to.equal("new");
  });

  it("renameQuery refuses to replace an existing file and keeps both", async () => {
    const files = new Map([
      ["a.rq", "A"],
      ["b.rq", "B"],
    ]);
    const backend = new GitWorkspaceBackend(config, fakeClient(files));

    expect(await errorCode(backend.renameQuery("a.rq", "b"))).to.equal("ALREADY_EXISTS");
    expect(Object.fromEntries(files)).to.deep.equal({ "a.rq": "A", "b.rq": "B" });

    await backend.renameQuery("a.rq", "c");
    expect(Object.fromEntries(files)).to.deep.equal({ "b.rq": "B", "c.rq": "A" });
  });

  it("moveQuery refuses to replace an existing file", async () => {
    const files = new Map([
      ["q.rq", "root"],
      ["f/q.rq", "in folder"],
    ]);
    const backend = new GitWorkspaceBackend(config, fakeClient(files));

    expect(await errorCode(backend.moveQuery("q.rq", "f"))).to.equal("ALREADY_EXISTS");
    expect(Object.fromEntries(files)).to.deep.equal({ "q.rq": "root", "f/q.rq": "in folder" });
  });
});
