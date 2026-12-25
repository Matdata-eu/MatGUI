import * as path from "path";
import * as http from "http";
import * as chai from "chai";
import * as puppeteer from "puppeteer";
import { it, describe, before, beforeEach, after, afterEach } from "mocha";
import { setup, destroy, closePage, getPage } from "./utils.js";

const expect = chai.expect;

/** Keyboard focus in dialogs, menus and the side panel (#322) */
describe("Keyboard focus in dialogs and menus", function () {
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
    await page.setViewport({ width: 1280, height: 800 });
  });

  afterEach(async () => {
    await closePage(this, page);
  });

  after(async function () {
    return destroy(browser, server);
  });

  /** Whether the focused element is inside the element matching the selector */
  const focusInside = (selector: string) =>
    page.evaluate((selector) => !!document.activeElement?.closest(selector), selector);
  const focusedClass = () => page.evaluate(() => document.activeElement?.className || "");

  it("keeps Tab inside Settings and returns the focus to the Settings button on Escape", async function () {
    await page.focus(".yasgui-settingsButton");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".tabSettingsModal", { visible: true });
    for (let i = 0; i < 40; i++) {
      const back = i % 5 === 4;
      if (back) await page.keyboard.down("Shift");
      await page.keyboard.press("Tab");
      if (back) await page.keyboard.up("Shift");
      expect(await focusInside(".tabSettingsModal"), `after ${i + 1} key presses`).to.equal(true);
    }
    await page.keyboard.press("Escape");
    expect(await focusedClass()).to.contain("yasgui-settingsButton");
  });

  it("keeps Tab inside the command palette", async function () {
    await page.focus(".yasgui-settingsButton");
    await page.keyboard.down("Control");
    await page.keyboard.press("KeyK");
    await page.keyboard.up("Control");
    await page.waitForSelector(".yasgui-palette__dialog", { visible: true });
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      expect(await focusInside(".yasgui-palette__dialog")).to.equal(true);
    }
  });

  it("opens the tab menu with the focus in it, moves with the arrow keys and returns to the tab on Escape", async function () {
    await page.focus(".tabsList .tab.active a");
    await page.evaluate(() => {
      const link = document.querySelector(".tabsList .tab.active a")!;
      link.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    await page.waitForSelector(".context-menu [role=menu]");
    const focused = () => page.evaluate(() => document.activeElement?.textContent);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).to.equal("menuitem");
    expect(await focused()).to.equal("New Tab");
    await page.keyboard.press("ArrowDown");
    expect(await focused()).to.equal("Rename Tab");
    await page.keyboard.press("End");
    expect(await focused()).to.equal("Undo close Tab");
    await page.keyboard.press("Escape");
    expect(await page.$(".context-menu")).to.equal(null);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).to.equal("tab");
  });

  it("closes the help and insert menus when Tab leaves them", async function () {
    const help = await page.$(".yasgui-helpButton");
    if (help && (await help.evaluate((el) => el.getAttribute("aria-haspopup") === "menu"))) {
      await page.focus(".yasgui-helpButton");
      await page.keyboard.press("Enter");
      await page.waitForSelector(".yasgui-helpMenu", { visible: true });
      await page.keyboard.press("Tab");
      expect(await page.$eval(".yasgui-helpMenu", (el) => (el as HTMLElement).hidden)).to.equal(true);
    }
    await page.focus(".tabPanel.active .yasgui-insertButton");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".tabPanel.active .yasgui-insertMenu", { visible: true });
    // The search field is not in a menu (only menu items are)
    expect(await page.$eval(".tabPanel.active .yasgui-insertMenu", (el) => el.getAttribute("role"))).to.equal("dialog");
    expect(await page.$(".tabPanel.active [role=menu] input")).to.equal(null);
    await page.keyboard.down("Shift");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.up("Shift");
    expect(await page.$eval(".tabPanel.active .yasgui-insertMenu", (el) => (el as HTMLElement).hidden)).to.equal(true);
  });

  it("moves the focus into the side panel when a rail button opens it", async function () {
    await page.focus(".yasgui-sidePanel__expand");
    await page.keyboard.press("Enter");
    await page.waitForSelector(".yasgui-sidePanel.open .yasgui-sidePanel__body", { visible: true });
    expect(await focusInside(".yasgui-sidePanel")).to.equal(true);
    expect(await page.evaluate(() => document.activeElement !== document.body)).to.equal(true);
  });

  it("announces the result summary and gives switches and the tab close button a 24px touch target", async function () {
    expect(await page.$eval(".tabPanel.active .yasr_response_chip", (el) => el.getAttribute("role"))).to.equal(
      "status",
    );
    await page.setViewport({ width: 390, height: 664, hasTouch: true });
    const box = (selector: string) =>
      page.$eval(selector, (el) => {
        const rect = el.getBoundingClientRect();
        return Math.min(rect.width, rect.height);
      });
    expect(await box(".tabsList .tab.active .closeTab")).to.be.at.least(24);
    await page.click(".yasgui-settingsButton");
    await page.waitForSelector(".tabSettingsModal .settingsSwitch input", { visible: true });
    expect(await box(".tabSettingsModal .settingsSwitch input")).to.be.at.least(24);
  });
});
