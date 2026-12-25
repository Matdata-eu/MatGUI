import * as path from "path";
import * as http from "http";
import * as chai from "chai";
import * as puppeteer from "puppeteer";
import { it, describe, before, beforeEach, after, afterEach } from "mocha";
import { setup, destroy, closePage, getPage } from "./utils.js";

const expect = chai.expect;

const TURTLE = `@prefix ex: <http://ex.org/> .
ex:r ex:reifies <<( ex:a ex:b "x"@en )>> .
<< ex:a ex:b ex:c >> ex:source ex:d .
`;

describe("A CONSTRUCT answer in Turtle with RDF 1.2 triple terms", function () {
  let browser: puppeteer.Browser;
  let page: puppeteer.Page;
  let server: http.Server | undefined;
  let errors: string[] = [];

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
    await page.waitForSelector(".yasr_btn.select_Graph");
    errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
  });

  afterEach(async () => {
    await closePage(this, page);
  });

  after(async function () {
    return destroy(browser, server);
  });

  it("is shown in the Table, Graph and Response views", async function () {
    await page.evaluate(
      (data) =>
        (window as any).yasgui
          .getTab()
          .getYasr()
          .setResponse({ data, contentType: "text/turtle", status: 200, executionTime: 5 }),
      TURTLE,
    );
    for (const view of ["Table", "Graph", "response"]) {
      await page.click(`.yasr_btn.select_${view}`);
      await page.waitForFunction((view) => (window as any).yasgui.getTab().getYasr().drawnPlugin === view, {}, view);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(await page.$eval(".yasr_fallback_info", (el) => el.textContent), view).to.equal("");
    }
    await page.click(".yasr_btn.select_Table");
    await page.waitForFunction(() => document.querySelector(".yasr_results")?.textContent?.includes("<<( "));
    expect(errors).to.deep.equal([]);
  });
});
