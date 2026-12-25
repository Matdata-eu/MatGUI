import * as fs from "fs";
import * as path from "path";
import * as http from "http";
import * as chai from "chai";
import * as puppeteer from "puppeteer";
import { it, describe, before, after, afterEach } from "mocha";
import { setup, destroy, TEST_ORIGIN } from "./utils.js";

const expect = chai.expect;

/**
 * MatGUI embedded in pages of other sites: several instances, a container height, the page's URL hash and
 * theme, destroy(), and pages without storage (issues 311, 312, 313, 318, 319)
 */
describe("Embedding", function () {
  let browser: puppeteer.Browser;
  let server: http.Server | undefined;
  let page: puppeteer.Page | undefined;
  const buildDir = path.resolve("./build");
  const written: string[] = [];

  function writePage(name: string, body: string, htmlAttributes = "") {
    const file = path.join(buildDir, name);
    fs.writeFileSync(
      file,
      `<!DOCTYPE html><html${htmlAttributes}><head><meta charset="utf-8">` +
        `<link rel="stylesheet" href="yasgui.min.css"><script src="yasgui.min.js"></script></head>` +
        `<body style="margin:0">${body}</body></html>`,
    );
    written.push(file);
    return `${TEST_ORIGIN}/${name}`;
  }
  const options = "{ quickStartOnFirstVisit: false, showWhatsNew: false }";

  async function open(url: string) {
    page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 900 });
    // A new document, not a hash change
    await page.goto(url, { waitUntil: "networkidle2" });
    return page;
  }

  before(async function () {
    const refs = await setup(this, buildDir);
    browser = refs.browser;
    server = refs.server;
  });
  afterEach(async () => {
    if (page) {
      await page.evaluate(() => localStorage.clear()).catch(() => {});
      await page.close();
    }
    page = undefined;
  });
  after(async function () {
    written.forEach((file) => fs.rmSync(file, { force: true }));
    return destroy(browser, server);
  });

  it("leaves a hash of the host page alone", async function () {
    const url = writePage(
      "embed-hash.html",
      `<div id="a" style="height:600px"></div><script>window.yasgui = new Yasgui(document.getElementById("a"), ${options})</script>`,
    );
    const p = await open(url + "#/my/route?id=5&x=1");
    expect(await p.evaluate(() => location.hash)).to.equal("#/my/route?id=5&x=1");
  });

  it("removes the hash of a share link once it is opened", async function () {
    const url = writePage(
      "embed-share.html",
      `<div id="a" style="height:600px"></div><script>window.yasgui = new Yasgui(document.getElementById("a"), { ...${options}, autoRunSharedQueries: "never" })</script>`,
    );
    const p = await open(url + "#query=" + encodeURIComponent("SELECT ?shared WHERE {}"));
    expect(await p.evaluate(() => location.href)).to.equal(url);
    expect(await p.evaluate(() => (window as any).yasgui.getTab().getQuery())).to.contain("?shared");
  });

  it("keeps two instances apart, and moves the tabs saved under the old shared key to the first", async function () {
    const url = writePage(
      "embed-two.html",
      `<div id="a" style="height:500px"></div><div id="b" style="height:500px"></div><script>
        window.a = new Yasgui(document.getElementById("a"), { ...${options}, requestConfig: { endpoint: "http://a.example/sparql" } });
        window.b = new Yasgui(document.getElementById("b"), { ...${options}, requestConfig: { endpoint: "http://b.example/sparql" } });
      </script>`,
    );
    // Tabs saved by an earlier version, under the key every instance used
    const p = await open(url);
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem(
        "yagui__config",
        JSON.stringify({
          namespace: "triply",
          exp: 3600,
          time: Date.now() / 1000,
          val: {
            endpointHistory: [],
            tabs: ["old"],
            active: "old",
            tabConfig: {
              old: {
                id: "old",
                name: "Saved before",
                yasqe: { value: "SELECT ?old WHERE {}" },
                yasr: { settings: {} },
                requestConfig: { endpoint: "http://old.example/sparql" },
              },
            },
          },
        }),
      );
    });
    await p.reload({ waitUntil: "networkidle2" });
    const names = () =>
      p.evaluate(() => [
        (window as any).a.getTabs().map((t: any) => t.getName() + " " + t.getEndpoint()),
        (window as any).b.getTabs().map((t: any) => t.getName() + " " + t.getEndpoint()),
      ]);
    expect(await names()).to.deep.equal([
      ["Saved before http://old.example/sparql"],
      ["Query http://b.example/sparql"],
    ]);
    const keys = await p.evaluate(() => Object.keys(localStorage));
    expect(keys).to.include.members(["yagui_a_config", "yagui_b_config"]);
    expect(keys).to.not.include("yagui__config");
    await p.reload({ waitUntil: "networkidle2" });
    expect(await names()).to.deep.equal([
      ["Saved before http://old.example/sparql"],
      ["Query http://b.example/sparql"],
    ]);
  });

  it("stays inside a container with a height, and takes a minimum height in one without", async function () {
    const url = writePage(
      "embed-height.html",
      `<div id="a" style="height:400px"></div><div id="b"></div><p id="after">after</p><script>
        window.a = new Yasgui(document.getElementById("a"), { ...${options}, persistenceId: "ha" });
        window.b = new Yasgui(document.getElementById("b"), { ...${options}, persistenceId: "hb" });
      </script>`,
    );
    const p = await open(url);
    const heights = await p.evaluate(() => ({
      a: (window as any).a.rootEl.getBoundingClientRect().height,
      b: (window as any).b.rootEl.getBoundingClientRect().height,
    }));
    expect(heights.a).to.equal(400);
    expect(heights.b).to.be.greaterThan(700);
  });

  it("removes itself and its page listeners on destroy()", async function () {
    const url = writePage(
      "embed-destroy.html",
      `<div id="a" style="height:600px"></div><script>window.yasgui = new Yasgui(document.getElementById("a"), { ...${options}, persistenceId: null })</script>`,
    );
    const p = await open(url);
    const session = await p.createCDPSession();
    const countListeners = async () => {
      const { result } = await session.send("Runtime.evaluate", { expression: "document" });
      const { listeners } = await session.send("DOMDebugger.getEventListeners", { objectId: result.objectId! });
      return listeners.length;
    };
    const before = await countListeners();
    for (let i = 0; i < 3; i++) {
      await p.evaluate(
        (opts) => {
          (window as any).yasgui.destroy();
          (window as any).yasgui = new (window as any).Yasgui(document.getElementById("a"), opts);
        },
        { quickStartOnFirstVisit: false, showWhatsNew: false, persistenceId: null },
      );
    }
    expect(await countListeners()).to.equal(before);
    expect(await p.evaluate(() => document.getElementById("a")!.children.length)).to.equal(1);
    await p.evaluate(() => (window as any).yasgui.destroy());
    expect(await p.evaluate(() => document.getElementById("a")!.children.length)).to.equal(0);
  });

  it("uses the theme option as the initial theme and leaves the page's data-theme alone", async function () {
    const url = writePage(
      "embed-theme.html",
      `<div id="a" style="height:600px"></div><script>window.yasgui = new Yasgui(document.getElementById("a"), { ...${options}, theme: "light" })</script>`,
      ' data-theme="corporate"',
    );
    const p = await open(url);
    expect(await p.evaluate(() => (window as any).yasgui.rootEl.getAttribute("data-theme"))).to.equal("light");
    expect(await p.evaluate(() => document.documentElement.getAttribute("data-theme"))).to.equal("corporate");
    await p.evaluate(() => (window as any).yasgui.setTheme("dark"));
    await p.reload({ waitUntil: "networkidle2" });
    expect(await p.evaluate(() => (window as any).yasgui.getTheme())).to.equal("dark");
  });

  it("opens one search window with two instances, and ignores F8 in a field of the page", async function () {
    const url = writePage(
      "embed-keys.html",
      `<input id="field"><div id="a" style="height:400px"></div><div id="b" style="height:400px"></div><script>
        window.a = new Yasgui(document.getElementById("a"), { ...${options}, persistenceId: "ka" });
        window.b = new Yasgui(document.getElementById("b"), { ...${options}, persistenceId: "kb" });
      </script>`,
    );
    const p = await open(url);
    await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await p.keyboard.down("Control");
    await p.keyboard.press("k");
    await p.keyboard.up("Control");
    await new Promise((resolve) => setTimeout(resolve, 300));
    const open_ = await p.evaluate(
      () => Array.from(document.querySelectorAll(".yasgui-palette")).filter((el) => !(el as HTMLElement).hidden).length,
    );
    expect(open_).to.equal(1);
    await p.keyboard.press("Escape");
    await p.focus("#field");
    await p.keyboard.press("F8");
    await new Promise((resolve) => setTimeout(resolve, 300));
    const endpointViewOpen = await p.evaluate(() =>
      [(window as any).a, (window as any).b].some(
        (y) => y.sidePanel.state.open && y.sidePanel.state.view === "endpoint",
      ),
    );
    expect(endpointViewOpen).to.equal(false);
  });

  it("starts in a sandboxed iframe without storage", async function () {
    const inner = writePage(
      "embed-sandboxed.html",
      `<div id="a" style="height:500px"></div><script>
        try { window.yasgui = new Yasgui(document.getElementById("a"), ${options}); document.title = "started " + window.yasgui.getTabs().length; }
        catch (e) { document.title = "failed " + e.message; }
      </script>`,
    );
    const outer = path.join(buildDir, "embed-sandbox-host.html");
    fs.writeFileSync(
      outer,
      `<!DOCTYPE html><iframe sandbox="allow-scripts" src="${inner}" width="1000" height="600"></iframe>`,
    );
    written.push(outer);
    const p = await open(`${TEST_ORIGIN}/embed-sandbox-host.html`);
    const frame = p.frames().find((f) => f.url().endsWith("embed-sandboxed.html"))!;
    await frame.waitForFunction(() => document.title.length > 0);
    expect(await frame.evaluate(() => document.title)).to.equal("started 1");
  });
});
