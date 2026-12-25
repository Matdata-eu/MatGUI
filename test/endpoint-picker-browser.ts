import * as path from "path";
import * as http from "http";
import * as chai from "chai";
import * as puppeteer from "puppeteer";
import { it, describe, before, beforeEach, after, afterEach } from "mocha";
import { setup, destroy, closePage, getPage } from "./utils.js";

const expect = chai.expect;

/** The endpoint picker as a combobox (#325) */
describe("Endpoint picker", function () {
  let browser: puppeteer.Browser;
  let page: puppeteer.Page;
  let server: http.Server | undefined;
  const field = ".tabPanel.active .endpointPicker .autocomplete";
  const dropdown = ".tabPanel.active .endpointDropdown";

  before(async function () {
    const refs = await setup(this, path.resolve("./build"));
    browser = refs.browser;
    server = refs.server;
  });

  beforeEach(async function () {
    this.timeout(30000);
    page = await getPage(browser, "yasgui.html");
    await page.evaluate(() => localStorage.clear());
    await page.evaluate(() => localStorage.setItem("matgui_quickStart_seen", "1"));
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForSelector(".yasgui-runButton");
    await page.setViewport({ width: 1280, height: 800 });
    // Quick switch endpoints, as on matgui.matdata.eu
    await page.evaluate(() => {
      const tab = (window as any).yasgui.getTab();
      tab.endpointSelect.setQuickSwitch(
        ["ERA", "CRD", "EU Data", "EU Publications", "OSM", "Wikidata", "DBpedia", "UniProt"].map((label, i) => ({
          label,
          endpoint: `https://example${i}.org/sparql`,
        })),
      );
    });
  });

  afterEach(async () => {
    await closePage(this, page);
  });

  after(async function () {
    return destroy(browser, server);
  });

  const state = () =>
    page.$eval(field, (input) => {
      const active = input.getAttribute("aria-activedescendant");
      return {
        expanded: input.getAttribute("aria-expanded"),
        active: active ? document.getElementById(active)?.textContent?.trim() : undefined,
        focused: document.activeElement === input,
        value: (input as HTMLInputElement).value,
      };
    });

  it("is a combobox that opens with the arrow keys, not on focus, and keeps its options out of the Tab order", async function () {
    const attrs = await page.$eval(field, (input) => ({
      role: input.getAttribute("role"),
      controls: !!document.getElementById(input.getAttribute("aria-controls") || ""),
      listbox: document.getElementById(input.getAttribute("aria-controls") || "")?.getAttribute("role"),
    }));
    expect(attrs).to.deep.equal({ role: "combobox", controls: true, listbox: "listbox" });
    await page.focus(field);
    expect((await state()).expanded).to.equal("false");
    await page.keyboard.press("ArrowDown");
    expect((await state()).expanded).to.equal("true");
    await page.keyboard.press("ArrowDown");
    expect((await state()).active).to.match(/^ERA/);
    await page.keyboard.press("ArrowDown");
    expect((await state()).active).to.match(/^CRD/);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    expect((await state()).active).to.equal("Manage endpoints");
    // Every option is out of the Tab order and named by the text it shows
    const options = await page.$$eval(`${dropdown} [role=option]`, (els) =>
      els.map((el) => ({ tabbable: (el as HTMLElement).tabIndex >= 0, label: el.getAttribute("aria-label") })),
    );
    expect(options.filter((option) => option.tabbable || option.label)).to.deep.equal([]);
    // Escape closes the list and keeps the focus in the field
    await page.keyboard.press("Escape");
    expect(await state()).to.include({ expanded: "false", focused: true });
  });

  it("uses the highlighted endpoint on Enter and keeps the focus in the field", async function () {
    await page.focus(field);
    await page.keyboard.press("ArrowDown");
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    expect(await state()).to.include({ expanded: "false", focused: true, value: "https://example2.org/sparql" });
    expect((await state()).active).to.equal(undefined);
    // The next Tab goes straight to the next control, past the list
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).to.equal("Clear endpoint");
  });

  it("opens below the field and inside the screen on a phone", async function () {
    await page.setViewport({ width: 390, height: 664, hasTouch: true });
    await page.tap(field);
    await page.waitForSelector(`${dropdown}`, { visible: true });
    const box = await page.evaluate((dropdown) => {
      const list = document.querySelector(dropdown)!.getBoundingClientRect();
      const picker = document.querySelector(".tabPanel.active .endpointPicker")!.getBoundingClientRect();
      return { top: list.top, bottom: list.bottom, left: list.left, right: list.right, pickerBottom: picker.bottom };
    }, dropdown);
    expect(box.top).to.be.at.least(box.pickerBottom);
    expect(box.bottom).to.be.at.most(664);
    expect(box.left).to.be.at.least(0);
    expect(box.right).to.be.at.most(390);
  });
});
