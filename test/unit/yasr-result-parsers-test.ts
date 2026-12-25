import * as chai from "chai";
import { describe, it } from "mocha";
import { DOMParser } from "@xmldom/xmldom";

import SparqlTsvParser from "../../packages/yasr/src/parsers/tsv.js";
import SparqlJsonParser from "../../packages/yasr/src/parsers/json.js";
import SparqlXmlParser from "../../packages/yasr/src/parsers/xml.js";
import Parser from "../../packages/yasr/src/parsers/index.js";
import { serializeRdf } from "../../packages/yasr/src/rdfExport/index.js";

const expect = chai.expect;
const XSD = "http://www.w3.org/2001/XMLSchema#";
const identity = (b: any) => b;

describe("SPARQL result parsers", () => {
  describe("TSV", () => {
    it("reads numbers, booleans, blank nodes and escapes", () => {
      const tsv =
        "?s\t?n\t?d\t?e\t?b\t?x\t?l\n" +
        '<http://ex.org/a>\t42\t1.5\t1.0E3\ttrue\t_:b0\t"say \\"hi\\"\\nbye"@en\r\n' +
        '\t-7\t\t\tfalse\t\t"x"^^<http://ex.org/dt>\n';
      const json = SparqlTsvParser(tsv);
      expect(json.head.vars).to.deep.equal(["s", "n", "d", "e", "b", "x", "l"]);
      const [first, second] = json.results!.bindings;
      expect(first.s).to.deep.equal({ type: "uri", value: "http://ex.org/a" });
      expect(first.n).to.deep.equal({ type: "literal", value: "42", datatype: XSD + "integer" });
      expect(first.d.datatype).to.equal(XSD + "decimal");
      expect(first.e.datatype).to.equal(XSD + "double");
      expect(first.b).to.deep.equal({ type: "literal", value: "true", datatype: XSD + "boolean" });
      expect(first.x).to.deep.equal({ type: "bnode", value: "b0" });
      expect(first.l).to.deep.equal({ type: "literal", value: 'say "hi"\nbye', "xml:lang": "en" });
      expect(second.s).to.equal(undefined);
      expect(second.n.value).to.equal("-7");
      expect(second.l).to.deep.equal({ type: "literal", value: "x", datatype: "http://ex.org/dt" });
    });

    it("reads triple terms", () => {
      const json = SparqlTsvParser('?t\n<<( <http://ex.org/a> <http://ex.org/b> "x"@en )>>\n');
      const t = json.results!.bindings[0].t;
      expect(t.type).to.equal("literal");
      expect(t.value).to.equal('<<( <http://ex.org/a> <http://ex.org/b> "x"@en )>>');
      expect(t.triple.object).to.deep.equal({ type: "literal", value: "x", "xml:lang": "en" });
    });

    it("reads ASK answers", () => {
      expect(SparqlTsvParser("true\n").boolean).to.equal(true);
      expect(SparqlTsvParser("?_askResult\nfalse\n").boolean).to.equal(false);
    });

    it("does not read a one-row SELECT as an ASK answer", () => {
      const counted = SparqlTsvParser("?tasks\n1\n");
      expect(counted.boolean).to.equal(undefined);
      expect(counted.results?.bindings).to.have.length(1);
      expect(SparqlTsvParser("?bool\n1\n").boolean).to.equal(true);
    });
  });

  describe("JSON", () => {
    it("shows RDF 1.2 triple terms as text, nested too", () => {
      const inner = {
        type: "triple",
        value: {
          subject: { type: "uri", value: "http://ex.org/a" },
          predicate: { type: "uri", value: "http://ex.org/b" },
          object: { type: "literal", value: "x", "xml:lang": "en" },
        },
      };
      const json = SparqlJsonParser(
        {
          head: { vars: ["t", "n"] },
          results: {
            bindings: [
              {
                t: inner,
                n: {
                  type: "triple",
                  value: {
                    subject: inner,
                    predicate: { type: "uri", value: "http://ex.org/p" },
                    object: { type: "bnode", value: "b" },
                  },
                },
              },
            ],
          },
        },
        identity,
      );
      const binding = json.results!.bindings[0];
      expect(binding.t.value).to.equal('<<( <http://ex.org/a> <http://ex.org/b> "x"@en )>>');
      expect(binding.n.value).to.equal(
        '<<( <<( <http://ex.org/a> <http://ex.org/b> "x"@en )>> <http://ex.org/p> _:b )>>',
      );
    });

    it("rejects a bare value", () => {
      expect(() => SparqlJsonParser("true", identity)).to.throw();
    });
  });

  describe("XML", () => {
    it("reads triple terms and language tags", () => {
      (globalThis as any).DOMParser = DOMParser;
      const xml = `<sparql xmlns="http://www.w3.org/2005/sparql-results#"><head><variable name="t"/><variable name="l"/></head><results><result><binding name="t"><triple><subject><uri>http://ex.org/a</uri></subject><predicate><uri>http://ex.org/b</uri></predicate><object><literal datatype="${XSD}integer">1</literal></object></triple></binding><binding name="l"><literal xml:lang="nl">hallo</literal></binding></result></results></sparql>`;
      const json = SparqlXmlParser(xml, identity)!;
      const binding = json.results!.bindings[0];
      expect(binding.t.value).to.equal(`<<( <http://ex.org/a> <http://ex.org/b> "1"^^<${XSD}integer> )>>`);
      expect(binding.l).to.deep.equal({ type: "literal", value: "hallo", "xml:lang": "nl" });
    });
  });

  describe("Turtle with RDF 1.2 triple terms", () => {
    const turtle = `@prefix ex: <http://ex.org/> .
ex:r ex:reifies <<( ex:a ex:b "x"@en )>> .
<< ex:a ex:b ex:c >> ex:source ex:d .
ex:s ex:label "hallo"@nl--ltr .
`;
    const parse = () => new Parser({ data: turtle, contentType: "text/turtle", status: 200 });

    it("shows a triple term as text, with its parts", () => {
      const bindings = parse().getBindings()!;
      expect(bindings).to.have.length(4);
      const tripleTerm = bindings.find((b) => b.subject.value === "http://ex.org/r")!;
      expect(tripleTerm.object.value).to.equal('<<( <http://ex.org/a> <http://ex.org/b> "x"@en )>>');
      expect(tripleTerm.object.triple.object).to.deep.equal({ type: "literal", value: "x", "xml:lang": "en" });
    });

    it("reads a reified triple with a reifier, and a base direction", () => {
      const bindings = parse().getBindings()!;
      const reifies = bindings.filter((b) => b.predicate.value.endsWith("#reifies"));
      expect(reifies.map((b) => b.object.value)).to.include(
        "<<( <http://ex.org/a> <http://ex.org/b> <http://ex.org/c> )>>",
      );
      const label = bindings.find((b) => b.predicate.value === "http://ex.org/label")!;
      expect(label.object).to.deep.equal({ type: "literal", value: "hallo", "xml:lang": "nl", "its:dir": "ltr" });
    });

    it("can be downloaded as Turtle and N-Triples again", () => {
      const quads = parse().getStatements()!;
      const nt = serializeRdf(quads, "ntriples");
      expect(nt).to.contain('<<( <http://ex.org/a> <http://ex.org/b> "x"@en )>>');
      const again = new Parser({ data: serializeRdf(quads, "turtle"), contentType: "text/turtle", status: 200 });
      expect(again.getBindings()).to.have.length(4);
    });
  });

  describe("variables of an ASK answer", () => {
    it("are an empty list", () => {
      const parser = new Parser({ data: { head: {}, boolean: false }, contentType: "application/sparql-results+json" });
      expect(parser.getBoolean()).to.equal(false);
      expect(parser.getVariables()).to.deep.equal([]);
    });
  });
});
