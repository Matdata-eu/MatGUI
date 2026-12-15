import * as path from "path";
import * as http from "http";
import * as chai from "chai";
import * as puppeteer from "puppeteer";
import { it, describe, before, beforeEach, after, afterEach } from "mocha";
import { setup, destroy, closePage, getPage } from "./utils.js";

const expect = chai.expect;

const TURTLE = `@prefix ex: <http://example.org/> .
ex:a a ex:Thing ; ex:name "A"@en ; ex:link ex:b .`;

describe("Downloading graph results in other RDF formats", function () {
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
    await page.waitForSelector(".yasr_downloadIcon");
    // Capture what would be saved instead of downloading it
    await page.evaluate(() => {
      (window as any).__saved = [];
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        if (this.download) (window as any).__saved.push({ name: this.download, href: this.href });
      };
    });
  });

  afterEach(async () => {
    await closePage(this, page);
  });

  after(async function () {
    return destroy(browser, server);
  });

  async function setResponse(data: string, contentType: string) {
    await page.evaluate(
      (data, contentType) =>
        (window as any).yasgui.getTab().getYasr().setResponse({ data, contentType, status: 200, executionTime: 5 }),
      data,
      contentType,
    );
    await page.waitForFunction(() => !!document.querySelector(".yasr_results")?.children.length);
  }

  async function lastSaved(): Promise<{ name: string; text: string }> {
    // A plain promise chain: an async function would be compiled to a helper the page doesn't have
    return page.evaluate(() => {
      const saved = (window as any).__saved;
      const last = saved[saved.length - 1];
      return fetch(last.href)
        .then((response) => response.text())
        .then((text) => ({ name: last.name as string, text }));
    });
  }

  it("offers the RDF formats for a graph result and remembers the choice", async function () {
    await setResponse(TURTLE, "text/turtle");
    expect(await page.$eval(".yasr_downloadMenuBtn", (el) => (el as HTMLElement).hidden)).to.equal(false);

    await page.click(".yasr_downloadMenuBtn");
    await page.waitForSelector(".yasr_downloadMenu:not([hidden])");
    const choices = await page.$$eval(".yasr_downloadMenu_item", (els) =>
      els.map((el) => (el as HTMLElement).dataset.choice),
    );
    expect(choices).to.include.members(["original", "turtle", "ntriples", "trig", "nquads", "jsonld", "rdfxml"]);

    await page.click('.yasr_downloadMenu_item[data-choice="jsonld"]');
    let saved = await lastSaved();
    expect(saved.name).to.match(/\.jsonld$/);
    const doc = JSON.parse(saved.text);
    expect(doc["@context"].ex).to.equal("http://example.org/");
    expect(doc["@graph"][0]["@id"]).to.equal("ex:a");

    // The main button now uses JSON-LD
    expect(await page.$eval(".yasr_downloadIcon", (el) => el.getAttribute("title"))).to.contain("JSON-LD");
    await page.click(".yasr_downloadIcon");
    saved = await lastSaved();
    expect(saved.name).to.match(/\.jsonld$/);

    await page.click(".yasr_downloadMenuBtn");
    await page.click('.yasr_downloadMenu_item[data-choice="rdfxml"]');
    saved = await lastSaved();
    expect(saved.name).to.match(/\.rdf$/);
    expect(saved.text).to.contain('<rdf:Description rdf:about="http://example.org/a">');
  });

  it("shows why RDF/XML can't be written, and keeps the menu open", async function () {
    await setResponse(`<http://e.org/a> <http://e.org/123> "x" .`, "application/n-triples");
    await page.click(".yasr_downloadMenuBtn");
    await page.click('.yasr_downloadMenu_item[data-choice="rdfxml"]');
    const status = await page.$eval(".yasr_downloadMenu_status", (el) => el.textContent);
    expect(status).to.contain("http://e.org/123");
    expect(await page.$eval(".yasr_downloadMenu", (el) => (el as HTMLElement).hidden)).to.equal(false);
  });

  it("keeps the plain download for SELECT results", async function () {
    await setResponse(
      JSON.stringify({
        head: { vars: ["s"] },
        results: { bindings: [{ s: { type: "uri", value: "http://e.org/a" } }] },
      }),
      "application/sparql-results+json",
    );
    expect(await page.$eval(".yasr_downloadMenuBtn", (el) => (el as HTMLElement).hidden)).to.equal(true);
  });

  it("shows RDF/XML and JSON-LD responses as triples and converts them", async function () {
    const xml = `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:ex="http://example.org/">
  <rdf:Description rdf:about="http://example.org/a"><ex:name xml:lang="en">A</ex:name><ex:link rdf:resource="http://example.org/b"/></rdf:Description>
</rdf:RDF>`;
    await setResponse(xml, "application/rdf+xml");
    const bindings = await page.evaluate(() => (window as any).yasgui.getTab().getYasr().results.getBindings().length);
    expect(bindings).to.equal(2);
    expect(await page.$eval(".yasr_downloadMenuBtn", (el) => (el as HTMLElement).hidden)).to.equal(false);
    await page.click(".yasr_downloadMenuBtn");
    await page.click('.yasr_downloadMenu_item[data-choice="turtle"]');
    const saved = await lastSaved();
    expect(saved.text).to.contain("@prefix ex: <http://example.org/>");
    expect(saved.text).to.contain('ex:name "A"@en');

    await setResponse(
      JSON.stringify({ "@context": { ex: "http://example.org/" }, "@id": "ex:a", "ex:p": [1, "x"] }),
      "application/ld+json",
    );
    const count = await page.evaluate(() => (window as any).yasgui.getTab().getYasr().results.getBindings().length);
    expect(count).to.equal(2);
  });

  it("explains a JSON-LD response with a remote context", async function () {
    await setResponse(JSON.stringify({ "@context": "https://schema.org/", name: "x" }), "application/ld+json");
    const error = await page.evaluate(() => (window as any).yasgui.getTab().getYasr().results.getError()?.text);
    expect(error).to.contain("remote context");
  });
});
