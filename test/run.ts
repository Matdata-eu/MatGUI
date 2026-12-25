import "source-map-support/register.js";
import * as puppeteer from "puppeteer";

import * as path from "path";
import * as http from "http";
import * as chai from "chai";
import { it, describe, before, beforeEach, after, afterEach } from "mocha";
const expect = chai.expect;
import Yasqe from "@matdata/yasqe";
//@ts-ignore ignore unused warning
import { setup, destroy, closePage, getPage, makeScreenshot, inspectLive, wait } from "./utils.js";
import "./a11y-browser.js";
import "./endpoint-describe-browser.js";
import "./iri-hover-browser.js";
import "./quick-start-browser.js";
import "./ai-assistant-browser.js";
import "./sparql-anything-browser.js";
import "./whats-new-browser.js";
import "./share-link-browser.js";
import "./web-workspace-browser.js";
import "./rdf-download-browser.js";
import "./rdf12-turtle-browser.js";
import "./endpoint-picker-browser.js";
import "./keyboard-focus-browser.js";
import "./no-rows-browser.js";
import "./result-view-browser.js";
import "./configured-credentials-browser.js";
import "./embedding-browser.js";

declare var window: Window & {
  Yasqe: typeof Yasqe;
  yasqe: Yasqe;
};

describe("Yasqe", function () {
  // Define global variables
  let browser: puppeteer.Browser;
  let page: puppeteer.Page;
  let server: http.Server | undefined;

  /**
   * When issuing page.keyboard.type commands, codemirror might not have processed the command
   * fully when that promise is resolved.
   * So, use our own function where we wait for codemirror to have processed all key-downs
   */
  async function type(text: string) {
    await page.keyboard.type(text);
    await page.waitForFunction(`window.yasqe.getValue().indexOf("${text}") >= 0`, { timeout: 600 });
  }
  before(async function () {
    const refs = await setup(this, path.resolve("./build"));
    browser = refs.browser;
    server = refs.server;
  });

  beforeEach(async function () {
    this.timeout(30000);
    page = await getPage(browser, "yasqe.html");
    await page.evaluate(() => localStorage.clear());
  });

  afterEach(async () => {
    await closePage(this, page);
  });

  after(async function () {
    return destroy(browser, server);
  });

  it("get a value", async function () {
    const value = await page.evaluate(() => {
      return window.yasqe.getValue();
    });
    expect(value).to.contain("SELECT");
  });

  async function waitForAutocompletionPopup(shouldNotHaveLength?: number): Promise<number | undefined> {
    if (shouldNotHaveLength) {
      // CodeMirror 6 renders completions as `.cm-tooltip.CodeMirror-hints > ul > li`
      await page.waitForFunction(
        `document.querySelectorAll('.CodeMirror-hints li').length !== ${shouldNotHaveLength}`,
        { timeout: 600 },
      );
    } else {
      await page.waitForSelector(`.CodeMirror-hints`, { timeout: 600 });
      await wait(20);
    }
    return page.evaluate(() => {
      const items = document.querySelectorAll(".CodeMirror-hints li");
      return items.length || undefined;
    });
  }

  async function issueAutocompletionKeyCombination() {
    await page.keyboard.down("Control");
    await page.keyboard.press("Space");
    await page.keyboard.up("Control");
  }

  describe("Editor buttons", function () {
    function countButtons() {
      return page.evaluate(() => {
        const wrapper = window.yasqe.getWrapperElement();
        return {
          share: wrapper.querySelectorAll(".yasqe_share").length,
          fullscreen: wrapper.querySelectorAll(".yasqe_fullscreenButton").length,
          menu: Array.from(wrapper.querySelectorAll(".yasqe_hamburgerMenuItem span")).map((el) => el.textContent),
        };
      });
    }
    it("shows the share and fullscreen buttons by default", async function () {
      const buttons = await countButtons();
      expect(buttons.share).to.equal(1);
      expect(buttons.fullscreen).to.equal(1);
      expect(buttons.menu).to.include.members(["Share", "Fullscreen"]);
    });
    it("hides them with showShareButton and showFullscreenButton", async function () {
      await page.evaluate(() => {
        const el = document.createElement("div");
        document.body.appendChild(el);
        window.yasqe = new window.Yasqe(el, { showShareButton: false, showFullscreenButton: false });
      });
      const buttons = await countButtons();
      expect(buttons.share).to.equal(0);
      expect(buttons.fullscreen).to.equal(0);
      expect(buttons.menu).to.not.include.members(["Share"]);
      expect(buttons.menu).to.not.include.members(["Fullscreen"]);
    });
  });

  describe("Autoformatting", function () {
    it("With literal", async function () {
      const value = await page.evaluate(() => {
        window.yasqe.setValue(
          `PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> select * {   ?a rdf:b ?c ;     rdf:d "e" ;     rdf:f rdf:g .}`,
        );
        window.yasqe.autoformat();
        return window.yasqe.getValue();
      });
      expect(value).to.equal(`PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
select * {
  ?a rdf:b ?c ;
     rdf:d "e" ;
     rdf:f rdf:g .
}`);
    });
  });

  describe("Syntax error tooltip", function () {
    async function hoverErrorIcon() {
      await page.waitForSelector(".parseErrorIcon");
      const box = await (await page.$(".parseErrorIcon"))!.boundingBox();
      await page.mouse.move(box!.x + 4, box!.y + 4);
      await wait(50);
    }
    const visibleTooltips = () =>
      page.evaluate(
        () =>
          Array.from(document.querySelectorAll<HTMLElement>(".yasqe_tooltip")).filter((t) => t.style.display !== "none")
            .length,
      );
    it("Should hide the tooltip when the error is fixed with the keyboard", async function () {
      await page.evaluate(() => {
        window.yasqe.setValue("SELECT * WHERE { ?s ?p }");
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: 23 });
      });
      await hoverErrorIcon();
      expect(await visibleTooltips()).to.equal(1);
      await type("?o ");
      await wait(50);
      expect(await page.evaluate(() => document.querySelectorAll(".parseErrorIcon").length)).to.equal(0);
      expect(await visibleTooltips()).to.equal(0);
    });
    it("Should not pile up tooltips", async function () {
      await page.evaluate(() => window.yasqe.setValue("SELECT * WHERE { ?s ?p }"));
      for (let i = 0; i < 3; i++) {
        await hoverErrorIcon();
        await page.evaluate(() => window.yasqe.setValue("SELECT * WHERE { ?s ?p }"));
      }
      await hoverErrorIcon();
      expect(await page.evaluate(() => document.querySelectorAll(".yasqe_tooltip").length)).to.equal(1);
      expect(await visibleTooltips()).to.equal(1);
    });
  });

  describe("SPARQL 1.2", function () {
    const sparql12Query = `VERSION "1.2"
PREFIX : <http://example.org/>
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
SELECT * WHERE {
  ?person :name "Alice"@en--ltr ~ ?r {| :statedBy ?authority |} .
  << ?person :jobTitle "Designer" >> :accordingTo ?source .
  ?r rdf:reifies <<( ?person :name "Alice"@en--ltr )>> .
  FILTER(isTRIPLE(TRIPLE(?person, :name, "Alice")) && hasLANGDIR(?x))
}`;

    function checkSyntax(query: string) {
      return page.evaluate((query) => {
        window.yasqe.setValue(query);
        window.yasqe.checkSyntax();
        return {
          valid: window.yasqe.queryValid,
          errorIcons: document.querySelectorAll(".parseErrorIcon").length,
        };
      }, query);
    }

    it("Should mark a valid SPARQL 1.2 query as valid", async function () {
      const result = await checkSyntax(sparql12Query);
      expect(result.valid).to.be.true;
      expect(result.errorIcons).to.equal(0);
    });

    it("Should mark an annotation after a property path as invalid", async function () {
      const result = await checkSyntax(`PREFIX : <http://example.org/>
SELECT * WHERE {
  ?s :p/:q ?o {| :source ?g |} .
}`);
      expect(result.valid).to.be.false;
      expect(result.errorIcons).to.equal(1);
    });

    for (const formatterType of ["sparql-formatter", "legacy"] as const) {
      it(`Should keep a SPARQL 1.2 query valid when formatting with ${formatterType}`, async function () {
        const result = await page.evaluate(
          (query, formatterType) => {
            if (!window.yasqe.persistentConfig) {
              window.yasqe.persistentConfig = { query: "", editorHeight: "300px" };
            }
            window.yasqe.persistentConfig.formatterType = formatterType;
            window.yasqe.setValue(query);
            window.yasqe.format();
            window.yasqe.checkSyntax();
            return { valid: window.yasqe.queryValid, value: window.yasqe.getValue() };
          },
          sparql12Query,
          formatterType,
        );
        expect(result.valid, result.value).to.be.true;
        for (const token of ["<<(", ")>>", "<<", ">>", "{|", "|}", "~", "@en--ltr", "VERSION"]) {
          expect(result.value).to.contain(token);
        }
      });
    }
  });

  describe("SPARQL Formatter", function () {
    it("Should format with sparql-formatter", async function () {
      const value = await page.evaluate(() => {
        window.yasqe.setValue(
          `PREFIX rdf:<http://www.w3.org/1999/02/22-rdf-syntax-ns#> SELECT * WHERE {?sub ?pred ?obj .} LIMIT 10`,
        );
        window.yasqe.formatQuery();
        return window.yasqe.getValue();
      });
      // sparql-formatter produces formatted output with proper line breaks
      expect(value).to.contain("PREFIX rdf:");
      expect(value).to.contain("SELECT *");
      expect(value).to.contain("WHERE {");
      expect(value).to.contain("LIMIT 10");
      // Verify it's multi-line (not on one line)
      expect(value.split("\n").length).to.be.greaterThan(3);
    });

    it("Should format SPARQL 1.2 and keep comments in place", async function () {
      const value = await page.evaluate(() => {
        if (window.yasqe.persistentConfig) window.yasqe.persistentConfig.formatterType = "sparql-formatter";
        window.yasqe.setValue(
          `SELECT * WHERE { :a :b :c ~:r {| :source ?src |} . << :s :p :o >> :q ?x . GRAPH ?g {\n# inside the graph\n} }`,
        );
        window.yasqe.formatQuery();
        return window.yasqe.getValue();
      });
      expect(value).to.equal(
        [
          "SELECT *",
          "WHERE {",
          "  :a :b :c ~ :r {| :source ?src |} .",
          "  << :s :p :o >> :q ?x .",
          "  GRAPH ?g {",
          "    # inside the graph",
          "  }",
          "}",
        ].join("\n"),
      );
    });

    it("Should format with legacy formatter when selected", async function () {
      const value = await page.evaluate(() => {
        // Set formatter type to legacy
        if (!window.yasqe.persistentConfig) {
          window.yasqe.persistentConfig = { query: "", editorHeight: "300px" };
        }
        window.yasqe.persistentConfig.formatterType = "legacy";

        window.yasqe.setValue(`PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> select * {   ?a rdf:b ?c .}`);
        window.yasqe.format();
        return window.yasqe.getValue();
      });
      // Legacy formatter produces specific formatting
      expect(value).to.contain("PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>");
      expect(value).to.contain("select * {");
      expect(value.split("\n").length).to.be.greaterThan(1);
    });

    it("Should auto-format on query execution when enabled", async function () {
      const executed = await page.evaluate(() => {
        // Set up auto-format on query
        if (!window.yasqe.persistentConfig) {
          window.yasqe.persistentConfig = { query: "", editorHeight: "300px" };
        }
        window.yasqe.persistentConfig.autoformatOnQuery = true;
        window.yasqe.persistentConfig.formatterType = "sparql-formatter";

        // Type an unformatted query (a query that is only loaded is not formatted on run)
        window.yasqe.setValue("");
        window.yasqe.replaceRange(
          `PREFIX rdf:<http://www.w3.org/1999/02/22-rdf-syntax-ns#> SELECT * WHERE {?sub ?pred ?obj} LIMIT 10`,
          { line: 0, ch: 0 },
        );

        // Trigger query (it will fail but that's ok, we're testing formatting)
        window.yasqe.query().catch(() => {});

        // Wait a moment for format to apply
        return new Promise((resolve) => {
          setTimeout(() => {
            const formatted = window.yasqe.getValue();
            resolve({
              isFormatted: formatted.split("\n").length > 3,
              value: formatted,
            });
          }, 100);
        });
      });

      expect((executed as any).isFormatted).to.be.true;
      expect((executed as any).value).to.contain("SELECT *");
      expect((executed as any).value).to.contain("WHERE {");
    });

    it("Should not auto-format on query execution when disabled", async function () {
      const result = await page.evaluate(() => {
        // Disable auto-format on query
        if (!window.yasqe.persistentConfig) {
          window.yasqe.persistentConfig = { query: "", editorHeight: "300px" };
        }
        window.yasqe.persistentConfig.autoformatOnQuery = false;

        // Set unformatted query
        const originalQuery = `PREFIX rdf:<http://www.w3.org/1999/02/22-rdf-syntax-ns#> SELECT * WHERE {?sub ?pred ?obj} LIMIT 10`;
        window.yasqe.setValue("");
        window.yasqe.replaceRange(originalQuery, { line: 0, ch: 0 });

        // Trigger query (it will fail but that's ok)
        window.yasqe.query().catch(() => {});

        // Check immediately - should not be formatted
        const afterQuery = window.yasqe.getValue();
        return {
          unchanged: originalQuery === afterQuery,
          value: afterQuery,
        };
      });

      expect((result as any).unchanged).to.be.true;
    });

    it("Should not format a loaded query on run, so a saved query doesn't change", async function () {
      const unchanged = await page.evaluate(() => {
        if (!window.yasqe.persistentConfig) {
          window.yasqe.persistentConfig = { query: "", editorHeight: "300px" };
        }
        window.yasqe.persistentConfig.autoformatOnQuery = true;
        window.yasqe.persistentConfig.formatterType = "sparql-formatter";
        const query = `SELECT * WHERE {?s ?p ?o} LIMIT 1`;
        window.yasqe.setValue(query);
        window.yasqe.query().catch(() => {});
        return window.yasqe.getValue() === query;
      });
      expect(unchanged).to.be.true;
    });

    it("Should keep the cursor on the same spot when formatting on run", async function () {
      const result = await page.evaluate(() => {
        if (!window.yasqe.persistentConfig) {
          window.yasqe.persistentConfig = { query: "", editorHeight: "300px" };
        }
        window.yasqe.persistentConfig.autoformatOnQuery = true;
        window.yasqe.persistentConfig.formatterType = "sparql-formatter";
        let query = "PREFIX ex: <http://ex.org/> SELECT * WHERE {";
        for (let i = 0; i < 40; i++) query += ` ?s${i} ex:p ?o${i} .`;
        query += " ?target ex:q ?z } LIMIT 5";
        window.yasqe.setValue("");
        window.yasqe.replaceRange(query, { line: 0, ch: 0 });
        const doc = window.yasqe.getDoc();
        doc.setCursor(doc.posFromIndex(window.yasqe.getValue().indexOf("?target") + 3));
        window.yasqe.query().catch(() => {});
        const cursor = doc.getCursor();
        const line = doc.getLine(cursor.line);
        let changes = 0;
        window.yasqe.on("change", () => changes++);
        // Already formatted: running again changes nothing
        window.yasqe.query().catch(() => {});
        return {
          lines: window.yasqe.lineCount(),
          around: line.slice(0, cursor.ch) + "|" + line.slice(cursor.ch),
          changes,
        };
      });
      expect(result.lines).to.be.greaterThan(40);
      expect(result.around.trim()).to.equal("?ta|rget ex:q ?z .");
      expect(result.changes).to.equal(0);
    });

    it("Should leave a query with a syntax error alone on run, without selecting it", async function () {
      const result = await page.evaluate(() => {
        if (!window.yasqe.persistentConfig) {
          window.yasqe.persistentConfig = { query: "", editorHeight: "300px" };
        }
        window.yasqe.persistentConfig.autoformatOnQuery = true;
        window.yasqe.persistentConfig.formatterType = "sparql-formatter";
        window.yasqe.setValue("");
        window.yasqe.replaceRange("SELECT * WHERE { ?s a ?type ", { line: 0, ch: 0 });
        window.yasqe.getDoc().setCursor({ line: 0, ch: 28 });
        window.yasqe.query().catch(() => {});
        return {
          value: window.yasqe.getValue(),
          selected: window.yasqe.getDoc().somethingSelected(),
          cursor: window.yasqe.getDoc().getCursor(),
        };
      });
      expect(result.value).to.equal("SELECT * WHERE { ?s a ?type ");
      expect(result.selected).to.be.false;
      expect(result.cursor).to.deep.equal({ line: 0, ch: 28 });
    });

    it("Should not leave the whole query selected after the legacy formatter", async function () {
      const result = await page.evaluate(() => {
        window.yasqe.setValue(`select * { ?a <b> ?c ; <d> "e" . ?x <y> ?z }`);
        const doc = window.yasqe.getDoc();
        doc.setCursor(doc.posFromIndex(window.yasqe.getValue().indexOf("?x")));
        window.yasqe.autoformat();
        const cursor = doc.getCursor();
        return { selected: doc.somethingSelected(), after: doc.getLine(cursor.line).slice(cursor.ch) };
      });
      expect(result.selected).to.be.false;
      expect(result.after.trim()).to.equal("?x <y> ?z");
    });
  });
  describe("Autoadd prefixes", function () {
    //note: this test also covers the infinite loop issue described here:
    //https://github.com/TriplyDB/YASGUI.YASQE/issues/135
    it("Should autoadd foaf prefix", async function () {
      await page.evaluate(() => {
        const query = `# prefix #
PREFIX geo: <http://www.opengis.net/ont/geosparql#> select
* where { `;
        window.yasqe.setValue(query);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: window.yasqe.getDoc().lineCount(), ch: 0 });
        return window.yasqe.getDoc().getCursor();
      });
      await type("foaf:");
      await page.waitForFunction(
        () => {
          return window.yasqe.getValue().indexOf("PREFIX foaf: <http://xmlns.com/foaf/0.1/>") >= 0;
        },
        {
          polling: 10,
        },
      );
      // The prefix goes below the leading comment line, not above it
      const value = await page.evaluate(() => window.yasqe.getValue());
      expect(value.startsWith("# prefix #\nPREFIX foaf: <http://xmlns.com/foaf/0.1/>\n")).to.equal(true);
    });
    for (const before of [";", "(", "^", "["]) {
      it(`Should autoadd the foaf prefix right after ${before}`, async function () {
        await page.evaluate((before) => {
          const query = `SELECT * WHERE { ?s ?p ?o ${before}`;
          window.yasqe.setValue(query);
          window.yasqe.focus();
          window.yasqe.getDoc().setCursor({ line: 0, ch: query.length });
        }, before);
        await type("foaf:");
        await page.waitForFunction(
          () => window.yasqe.getValue().indexOf("PREFIX foaf: <http://xmlns.com/foaf/0.1/>") >= 0,
          { polling: 10, timeout: 2000 },
        );
      });
    }
    it("should show prefix completions after adding new prefix", async () => {
      await page.evaluate(() => {
        const query = `# prefix #
PREFIX geo: <http://www.opengis.net/ont/geosparql#> select
* where { ?sub `;
        window.yasqe.setValue(query);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: window.yasqe.getDoc().lineCount(), ch: 0 });
        return window.yasqe.getDoc().getCursor();
      });
      await type("testa:");
      await page.waitForFunction(
        () => {
          return window.yasqe.getValue().indexOf("PREFIX testa: <https://test.a.com/>") >= 0;
        },
        {
          polling: 10,
        },
      );
      //Note from Laurens: This is an invalid test. We should not expect a popup here (this is the property-autocompleter).
      //Reason: we didn't configure Matgui to auto-show the lov property completions
      //Leaving it here as it doesn't warrant a new issue yet.
      await waitForAutocompletionPopup();
    });
    it("path traversal should change the correct segment", async () => {
      await page.evaluate(() => {
        const query =
          "PREFIX testa: <https://test.a.com/> select * where { ?s testa:someprop/testa:/testa:someotherprop";
        window.yasqe.setValue(query);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.indexOf(":/testa:someotherprop") });
        return window.yasqe.getDoc().getCursor();
      });
      await issueAutocompletionKeyCombination();
      await waitForAutocompletionPopup();
      await page.keyboard.press("Enter");
      const newValue = await page.evaluate(() => window.yasqe.getValue());
      expect(newValue).to.equal(
        "PREFIX testa: <https://test.a.com/> select * where { ?s testa:someprop/testa:0/testa:someotherprop",
      );
    });
    it("path traversal should search with the correct path segment", async () => {
      await page.evaluate(() => {
        const query =
          "PREFIX testa: <https://test.a.com/> select * where { ?s testa:someprop/testa:someotherprop/testa;";
        window.yasqe.setValue(query);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.indexOf(";") });
        return window.yasqe.getDoc().getCursor();
      });
      await issueAutocompletionKeyCombination();
      try {
        const hasAutocomplete = await waitForAutocompletionPopup();
        expect(hasAutocomplete).to.be.undefined("", "Expected codemirror hint to not be there");
      } catch (e) {
        // We expect the timeout to trigger here
        if ((e as any).name !== "TimeoutError") {
          throw e;
        }
      }
    });
  });
  describe("Autocompleting", function () {
    async function validCompletersAtEnd(query: string) {
      return page.evaluate((query) => {
        window.yasqe.setValue(query);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor(window.yasqe.getDoc().posFromIndex(query.length));
        return Object.keys(window.yasqe.autocompleters).filter((name) =>
          window.yasqe.autocompleters[name]?.isValidCompletionPosition(),
        );
      }, query);
    }
    for (const opening of ["FILTER(", "BIND(STR(", "VALUES (", "{"]) {
      it(`Should suggest variables right after ${opening}`, async function () {
        const query = `SELECT * WHERE { ?station ?p ?o . ${opening}?st`;
        expect(await validCompletersAtEnd(query)).to.include("variables");
        expect(await page.evaluate(() => window.yasqe.getCompleteToken().string)).to.equal("?st");
        await issueAutocompletionKeyCombination();
        await waitForAutocompletionPopup();
        const hints = await page.evaluate(() =>
          Array.from(document.querySelectorAll(".CodeMirror-hints li")).map((li) => li.textContent),
        );
        expect(hints).to.include("?station");
      });
    }
    it("Should suggest classes after rdf:type, rdfs:domain and rdfs:range", async function () {
      const prefixes = `PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX ex: <http://example.org/>
`;
      for (const property of ["a", "rdf:type", "rdfs:domain", "rdfs:range"]) {
        const valid = await validCompletersAtEnd(`${prefixes}SELECT * WHERE { ?s ${property} ex:St`);
        expect(valid, property).to.include("class-local");
      }
      const afterComma = await validCompletersAtEnd(`${prefixes}SELECT * WHERE { ?s rdf:type ex:A, ex:St`);
      expect(afterComma).to.include("class-local");
      const otherProperty = await validCompletersAtEnd(`${prefixes}SELECT * WHERE { ?s rdf:value ex:St`);
      expect(otherProperty).to.not.include("class-local");
    });
    it("Should suggest properties on an empty predicate position", async function () {
      expect(await validCompletersAtEnd("SELECT * WHERE { ?s ")).to.include("property-local");
      expect(await validCompletersAtEnd("SELECT * WHERE { ?s ?p ?o ; ")).to.include("property-local");
      expect(await validCompletersAtEnd("SELECT * WHERE { ")).to.not.include("property-local");
      await validCompletersAtEnd("SELECT * WHERE { ?s ");
      await issueAutocompletionKeyCombination();
      expect(await waitForAutocompletionPopup()).to.be.greaterThan(0);
    });
    const getCompleteToken = () => {
      return page.evaluate(() => window.yasqe.getCompleteToken());
    };
    const getCompleteTokenAt = (character: number, line?: number) => {
      return page.evaluate(
        (at: { character: number; line?: number }) => {
          window.yasqe.getDoc().setCursor({ line: at.line || window.yasqe.getCursor().line, ch: at.character });
          return window.yasqe.getCompleteToken();
        },
        { character: character, line: line },
      );
    };
    it("Should only trigger get request when needed", async () => {
      // Setting up
      await page.evaluate(() => {
        const query = `PREFIX testa: <https://test.a.com/> select * where {?x a <htt`;
        (window as any).showCount = 0;
        (window as any).hideCount = 0;
        window.yasqe.setValue(query);
        window.yasqe.on("autocompletionShown", () => (window as any).showCount++);
        window.yasqe.on("autocompletionClose", () => (window as any).hideCount++);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.length });
        return window.yasqe.getDoc().getCursor();
      });
      const getHideCount = () =>
        page.evaluate(() => {
          return <number>(window as any).hideCount;
        });
      const getShowCount = () =>
        page.evaluate(() => {
          return <number>(window as any).showCount;
        });
      await issueAutocompletionKeyCombination();
      await waitForAutocompletionPopup();
      expect(await getShowCount()).to.equal(1);
      expect(await getHideCount()).to.equal(0);
      await type("ps://");
      await wait(200);
      expect(await getShowCount()).to.be.lessThan(7);
      expect(await getHideCount()).to.equal(0);
    }).timeout(5000);
    it("Should show the same results irregardless of where the cursor is", async () => {
      await page.evaluate(() => {
        const query = `select * where { ?s <https://test.a.com/55`;
        window.yasqe.setValue(query);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.length });
        return window.yasqe.getDoc().getCursor();
      });
      await issueAutocompletionKeyCombination();
      expect(await waitForAutocompletionPopup()).to.equal(11);
      await page.keyboard.press("Escape");
      await page.evaluate(() => {
        const query = `select * where { ?s <https://test.a.com/55`;
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.indexOf("/test.a") });
      });
      await issueAutocompletionKeyCombination();
      expect(await waitForAutocompletionPopup()).to.equal(11);
      await page.keyboard.press("Escape");
      await page.evaluate(() => {
        const query = `select * where { ?s <https://test.a.com/55`;
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.indexOf("/55") });
      });
      await issueAutocompletionKeyCombination();
      expect(await waitForAutocompletionPopup()).to.equal(11);

      await page.keyboard.press("Escape");
      await page.evaluate(() => {
        const query = `select * where { ?s <https://test.a.com/55`;
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.indexOf("http") });
      });
      await issueAutocompletionKeyCombination();
      expect(await waitForAutocompletionPopup()).to.equal(11);
    });
    it("Should work without trailing whitespace", async () => {
      await page.evaluate(() => {
        const query = "select * where { ?subject ?predicate ?s}";
        window.yasqe.setValue(query);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.length - 2 });
        return window.yasqe.getDoc().getCursor();
      });
      await issueAutocompletionKeyCombination();
      await waitForAutocompletionPopup();

      await page.keyboard.press("Enter");
      const newValue = await page.evaluate(() => window.yasqe.getValue());
      expect(newValue).to.equal("select * where { ?subject ?predicate ?subject}");
    });

    it("Should deal with infinished full iri", async () => {
      await page.evaluate(() => {
        const oneLineQuery = "select * where { ?subject <http://www.opengis.net/ont/geosparql# ?s";
        window.yasqe.setValue(oneLineQuery);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: oneLineQuery.length - 5 });
      });

      await issueAutocompletionKeyCombination();
      await waitForAutocompletionPopup();

      await page.keyboard.press("Enter");
      const newValue = await page.evaluate(() => window.yasqe.getValue());
      expect(newValue).to.equal("select * where { ?subject <http://www.opengis.net/ont/geosparql#defaultGeometry> ?s");
    });

    it("Should autocomplete from middle of unfinished iri", async () => {
      await page.evaluate(() => {
        const oneLineQuery = "select * where { ?subject <http://www.opengis.net/ont/geosparql#";
        window.yasqe.setValue(oneLineQuery);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: oneLineQuery.indexOf("opengis") });
      });

      await issueAutocompletionKeyCombination();
      await waitForAutocompletionPopup();

      await page.keyboard.press("Enter");
      const newValue = await page.evaluate(() => window.yasqe.getValue());
      expect(newValue).to.equal("select * where { ?subject <http://www.opengis.net/ont/geosparql#defaultGeometry>");

      await page.evaluate(() => {
        const oneLineQuery = "select * where { ?subject <http://www.opengis.net/ont/geosparql#";
        window.yasqe.setValue(oneLineQuery);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: oneLineQuery.indexOf("opengis") });
      });
      const token = await getCompleteToken();
      expect(token.string).to.equal("<http://www.opengis.net/ont/geosparql#");
    });

    describe("getCompleteToken", () => {
      it("Should expand to the end", async () => {
        await page.evaluate(() => {
          const oneLineQuery = "select * where { ?subject <http://www.opengis.net/ont/geosparql#";
          window.yasqe.setValue(oneLineQuery);
          window.yasqe.focus();
          window.yasqe.getDoc().setCursor({ line: 0, ch: oneLineQuery.indexOf("opengis") });
        });
        const token = await getCompleteToken();
        expect(token.string).to.equal("<http://www.opengis.net/ont/geosparql#");
      });

      it("Autocompleter should show literal suggestion directly after function #156", async () => {
        await page.evaluate(() => {
          const oneLineQuery = 'select * where { bind("';
          window.yasqe.setValue(oneLineQuery);
          window.yasqe.focus();
          window.yasqe.getDoc().setCursor({ line: 0, ch: oneLineQuery.indexOf('"') + 1 });
        });
        const token = await getCompleteToken();
        expect(token.state.possibleCurrent).contains(
          "IRI_REF",
          `IRI_REF not found in list: "${token.state.possibleCurrent.join('", "')}"`,
        );
      });
    });
    /**
     * This test is tricky, as it uses the LOV API in our test. I.e, if this test fails, first check whether LOV is actually up
     */
    describe("Async property autocompletion", function () {
      function focusOnAutocompletionPos() {
        return page.evaluate(() => {
          const query = `PREFIX geo: <http://www.opengis.net/ont/geosparql#> select * where {?x geo: ?y}`;
          window.yasqe.setValue(query);
          window.yasqe.focus();
          window.yasqe.getDoc().setCursor({ line: 0, ch: query.indexOf(": ?y") + 1 });
          return window.yasqe.getDoc().getCursor();
        });
      }
      it("Async autocompletions trickle down when typing", async () => {
        // Set the new query, and focus on location where we want to autocomplete
        await page.evaluate(() => {
          const query = `select * where {?x <http://www.opengis.net/ont/geosparql#> ?y}`;
          window.yasqe.setValue(query);
          window.yasqe.focus();
          window.yasqe.getDoc().setCursor({ line: 0, ch: query.indexOf("#> ?y") + 1 });
          return window.yasqe.getDoc().getCursor();
        });

        // Issue autocompletion shortcut
        await issueAutocompletionKeyCombination();
        // Wait for hint div to appear
        const allInitialResults = await waitForAutocompletionPopup();

        // Widdle the list down
        await type("asWK");
        const newResults = await waitForAutocompletionPopup(allInitialResults);
        expect(newResults).is.lessThan(allInitialResults || 0);
      });

      it("Should not append the string we just typed (#1479)", async function () {
        /**
         * Set the new query, and focus on location where we want to autocomplete
         */
        await focusOnAutocompletionPos();

        /**
         * Issue autocompletion shortcut
         */
        await issueAutocompletionKeyCombination();

        /**
         * Wait for hint div to appear
         */
        const allInitialResults = await waitForAutocompletionPopup();

        /**
         * Type a string to reduce autocompletion list
         */
        await type("asW");

        /**
         * Wait for the hint div to be updated to only match suggestions starting with `rcc`
         */
        const numResults = await waitForAutocompletionPopup(allInitialResults);
        expect(numResults).to.be.lessThan(10);
        /**
         * Select the first suggestion
         */
        await page.keyboard.press("Enter");

        /**
         * Check whether that suggestion is now correctly included in yasqe
         */
        await wait(20);
        const newValue = await page.evaluate(() => window.yasqe.getValue());
        expect(newValue.trim()).to.equal(
          `PREFIX geo: <http://www.opengis.net/ont/geosparql#> select * where {?x geo:asWKT ?y}`,
        );
      });
      it("Should only include matching strings", async function () {
        /**
         * Set the new query, and focus on location where we want to autocomplete
         */
        await focusOnAutocompletionPos();

        /**
         * Issue autocompletion shortcut
         */
        await issueAutocompletionKeyCombination();

        /**
         * Wait for hint div to appear
         */
        const allResults = await waitForAutocompletionPopup();

        /**
         * Type a string to reduce autocompletion list
         */
        await type("defau");
        /**
         * Wait for the hint div to be updated to only match suggestions starting with `rcc`
         */
        const numResults = await waitForAutocompletionPopup(allResults);
        await wait(20);
        expect(numResults).to.equal(1);
        /**
         * Select the first suggestion
         */
        await page.keyboard.press("Enter");

        /**
         * Check whether that suggestion is now correctly included in yasqe
         */
        const newValue = await page.evaluate(() => window.yasqe.getValue());
        expect(newValue).to.equal(
          "PREFIX geo: <http://www.opengis.net/ont/geosparql#> select * where {?x geo:defaultGeometry ?y}",
        );
      });
    });
    describe("Async class autocompletion", function () {
      function focusOnAutocompletionPos() {
        return page.evaluate(() => {
          const query = `PREFIX testb: <https://test.b.com/> select * where {?x a <htt`;
          window.yasqe.setValue(query);
          window.yasqe.focus();
          window.yasqe.getDoc().setCursor({ line: 0, ch: query.length - 2 });
          return window.yasqe.getDoc().getCursor();
        });
      }
      it("Should use correct token for autocompleting classes (#1852)", async function () {
        /**
         * Set the new query, and focus on location where we want to autocomplete
         */
        await focusOnAutocompletionPos();

        /**
         * Issue autocompletion shortcut
         */
        await issueAutocompletionKeyCombination();

        /**
         * Wait for hint div to appear
         */
        const allResults = await waitForAutocompletionPopup();
        expect(allResults).to.equal(1000);
      });
      it("Should not open on its own", async () => {
        await focusOnAutocompletionPos();

        try {
          const hasAutocomplete = await page.waitForSelector(`.CodeMirror-hints`, { timeout: 200 });
          expect(hasAutocomplete).to.be.undefined("", "Expected codemirror hint to not be there");
        } catch (e) {
          // We expect the timeout to trigger here
          if ((e as any).name !== "TimeoutError") {
            throw e;
          }
        }
      });
      it("Should auto open when autocompleter is Async and ontype is enabled", async () => {
        await page.evaluate(() => {
          (window.yasqe.autocompleters["class-local"] as any).config.autoShow = true;
        });
        await focusOnAutocompletionPos();
        await page.waitForSelector(`.CodeMirror-hints`);
      });
    });
    describe("Async prefix autocompletion", function () {
      function focusOnAutocompletionPos() {
        return page.evaluate(() => {
          window.yasqe.setValue("");
          window.yasqe.focus();
          window.yasqe.getDoc().setCursor({ line: 0, ch: 0 });
          return window.yasqe.getDoc().getCursor();
        });
      }

      it("Should autocomplete", async function () {
        // await inspectLive(this);
        /**
         * Set the new query, and focus on location where we want to autocomplete
         */
        await focusOnAutocompletionPos();
        /**
         * Issue autocompletion shortcut
         */
        await type("prefix t");
        /**
         * Wait for hint div to appear
         */
        const results = await waitForAutocompletionPopup();
        expect(results).to.equal(3);

        /**
         * Type a string to reduce autocompletion list
         */
        await type("esta");

        const filteredResults = await waitForAutocompletionPopup(3);
        expect(filteredResults).to.equal(1);
        /**
         * Select the first suggestion
         */
        await page.keyboard.press("Enter");

        /**
         * Check whether that suggestion is now correctly included in yasqe
         */
        const newValue = await page.evaluate(() => window.yasqe.getValue());
        expect(newValue).to.equal("prefix testa: <https://test.a.com/>");
      });
    });

    describe("Single line autocompletion", function () {
      async function executeFirstLineAutocompletion(query: string) {
        await page.evaluate((query) => {
          window.yasqe.setValue(query);
          window.yasqe.focus();
          window.yasqe.getDoc().setCursor(1, 0);
          return window.yasqe.getDoc().getCursor();
        }, query);
        await page.keyboard.press("End");

        await issueAutocompletionKeyCombination();
        await waitForAutocompletionPopup();
        await page.keyboard.press("Enter");
        return page.evaluate(() => window.yasqe.getValue());
      }

      it("Should autocomplete with multiple statements on one line", async function () {
        const query = `SELECT * WHERE {
          ?a <somwething.something.without.bbc.url> ?b. ?a <http
        }`;
        const autocompletedQuery = await executeFirstLineAutocompletion(query);
        expect(autocompletedQuery).to.contain("<http://www.opengis.net/ont/geosparql#defaultGeometry>");
      });

      it("Should autocomplete with single-line Predicate-Object lists", async function () {
        const query = `SELECT * WHERE {
          ?a <somwething.something.without.bbc.url> ?b ; <http
        }`;
        const autocompletedQuery = await executeFirstLineAutocompletion(query);
        expect(autocompletedQuery).to.contain("<http://www.opengis.net/ont/geosparql#defaultGeometry>");
      });

      it("Should autocomplete with single-line Object lists", async function () {
        const query = `SELECT * WHERE {
          ?a a ?b, <http
        }`;
        const autocompletedQuery = await executeFirstLineAutocompletion(query);
        expect(autocompletedQuery).to.contain("<https://test.b.com/0>");
      });
    });
  });

  describe("Endpoint term autocompletion", function () {
    beforeEach(async function () {
      await page.evaluate(() => {
        // Use the real class and property autocompleters, with a fake endpoint and fake LOV terms
        window.yasqe.disableCompleter("class-local");
        window.yasqe.disableCompleter("property-local");
        window.yasqe.config.endpointTerms = (_yasqe, type) =>
          type === "class"
            ? [
                {
                  iri: "http://data.europa.eu/949/OperationalPoint",
                  count: 52000,
                  prefix: "era",
                  namespace: "http://data.europa.eu/949/",
                },
                {
                  iri: "http://data.europa.eu/949/SectionOfLine",
                  count: 31000,
                  prefix: "era",
                  namespace: "http://data.europa.eu/949/",
                },
                { iri: "http://example.org/onto#Operator", count: 12 },
              ]
            : [
                {
                  iri: "http://data.europa.eu/949/length",
                  count: 90000,
                  prefix: "era",
                  namespace: "http://data.europa.eu/949/",
                },
              ];
        // Bundled LOV terms (no requests to LOV are made)
        window.yasqe.config.lovTerms = {
          namespaces: [
            ["http://data.europa.eu/949/", "era", "OperationalPoint", ""],
            ["http://example.org/lov#", "lov", "OperationMode Thing", "operates"],
          ],
        };
        (window as any).lovRequests = 0;
        const originalFetch = window.fetch;
        window.fetch = ((input: any, init?: any) => {
          if (String(input).indexOf("lov.linkeddata.es") >= 0) (window as any).lovRequests++;
          return originalFetch(input, init);
        }) as typeof fetch;
        return Promise.all([window.yasqe.enableCompleter("class"), window.yasqe.enableCompleter("property")]);
      });
    });
    function focusAtEnd(query: string) {
      return page.evaluate((query) => {
        window.yasqe.setValue(query);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.length });
      }, query);
    }
    function getOptions() {
      return page.evaluate(() =>
        Array.from(document.querySelectorAll(".CodeMirror-hints li")).map((li) => li.textContent || ""),
      );
    }
    function getSections() {
      return page.evaluate(() =>
        Array.from(document.querySelectorAll(".CodeMirror-hints completion-section")).map((s) => s.textContent || ""),
      );
    }

    it("Should suggest the most used classes of the endpoint without input", async function () {
      await focusAtEnd("select * where { ?x a ");
      await issueAutocompletionKeyCombination();
      expect(await waitForAutocompletionPopup()).to.equal(3);
      const options = await getOptions();
      // The count is formatted in the browser's locale, which can differ from Node's
      const count = await page.evaluate(() => (52000).toLocaleString());
      expect(options[0]).to.contain("era:OperationalPoint").and.to.contain(count);
      expect(options[2]).to.contain("<http://example.org/onto#Operator>");
      expect(await page.evaluate(() => (window as any).lovRequests)).to.equal(0);
    });

    it("Should insert a prefixed name and declare the missing prefix", async function () {
      await focusAtEnd("select * where { ?x a ");
      await issueAutocompletionKeyCombination();
      await waitForAutocompletionPopup();
      await page.keyboard.press("Enter");
      const value = await page.evaluate(() => window.yasqe.getValue());
      expect(value).to.equal("PREFIX era: <http://data.europa.eu/949/>\nselect * where { ?x a era:OperationalPoint");
    });

    it("Should match the local name and list LOV suggestions after the endpoint ones", async function () {
      await focusAtEnd("select * where { ?x a Operat");
      await issueAutocompletionKeyCombination();
      expect(await waitForAutocompletionPopup()).to.equal(3);
      const options = await getOptions();
      expect(options[0]).to.contain("era:OperationalPoint");
      expect(options[1]).to.contain("<http://example.org/onto#Operator>");
      // The LOV duplicate of era:OperationalPoint is dropped
      expect(options[2]).to.contain("lov:OperationMode");
      expect(await getSections()).to.deep.equal(["Used in this endpoint", "Linked Open Vocabularies"]);
      expect(await page.evaluate(() => (window as any).lovRequests)).to.equal(0);
    });

    it("Should insert a LOV term with its prefix", async function () {
      await focusAtEnd("select * where { ?x lov:op");
      await issueAutocompletionKeyCombination();
      expect(await waitForAutocompletionPopup()).to.equal(1);
      await page.keyboard.press("Enter");
      const value = await page.evaluate(() => window.yasqe.getValue());
      expect(value).to.equal("PREFIX lov: <http://example.org/lov#>\nselect * where { ?x lov:operates");
    });

    it("Should keep using a prefix declared in the query", async function () {
      await focusAtEnd("PREFIX e: <http://data.europa.eu/949/> select * where { ?x e:len");
      await issueAutocompletionKeyCombination();
      await waitForAutocompletionPopup();
      expect((await getOptions())[0]).to.contain("e:length");
      await page.keyboard.press("Enter");
      const value = await page.evaluate(() => window.yasqe.getValue());
      expect(value).to.equal("PREFIX e: <http://data.europa.eu/949/> select * where { ?x e:length");
    });
  });

  describe("SPARQL Anything autocompletion", function () {
    // Uses the bundled terms, in which the SPARQL Anything vocabularies are always included
    beforeEach(async function () {
      await page.evaluate(() => {
        window.yasqe.disableCompleter("class-local");
        window.yasqe.disableCompleter("property-local");
        window.yasqe.config.endpointTerms = undefined;
        window.yasqe.config.lovTerms = undefined;
        return Promise.all([
          window.yasqe.enableCompleter("class"),
          window.yasqe.enableCompleter("property"),
          window.yasqe.enableCompleter("function"),
        ]);
      });
    });
    async function complete(query: string) {
      await page.evaluate((query) => {
        window.yasqe.setValue(query);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.length });
      }, query);
      await issueAutocompletionKeyCombination();
      await waitForAutocompletionPopup();
      return page.evaluate(() =>
        Array.from(document.querySelectorAll(".CodeMirror-hints li")).map((li) => li.textContent || ""),
      );
    }

    it("Should suggest the fx functions in an expression and declare the prefix", async function () {
      const options = await complete("select * where { BIND(fx:ent");
      expect(options[0]).to.contain("fx:entity");
      await page.keyboard.press("Enter");
      expect(await page.evaluate(() => window.yasqe.getValue())).to.equal(
        "PREFIX fx: <http://sparql.xyz/facade-x/ns/>\nselect * where { BIND(fx:entity",
      );
    });

    it("Should suggest the fx functions by local name", async function () {
      const options = await complete("select * where { FILTER(substr");
      expect(options.some((option) => option.indexOf("fx:String.substring") >= 0)).to.equal(true);
    });

    it("Should suggest the fx:anySlot magic property", async function () {
      const options = await complete("select * where { ?x fx:any");
      expect(options[0]).to.contain("fx:anySlot");
    });

    it("Should suggest the fxe options", async function () {
      const options = await complete(
        "select * where { SERVICE <x-sparql-anything:> { fxe:properties fxe:location 'a.csv' ; fxe:csv.hea",
      );
      expect(options[0]).to.contain("fxe:csv.headers");
      expect(options.some((option) => option.indexOf("fxe:csv.headers-row") >= 0)).to.equal(true);
    });

    it("Should not suggest functions as properties", async function () {
      await page.evaluate(() => {
        const query = "select * where { ?x fx:entit";
        window.yasqe.setValue(query);
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 0, ch: query.length });
      });
      await issueAutocompletionKeyCombination();
      await wait(300);
      const options = await page.evaluate(() =>
        Array.from(document.querySelectorAll(".CodeMirror-hints li")).map((li) => li.textContent || ""),
      );
      expect(options.some((option) => option.indexOf("fx:entity") >= 0)).to.equal(false);
    });
  });

  describe("CONSTRUCT Variable Validation", function () {
    it("Should show warning for undefined variables in CONSTRUCT", async function () {
      await page.evaluate(() => {
        const constructQuery = `PREFIX ex: <http://example.org/>
CONSTRUCT {
  ?s ex:hasName ?name .
  ?s ex:hasAge ?age .
}
WHERE {
  ?s ex:name ?name .
}`;
        window.yasqe.setValue(constructQuery);
      });

      const result = await page.evaluate(() => {
        const lastLine = window.yasqe.getDoc().lastLine();
        const token = window.yasqe.getTokenAt(
          { line: lastLine, ch: window.yasqe.getDoc().getLine(lastLine).length },
          true,
        );
        const warnings = document.querySelectorAll(".constructVariableWarning");
        return {
          queryType: token.state.queryType,
          constructVars: Object.keys(token.state.constructVariables || {}),
          whereVars: Object.keys(token.state.whereVariables || {}),
          warningCount: warnings.length,
        };
      });

      expect(result.queryType).to.equal("CONSTRUCT");
      expect(result.constructVars).to.include("?age");
      expect(result.whereVars).to.not.include("?age");
      expect(result.warningCount).to.be.greaterThan(0);
    });

    it("Should not show warnings for valid CONSTRUCT queries", async function () {
      await page.evaluate(() => {
        const validConstructQuery = `PREFIX ex: <http://example.org/>
CONSTRUCT {
  ?s ex:hasName ?name .
}
WHERE {
  ?s ex:name ?name .
}`;
        window.yasqe.setValue(validConstructQuery);
      });

      const warningCount = await page.evaluate(() => {
        return document.querySelectorAll(".constructVariableWarning").length;
      });

      expect(warningCount).to.equal(0);
    });

    it("Should allow disabling CONSTRUCT variable checking", async function () {
      await page.evaluate(() => {
        const constructQuery = `PREFIX ex: <http://example.org/>
CONSTRUCT {
  ?s ex:hasAge ?age .
}
WHERE {
  ?s ex:name ?name .
}`;
        window.yasqe.setValue(constructQuery);
        window.yasqe.setCheckConstructVariables(false);
      });

      const result = await page.evaluate(() => {
        return {
          warningCount: document.querySelectorAll(".constructVariableWarning").length,
          checkEnabled: window.yasqe.config.checkConstructVariables,
        };
      });

      expect(result.checkEnabled).to.be.false;
      expect(result.warningCount).to.equal(0);
    });

    async function unboundTemplateVariables(query: string) {
      return page.evaluate((q) => {
        window.yasqe.setCheckConstructVariables(true);
        window.yasqe.setValue(q);
        const lastLine = window.yasqe.getDoc().lastLine();
        const state = window.yasqe.getTokenAt(
          { line: lastLine, ch: window.yasqe.getDoc().getLine(lastLine).length },
          true,
        ).state;
        const bound = Object.keys(state.whereVariables);
        return {
          unbound: Object.keys(state.constructVariables).filter((v) => bound.indexOf(v) < 0),
          warningCount: document.querySelectorAll(".constructVariableWarning").length,
        };
      }, query);
    }

    it("Should warn about a template on the same line as the WHERE clause", async function () {
      const result = await unboundTemplateVariables(
        "PREFIX ex: <http://example.org/>\nCONSTRUCT { ?s ex:p ?age } WHERE { ?s ex:name ?name }",
      );
      expect(result.unbound).to.deep.equal(["?age"]);
      expect(result.warningCount).to.equal(1);
    });

    it("Should not count FILTER, MINUS, BIND expressions and unselected subquery variables as bound", async function () {
      const result = await unboundTemplateVariables(`PREFIX ex: <http://example.org/>
CONSTRUCT { ?s ex:a ?f ; ex:b ?m ; ex:c ?e ; ex:d ?inner ; ex:e ?sel ; ex:f ?as ; ex:g ?b ; ex:h ?v }
WHERE {
  ?s ex:name ?name .
  FILTER(?f > 1 && NOT EXISTS { ?s ex:x ?e })
  MINUS { ?s ex:y ?m }
  { SELECT ?s ?sel (COUNT(?x) AS ?as) WHERE { ?s ex:z ?inner, ?sel, ?x } GROUP BY ?s ?sel }
  BIND(?name AS ?b)
  VALUES ?v { 1 }
}`);
      expect(result.unbound).to.have.members(["?f", "?m", "?e", "?inner"]);
      expect(result.warningCount).to.equal(1);
    });

    it("Should count the variables of a SELECT * subquery as bound", async function () {
      const result = await unboundTemplateVariables(
        "PREFIX ex: <http://example.org/>\nCONSTRUCT { ?s ex:p ?o } WHERE { { SELECT * WHERE { ?s ex:q ?o } } }",
      );
      expect(result.unbound).to.deep.equal([]);
      expect(result.warningCount).to.equal(0);
    });

    it("Should check the template of an INSERT", async function () {
      const result = await unboundTemplateVariables(`PREFIX ex: <http://example.org/>
DELETE { ?s ex:old ?gone }
INSERT { ?s ex:new ?o ; ex:other ?missing }
WHERE { ?s ex:old ?o }`);
      expect(result.unbound).to.deep.equal(["?missing"]);
      expect(result.warningCount).to.equal(1);
    });
  });

  describe("Command line copies", function () {
    it("Should copy a wget command that wget accepts (--body-data with --method)", async function () {
      const wget = await page.evaluate(() => {
        window.yasqe.setValue("SELECT * WHERE { ?s ?p ?o }");
        return window.yasqe.getAsWgetString({ method: "POST" } as any);
      });
      expect(wget).to.match(/--body-data \\\n\s*'query=SELECT/);
      expect(wget).to.match(/--method \\\n\s*POST/);
      expect(wget).to.not.include("--post-data");
    });
  });

  describe("Incomplete queries", function () {
    async function check(query: string) {
      return page.evaluate((q) => {
        window.yasqe.setValue(q);
        const icon = document.querySelector(".incompleteQueryWarning");
        return {
          valid: window.yasqe.queryValid,
          message: window.yasqe.syntaxError?.message,
          line: window.yasqe.syntaxError?.line,
          icon: !!icon,
        };
      }, query);
    }
    it("Should flag a missing closing brace", async function () {
      const result = await check("SELECT * WHERE { ?s a ?type \n\n");
      expect(result.valid).to.equal(false);
      expect(result.icon).to.equal(true);
      expect(result.line).to.equal(1);
      expect(result.message).to.equal("The query is not complete: a closing } is missing");
    });
    it("Should flag an empty query", async function () {
      const result = await check("# nothing yet\n");
      expect(result.valid).to.equal(false);
      expect(result.message).to.equal("The query is empty");
    });
    it("Should not flag a complete query", async function () {
      const result = await check("SELECT * WHERE { ?s a ?type }");
      expect(result.valid).to.equal(true);
      expect(result.icon).to.equal(false);
    });
  });

  describe("Code Snippets", function () {
    it("Should show snippets bar with default snippets", async function () {
      const result = await page.evaluate(() => {
        return {
          barExists: !!document.querySelector(".yasqe_snippetsBar"),
          dropdownCount: document.querySelectorAll(".yasqe_snippetDropdown").length,
          snippets: window.yasqe.config.snippets.map((s: any) => s.label),
        };
      });

      expect(result.barExists).to.be.true;
      // With grouped snippets, we should have 2 dropdown buttons (Query Types and Patterns)
      expect(result.dropdownCount).to.be.at.least(2);
      expect(result.snippets).to.include("SELECT");
      expect(result.snippets).to.include("CONSTRUCT");
      expect(result.snippets).to.include("ASK");
      expect(result.snippets).to.include("FILTER");
      expect(result.snippets).to.include("OPTIONAL");
    });

    it("Should insert snippet at cursor position", async function () {
      await page.evaluate(() => {
        window.yasqe.setValue("SELECT * WHERE {\n  \n}");
        window.yasqe.focus();
        window.yasqe.getDoc().setCursor({ line: 1, ch: 2 });
      });

      // Click the "Patterns" dropdown button to open it
      await page.click('button[aria-label="Patterns snippets"]');

      // Wait for dropdown to open
      await page.waitForSelector('.yasqe_snippetDropdownContent[style*="display: block"]');

      // Click the FILTER snippet item
      await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll(".yasqe_snippetDropdownItem"));
        const filterItem = items.find((item) => item.textContent === "FILTER") as HTMLElement;
        if (filterItem) filterItem.click();
      });

      const value = await page.evaluate(() => window.yasqe.getValue());
      expect(value).to.include("FILTER (?var > 100)");
    });

    it("Should not show snippets bar when disabled", async function () {
      await page.evaluate(() => {
        window.yasqe.setSnippetsBarVisible(false);
      });

      const barExists = await page.evaluate(() => {
        return !!document.querySelector(".yasqe_snippetsBar");
      });

      expect(barExists).to.be.false;
    });

    it("Should show snippets bar when re-enabled", async function () {
      await page.evaluate(() => {
        window.yasqe.setSnippetsBarVisible(true);
      });

      const barExists = await page.evaluate(() => {
        return !!document.querySelector(".yasqe_snippetsBar");
      });

      expect(barExists).to.be.true;
    });

    it("Should hide snippets bar when no snippets configured", async function () {
      const result = await page.evaluate(() => {
        const container = document.createElement("div");
        container.id = "test-yasqe-no-snippets";
        document.body.appendChild(container);

        const testYasqe = new window.Yasqe(container, {
          snippets: [],
        });

        return {
          barExists: !!testYasqe.rootEl.querySelector(".yasqe_snippetsBar"),
        };
      });

      expect(result.barExists).to.be.false;
    });
  });
});

