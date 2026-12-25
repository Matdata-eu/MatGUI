import * as path from "path";
import * as http from "http";
import * as chai from "chai";
import * as puppeteer from "puppeteer";
import { it, describe, before, beforeEach, after, afterEach } from "mocha";
import { setup, destroy, closePage, getPage } from "./utils.js";

const expect = chai.expect;

const MESSAGE = "No results returned by the query";
const WKT = { type: "literal", datatype: "http://www.opengis.net/ont/geosparql#wktLiteral", value: "POINT(4 51)" };
const answer = (bindings: object[]) => JSON.stringify({ head: { vars: ["w"] }, results: { bindings } });

describe("An answer without rows", function () {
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
  const waitForMessage = () =>
    page.waitForFunction((text) => document.querySelector(".yasr_results")?.textContent === text, {}, MESSAGE);
  const fallbackText = () => page.$eval(".yasr_fallback_info", (el) => el.textContent);
  const selectedView = () => page.$eval(".yasr_btnGroup .yasr_btn.selected", (el) => el.textContent);

  it("says so on the Geo view, which stays selected and draws the next rows", async function () {
    await setResponse(answer([{ w: WKT }]));
    await page.click(".yasr_btn.select_Geo");
    await page.waitForSelector(".yasr_results .leaflet-container");

    await setResponse(answer([]));
    await waitForMessage();
    expect(await fallbackText()).to.equal("");
    expect(await selectedView()).to.equal("Geo");

    await setResponse(answer([{ w: WKT }]));
    await page.waitForSelector(".yasr_results .leaflet-container");
    expect(await page.$(".yasr_noRows")).to.equal(null);
  });

  it("says so on every view that shows rows, also for a graph without triples", async function () {
    for (const [data, contentType] of [
      [answer([]), "application/sparql-results+json"],
      ["@prefix ex: <http://example.org/> .", "text/turtle"],
      ["", "text/turtle"],
    ]) {
      await setResponse(data, contentType);
      for (const view of ["Geo", "Graph", "Chart", "Table"]) {
        await page.click(`.yasr_btn.select_${view}`);
        await waitForMessage();
        expect(await fallbackText()).to.equal("");
        expect(await selectedView()).to.equal(view);
      }
    }
  });

  it("says so for a CONSTRUCT that is answered with an empty body", async function () {
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (!request.url().includes("/no-triples")) return void request.continue();
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      void request.respond({ status: 200, contentType: "application/n-triples", headers, body: "" });
    });
    await page.click(".yasr_btn.select_Geo");
    await page.evaluate(() => {
      const tab = (window as any).yasgui.getTab();
      tab.setEndpoint(location.origin + "/no-triples");
      tab.setQuery("CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }");
      return tab.query().then(() => undefined);
    });
    await waitForMessage();
    expect(await fallbackText()).to.equal("");
  });

  it("still downloads the response as received", async function () {
    await page.click(".yasr_btn.select_Geo");
    await setResponse(answer([]));
    await waitForMessage();
    const saved = await page.evaluate(() => {
      const names: string[] = [];
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        if (this.download) names.push(this.download);
      };
      (window as any).yasgui.getTab().getYasr().download();
      return names;
    });
    expect(saved).to.have.length(1);
    expect(saved[0]).to.match(/\.json$/);
  });

  it("still names the view that can't draw rows it doesn't understand", async function () {
    await page.click(".yasr_btn.select_Geo");
    await setResponse(answer([{ w: { type: "literal", value: "no geometry" } }]));
    await page.waitForFunction(() => !!document.querySelector(".yasr_fallback_info")?.textContent);
    expect(await fallbackText()).to.contain("Geo can't show this result, so it is shown in Table.");
  });
});
