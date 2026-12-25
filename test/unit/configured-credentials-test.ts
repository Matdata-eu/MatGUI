import * as chai from "chai";
import { describe, it } from "mocha";

import {
  addConfiguredCredentials,
  credentialsApplyTo,
  stripCopiedCredentials,
  withoutConfiguredCredentials,
} from "../../packages/yasgui/src/configuredCredentials.js";

const expect = chai.expect;

const ENDPOINT = "https://example.org/sparql";

describe("Configured credentials", () => {
  describe("credentialsApplyTo", () => {
    it("applies to the configured endpoint", () => {
      expect(credentialsApplyTo(ENDPOINT, [ENDPOINT])).to.equal(true);
      expect(credentialsApplyTo(` ${ENDPOINT} `, [ENDPOINT])).to.equal(true);
      expect(credentialsApplyTo("HTTPS://EXAMPLE.org/sparql", [ENDPOINT])).to.equal(true);
    });

    it("does not apply to another endpoint", () => {
      expect(credentialsApplyTo("https://other.org/sparql", [ENDPOINT])).to.equal(false);
      expect(credentialsApplyTo("https://example.org/sparql2", [ENDPOINT])).to.equal(false);
      expect(credentialsApplyTo("https://example.org.other.org/sparql", [ENDPOINT])).to.equal(false);
      expect(credentialsApplyTo("", [ENDPOINT])).to.equal(false);
      expect(credentialsApplyTo(undefined, [ENDPOINT])).to.equal(false);
      expect(credentialsApplyTo(ENDPOINT, [undefined, 3])).to.equal(false);
    });

    it("applies to listed extra endpoints", () => {
      expect(credentialsApplyTo("https://other.org/sparql", [ENDPOINT, "https://other.org/sparql"])).to.equal(true);
    });
  });

  describe("withoutConfiguredCredentials", () => {
    it("keeps the other settings and drops the credentials", () => {
      const config = {
        endpoint: ENDPOINT,
        method: "POST",
        bearerAuth: { token: "t" },
        basicAuth: { username: "u", password: "p" },
        apiKeyAuth: { headerName: "X-Key", apiKey: "k" },
        oauth2Auth: { accessToken: "a" },
        headers: { "X-Secret": "s" },
      };
      const result = withoutConfiguredCredentials(config);
      expect(result).to.deep.equal({ endpoint: ENDPOINT, method: "POST", headers: {} });
      expect(config.bearerAuth).to.deep.equal({ token: "t" });
      expect(config.headers).to.deep.equal({ "X-Secret": "s" });
    });
  });

  describe("stripCopiedCredentials", () => {
    it("removes the values copied from the configuration", () => {
      const config = { bearerAuth: { token: "t" }, headers: { "X-Secret": "s" } };
      const tab = {
        endpoint: ENDPOINT,
        bearerAuth: { token: "t" },
        headers: { "X-Secret": "s", "X-Own": "o" },
      };
      expect(stripCopiedCredentials(tab, config)).to.deep.equal({ endpoint: ENDPOINT, headers: { "X-Own": "o" } });
      expect(tab.bearerAuth).to.deep.equal({ token: "t" });
    });

    it("keeps values that differ from the configuration", () => {
      const config = { bearerAuth: { token: "t" }, headers: { "X-Secret": "s" } };
      const tab = { bearerAuth: { token: "other" }, headers: { "X-Secret": "changed" } };
      expect(stripCopiedCredentials(tab, config)).to.deep.equal(tab);
    });
  });

  describe("addConfiguredCredentials", () => {
    it("adds auth and merges headers, the tab's own values win", () => {
      const result = addConfiguredCredentials(
        { endpoint: ENDPOINT, apiKeyAuth: { headerName: "X-Own", apiKey: "own" }, headers: { "X-A": "tab" } },
        {
          bearerAuth: { token: "t" },
          apiKeyAuth: { headerName: "X-Key", apiKey: "k" },
          headers: { "X-A": "config", "X-B": "config" },
        },
      );
      expect(result).to.deep.equal({
        endpoint: ENDPOINT,
        bearerAuth: { token: "t" },
        apiKeyAuth: { headerName: "X-Own", apiKey: "own" },
        headers: { "X-A": "tab", "X-B": "config" },
      });
    });
  });
});
