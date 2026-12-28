import * as path from "path";
import * as http from "http";
import * as chai from "chai";
import * as puppeteer from "puppeteer";
import { it, describe, before, beforeEach, after, afterEach } from "mocha";
import { setup, destroy, closePage, getPage } from "./utils.js";

const expect = chai.expect;

/** The findings of axe-core in #285 */
describe("Accessibility of the MatGUI page", function () {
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
    await page.evaluate(() => localStorage.setItem("matgui_quickStart_seen", "1"));
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForSelector(".yasgui-runButton");
  });

  afterEach(async () => {
    await closePage(this, page);
  });

  after(async function () {
    return destroy(browser, server);
  });

  /** The name and role assistive technology gets for an element */
  async function exposed(selector: string) {
    const element = await page.$(selector);
    const node = await page.accessibility.snapshot({ root: element!, interestingOnly: false });
    return { role: node?.role, name: node?.name };
  }
  const addTabs = (names: string[]) =>
    page.evaluate((names) => {
      for (const name of names) (window as any).yasgui.addTab(false, { name });
    }, names);

  it("keeps the rail of the closed side panel available, and closes its body to the keyboard", async function () {
    await page.setViewport({ width: 1400, height: 900 });
    const rail = ".yasgui-sidePanel__expand";
    expect(await page.$eval(".yasgui-sidePanel", (el) => el.classList.contains("open"))).to.equal(false);
    expect(await page.$(".yasgui [aria-hidden=true] button:not([tabindex='-1'])")).to.equal(null);
    expect((await exposed(rail)).name).to.contain("Open side panel");
    expect(await page.$eval(".yasgui-sidePanel__body", (el) => getComputedStyle(el).display)).to.equal("none");
    await page.click(rail);
    await page.waitForSelector(".yasgui-sidePanel.open .yasgui-sidePanel__body", { visible: true });
  });

  it("names the editor and names the search and Run buttons by the text they show", async function () {
    await page.setViewport({ width: 1400, height: 900 });
    expect(await exposed(".tabPanel.active .cm-content")).to.deep.equal({ role: "textbox", name: "SPARQL query" });
    expect((await exposed(".yasgui-commandSearch")).name).to.equal("Search queries and commands");
    expect((await exposed(".yasgui-runButton")).name).to.equal("Run");
    // Only the icon is left of the search button on a small screen
    await page.setViewport({ width: 390, height: 844 });
    expect((await exposed(".yasgui-commandSearch")).name).to.contain("Search queries, commands and settings");
  });

  it("has only tabs in the tab list, and points at panels that exist", async function () {
    await addTabs(["Second", "Third"]);
    const roles = await page.$$eval(".tabsList [role=tablist] > *", (els) =>
      els.map((el) => [el.getAttribute("role"), el.firstElementChild?.getAttribute("role")].join(" > ")),
    );
    expect(roles).to.deep.equal(["presentation > tab", "presentation > tab", "presentation > tab"]);
    expect(await page.$$eval(".tabsList [role=tablist] button", (els) => els.length)).to.equal(0);
    const missing = () =>
      page.$$eval(
        ".tabsList [aria-controls]",
        (els) => els.filter((el) => !document.getElementById(el.getAttribute("aria-controls")!)).length,
      );
    expect(await missing()).to.equal(0);
    await page.click(".tabsList .tab:nth-child(2) a");
    expect(await page.$$eval(".tabsList [aria-controls]", (els) => els.length)).to.equal(2);
    expect(await missing()).to.equal(0);
  });

  it("moves between the tabs with the arrow keys, and to the add button with Tab", async function () {
    await addTabs(["Second", "Third"]);
    const focused = () =>
      page.evaluate(
        () => document.activeElement?.querySelector("span")?.textContent || document.activeElement?.className,
      );
    await page.focus(".tabsList .tab.active a");
    const first = await focused();
    const seen: (string | undefined)[] = [];
    for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft"] as const) {
      await page.keyboard.press(key);
      seen.push(await focused());
    }
    expect(seen).to.deep.equal(["Second", "Third", first, "Third"]);
    await page.keyboard.press("Tab");
    expect(await focused()).to.equal("addTab");
  });

  /** Waits until the splitter says the size its element has, and returns what it says */
  async function splitterValue(splitter: string, element: string, side: "width" | "height") {
    await page.waitForFunction(
      (splitter, element, side) => {
        const size = document.querySelector(element)!.getBoundingClientRect()[side];
        const now = document.querySelector(splitter)!.getAttribute("aria-valuenow");
        return now !== null && Math.abs(Number(now) - size) <= 1;
      },
      { timeout: 3000 },
      splitter,
      element,
      side,
    );
    const [min, now, max] = await page.$eval(splitter, (el) =>
      ["min", "now", "max"].map((name) => Number(el.getAttribute(`aria-value${name}`) ?? NaN)),
    );
    expect(now).to.be.within(min, max);
    return now;
  }
  async function drag(splitter: string, x: number, y: number) {
    const box = (await (await page.$(splitter))!.boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + x, from.y + y, { steps: 4 });
    await page.mouse.up();
  }

  it("says where the resize bar of the editor is, also after it moved (#348)", async function () {
    await page.setViewport({ width: 1400, height: 900 });
    const bar = ".tabPanel.active .horizontalResizeWrapper";
    const value = () => splitterValue(bar, ".tabPanel.active .yasqe .cm-editor", "height");
    const start = await value();
    await drag(bar, 0, 90);
    expect(await value()).to.equal(start + 90);
    await page.focus(bar);
    await page.keyboard.press("ArrowUp");
    expect(await value()).to.equal(start + 70);
    await page.evaluate(() => (window as any).yasgui.getTab().getYasqe().setValue("# line\n".repeat(80)));
    await page.click(bar, { count: 2 });
    await page.waitForFunction((bar) => Number(document.querySelector(bar)!.ariaValueNow) > 900, {}, bar);
    await value();
  });

  it("says where the splitters of the results and the side panel are, also after they moved (#348)", async function () {
    await page.setViewport({ width: 1400, height: 900 });
    await page.click(".yasgui-sidePanel__expand");
    const panel = ".yasgui-sidePanel__resizer";
    const panelValue = () => splitterValue(panel, ".yasgui-sidePanel", "width");
    const panelStart = await panelValue();
    await page.focus(panel);
    await page.keyboard.press("ArrowRight");
    expect(await panelValue()).to.equal(panelStart + 20);

    await page.evaluate(() => (window as any).yasgui.getTab().toggleOrientation());
    const split = ".tabPanel.active .verticalResizeWrapper";
    await page.waitForSelector(split, { visible: true });
    const splitValue = () => splitterValue(split, ".tabPanel.active .editorwrapper", "width");
    const splitStart = await splitValue();
    await drag(split, -50, 0);
    expect(await splitValue()).to.be.closeTo(splitStart - 50, 1);
    await page.click(split, { count: 2 });
    expect(await splitValue()).to.be.closeTo(splitStart, 1);
  });
});
