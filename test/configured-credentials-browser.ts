import * as path from "path";
import * as http from "http";
import * as chai from "chai";
import * as puppeteer from "puppeteer";
import { it, describe, before, beforeEach, after, afterEach } from "mocha";
import { setup, destroy, closePage, getPage, TEST_ORIGIN } from "./utils.js";

const expect = chai.expect;

// Both get a 404 from the test server; we only look at the requests
const CONFIGURED = `${TEST_ORIGIN}/configured-endpoint`;
const OTHER = `${TEST_ORIGIN}/other-endpoint`;

describe("Credentials in the configuration", function () {
  let browser: puppeteer.Browser;
  let page: puppeteer.Page;
  let server: http.Server | undefined;
  let requests: { url: string; headers: Record<string, string> }[];

  before(async function () {
    const refs = await setup(this, path.resolve("./build"));
    browser = refs.browser;
    server = refs.server;
  });

  beforeEach(async function () {
    this.timeout(30000);
    page = await getPage(browser, "yasgui.html");
    await page.evaluate(() => localStorage.clear());
    requests = [];
    page.on("request", (request) => {
      const url = request.url();
      if (url.startsWith(CONFIGURED) || url.startsWith(OTHER)) requests.push({ url, headers: request.headers() });
    });
  });

  afterEach(async () => {
    await closePage(this, page);
  });

  after(async function () {
    return destroy(browser, server);
  });

  /** Create a second instance with credentials in its configuration */
  async function createInstance(extra: Record<string, unknown> = {}) {
    await page.evaluate(
      (endpoint, extra) => {
        const Yasgui = (window as any).yasgui.constructor;
        const el = document.createElement("div");
        document.body.appendChild(el);
        (window as any).secured = new Yasgui(el, {
          persistenceId: "credentials-test",
          populateFromUrl: false,
          requestConfig: {
            endpoint,
            bearerAuth: { token: "configured-token" },
            headers: { "X-Configured": "configured-header" },
          },
          ...extra,
        });
      },
      CONFIGURED,
      extra,
    );
  }

  async function runQuery() {
    await page.evaluate(() =>
      (window as any).secured
        .getTab()
        .query()
        .catch(() => {}),
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  function requestsTo(endpoint: string) {
    return requests.filter((r) => r.url.startsWith(endpoint));
  }

  it("sends them to the configured endpoint", async function () {
    await createInstance();
    await runQuery();
    const sent = requestsTo(CONFIGURED);
    expect(sent.length).to.be.greaterThan(0);
    expect(sent[0].headers["authorization"]).to.equal("Bearer configured-token");
    expect(sent[0].headers["x-configured"]).to.equal("configured-header");
  });

  it("does not send them to another endpoint of the tab", async function () {
    await createInstance();
    await page.evaluate((endpoint) => (window as any).secured.getTab().setEndpoint(endpoint), OTHER);
    await runQuery();
    const sent = requestsTo(OTHER);
    expect(sent.length).to.be.greaterThan(0);
    expect(sent[0].headers["authorization"]).to.equal(undefined);
    expect(sent[0].headers["x-configured"]).to.equal(undefined);
    // Back on the configured endpoint, they are sent again
    await page.evaluate((endpoint) => (window as any).secured.getTab().setEndpoint(endpoint), CONFIGURED);
    await runQuery();
    expect(requestsTo(CONFIGURED)[0].headers["authorization"]).to.equal("Bearer configured-token");
  });

  it("does not send them from a new tab on another endpoint", async function () {
    await createInstance();
    await page.evaluate((endpoint) => {
      (window as any).secured.addTab(true, { requestConfig: { endpoint } });
    }, OTHER);
    await runQuery();
    const sent = requestsTo(OTHER);
    expect(sent.length).to.be.greaterThan(0);
    expect(sent[0].headers["authorization"]).to.equal(undefined);
    expect(sent[0].headers["x-configured"]).to.equal(undefined);
  });

  it("sends them to the endpoints listed in credentialEndpoints", async function () {
    await createInstance({ credentialEndpoints: [OTHER] });
    await page.evaluate((endpoint) => (window as any).secured.getTab().setEndpoint(endpoint), OTHER);
    await runQuery();
    expect(requestsTo(OTHER)[0].headers["authorization"]).to.equal("Bearer configured-token");
  });

  it("does not store them", async function () {
    await createInstance();
    await runQuery();
    const stored = await page.evaluate(() => JSON.stringify(localStorage));
    expect(stored).to.not.contain("configured-token");
    expect(stored).to.not.contain("configured-header");
  });
});