describe("Yasr", function () {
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
    page = await getPage(browser, "yasr.html");
    await page.evaluate(() => localStorage.clear());
  });

  afterEach(async () => {
    await closePage(this, page);
  });

  after(async function () {
    return destroy(browser, server);
  });

  it("does not restore previous response when response persistence is disabled", async function () {
    const result = await page.evaluate(() => {
      localStorage.clear();
      const YasrCtor = (window as any).Yasr;
      const storageKey = "yasr_cache_disable_response";

      const firstParent = document.createElement("div");
      firstParent.id = "yasr-cache-first";
      document.body.appendChild(firstParent);
      const first = new YasrCtor(firstParent, {
        persistenceId: "yasr_cache_disable",
        persistencyExpire: 3600,
        maxPersistentResponseSize: 100000,
      });
      first.setResponse({
        head: { vars: ["s"] },
        results: {
          bindings: [
            {
              s: {
                type: "uri",
                value: "urn:first",
              },
            },
          ],
        },
      });

      const storedBeforeDisable = !!localStorage.getItem(storageKey);

      const secondParent = document.createElement("div");
      secondParent.id = "yasr-cache-second";
      document.body.appendChild(secondParent);
      const second = new YasrCtor(secondParent, {
        persistenceId: "yasr_cache_disable",
        persistencyExpire: 0,
        maxPersistentResponseSize: 0,
      });

      return {
        storedBeforeDisable,
        restoredResults: !!second.results,
        stillStoredAfterDisable: !!localStorage.getItem(storageKey),
      };
    });

    expect(result.storedBeforeDisable).to.equal(true);
    expect(result.restoredResults).to.equal(false);
    expect(result.stillStoredAfterDisable).to.equal(false);
  });

  it("selects the plugin named by a #defaultView comment in the query", async function () {
    const result = await page.evaluate(() => {
      const YasrCtor = (window as any).Yasr;
      const parent = document.createElement("div");
      document.body.appendChild(parent);
      const yasr = new YasrCtor(parent, { persistenceId: null });
      const picked = yasr.selectPluginFromQuery("#defaultView:Response\nSELECT * WHERE { ?s ?p ?o }");
      const unknown = yasr.selectPluginFromQuery("#defaultView:Timeline\nSELECT * WHERE { ?s ?p ?o }");
      const none = yasr.selectPluginFromQuery("SELECT * WHERE { ?s ?p ?o }");
      yasr.setResponse({ head: { vars: ["s"] }, results: { bindings: [{ s: { type: "uri", value: "urn:a" } }] } });
      return { picked, unknown, none, selected: yasr.getSelectedPluginName() };
    });

    expect(result.picked).to.equal("response");
    expect(result.unknown).to.equal(undefined);
    expect(result.none).to.equal(undefined);
    expect(result.selected).to.equal("response");
  });
});
