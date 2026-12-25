import * as path from "path";
import * as http from "http";
import * as chai from "chai";
import * as puppeteer from "puppeteer";
import { it, describe, before, beforeEach, after, afterEach } from "mocha";
import { setup, destroy, closePage, getPage } from "./utils.js";

const expect = chai.expect;

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const select = (vars: string[], bindings: object[]) => JSON.stringify({ head: { vars }, results: { bindings } });
const WKT = { type: "literal", datatype: "http://www.opengis.net/ont/geosparql#wktLiteral", value: "POINT(4 51)" };
const NUMBER = { type: "literal", datatype: "http://www.w3.org/2001/XMLSchema#integer", value: "3" };

describe("Result view", function () {
  let browser: puppeteer.Browser;
  let page: puppeteer.Page;
  let server: http.Server | undefined;

  before(async function () {
    const refs = await setup(this, path.resolve("./build"));
    browser = refs.browser;
    server = refs.server;
  });

  beforeEach(async function () {
    this.timeout(30000);
    page = await getPage(browser, "yasgui.html");
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForSelector(".yasr_btn.select_Geo");
  });

  afterEach(async () => {
    await closePage(this, page);
  });

  after(async function () {
    return destroy(browser, server);
  });

  async function setResponse(data: string, contentType = "application/sparql-results+json") {
    await page.evaluate(
      (data, contentType) =>
        (window as any).yasgui.getTab().getYasr().setResponse({ data, contentType, status: 200, executionTime: 5 }),
      data,
      contentType,
    );
  }
  /** Answer requests to `/<name>` with the given response, and run `query` against it */
  async function runAgainst(
    name: string,
    query: string,
    response: { status: number; contentType?: string; body: string },
  ) {
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (!request.url().includes("/" + name)) return void request.continue();
      void request.respond({ ...response, headers: CORS });
    });
    await page.evaluate(
      (name, query) => {
        const tab = (window as any).yasgui.getTab();
        tab.setEndpoint(location.origin + "/" + name);
        tab.setQuery(query);
        return tab.query().then(
          () => undefined,
          () => undefined,
        );
      },
      name,
      query,
    );
  }
  const fallbackText = () => page.$eval(".yasr_fallback_info", (el) => el.textContent);
  const noticeText = () =>
    page
      .waitForSelector(".yasr_results .yasr_notice")
      .then(() => page.$eval(".yasr_results", (el) => el.textContent || ""));
  const drawnView = () => page.evaluate(() => (window as any).yasgui.getTab().getYasr().drawnPlugin);

  it("says that an update is done when the endpoint answers 204", async function () {
    await runAgainst("update-204", 'INSERT DATA { <http://a> <http://b> "c" }', { status: 204, body: "" });
    expect(await noticeText()).to.match(/^Update done in [\d.]+ s$/);
    expect(await fallbackText()).to.equal("");
  });

  it("says that an update is done also with the Response view selected", async function () {
    await page.click(".yasr_btn.select_response");
    await runAgainst("update-200", 'INSERT DATA { <http://a> <http://b> "c" }', {
      status: 200,
      contentType: "text/html",
      body: "<html><body><p>Insert into &lt;g&gt;, 1 (or less) triples -- done</p></body></html>",
    });
    const text = await noticeText();
    expect(text).to.contain("Update done");
    expect(text).to.contain("Insert into <g>, 1 (or less) triples -- done");
  });

  it("says that a web page is not SPARQL results", async function () {
    await runAgainst("web-page", "SELECT * WHERE { ?s ?p ?o } LIMIT 1", {
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: "<!DOCTYPE html><html><head><title>Home</title></head><body>Welcome</body></html>",
    });
    expect(await noticeText()).to.contain("This address returned a web page, not SPARQL results.");
    expect(await fallbackText()).to.equal("");
    // The page source stays available in the Response view
    await page.click(".yasr_btn.select_response");
    await page.waitForFunction(() => document.querySelector(".yasr_results")?.textContent?.includes("Welcome"));
  });

  it("falls back to the Table, not the Response view, after Chart", async function () {
    await setResponse(select(["n"], [{ n: NUMBER }]));
    await page.click(".yasr_btn.select_Chart");
    await page.waitForFunction(() => (window as any).yasgui.getTab().getYasr().drawnPlugin === "Chart");
    await setResponse(select(["s"], [{ s: { type: "uri", value: "http://example.org/a" } }]));
    await page.waitForFunction(() => (window as any).yasgui.getTab().getYasr().drawnPlugin === "Table");
    expect(await fallbackText()).to.contain("Chart can't show this result, so it is shown in Table.");
  });

  it("falls back to the Graph for a CONSTRUCT result after Geo", async function () {
    await setResponse(select(["w"], [{ w: WKT }]));
    await page.click(".yasr_btn.select_Geo");
    await page.waitForSelector(".yasr_results .leaflet-container");
    await setResponse("<http://example.org/a> <http://example.org/b> <http://example.org/c> .", "text/turtle");
    await page.waitForFunction(() => (window as any).yasgui.getTab().getYasr().drawnPlugin === "Graph");
    expect(await drawnView()).to.equal("Graph");
  });

  it("does not switch to a view that can't show the result", async function () {
    await setResponse(select(["s"], [{ s: { type: "uri", value: "http://example.org/a" } }]));
    await page.waitForSelector(".yasr_btn.select_Graph.disabled");
    const graph = await page.$eval(".yasr_btn.select_Graph", (el) => ({
      ariaDisabled: el.getAttribute("aria-disabled"),
      title: el.getAttribute("title"),
    }));
    expect(graph.ariaDisabled).to.equal("true");
    expect(graph.title).to.equal("Graph can't show this result");
    await page.click(".yasr_btn.select_Graph");
    expect(await drawnView()).to.equal("Table");
    expect(await page.$eval(".yasr_btn.select_Table", (el) => el.getAttribute("aria-disabled"))).to.equal(null);
  });

  it("fits fullscreen results with a plugin toolbar in the window", async function () {
    await page.setViewport({ width: 1024, height: 768 });
    await setResponse(select(["w"], [{ w: WKT }]));
    await page.click(".yasr_btn.select_Geo");
    await page.waitForSelector(".yasr_results .leaflet-container");
    await page.click(".yasr_fullscreenButton");
    await page.waitForSelector(".yasr.fullscreen");
    await new Promise((resolve) => setTimeout(resolve, 300));
    const sizes = await page.evaluate(() => ({
      yasrBottom: document.querySelector(".yasr.fullscreen")!.getBoundingClientRect().bottom,
      resultsBottom: document.querySelector(".yasr_results")!.getBoundingClientRect().bottom,
      mapBottom: document.querySelector(".yasr_results .leaflet-container")!.getBoundingClientRect().bottom,
    }));
    expect(sizes.yasrBottom).to.be.at.most(768);
    expect(sizes.resultsBottom).to.be.at.most(768);
    expect(sizes.mapBottom).to.be.at.most(768);
  });

  it("downloads CSV with a byte order mark and a dated file name", async function () {
    await setResponse(select(["name"], [{ name: { type: "literal", value: "Liège" } }]));
    await page.waitForFunction(() => (window as any).yasgui.getTab().getYasr().drawnPlugin === "Table");
    const file = await page.evaluate(() => {
      const files: { name: string; href: string }[] = [];
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        if (this.download) files.push({ name: this.download, href: this.href });
      };
      (window as any).yasgui.getTab().getYasr().download();
      return files[files.length - 1];
    });
    const start = await page.evaluate(
      (href) =>
        fetch(href)
          .then((response) => response.arrayBuffer())
          .then((buffer) => Array.from(new Uint8Array(buffer).slice(0, 3))),
      file.href,
    );
    const saved = { name: file.name, start };
    expect(saved.name).to.match(/-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(saved.start).to.deep.equal([0xef, 0xbb, 0xbf]);
  });
});
