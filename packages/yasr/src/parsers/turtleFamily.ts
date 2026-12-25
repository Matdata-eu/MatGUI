import Parser from "./";
import * as N3 from "n3";
import { termToString } from "./tripleTerm";

function n3TermToSparqlBinding(term: N3.Term): Parser.BindingValue {
  if (term.termType === "NamedNode") {
    return {
      value: term.value,
      type: "uri",
    };
  }
  if (term.termType === "Literal") {
    const bindingVal: Parser.BindingValue = {
      value: term.value,
      type: "literal",
    };
    const lang = term.language;
    if (lang) bindingVal["xml:lang"] = lang;
    const direction = (term as { direction?: string }).direction;
    if (lang && direction) bindingVal["its:dir"] = direction;
    // As in SPARQL JSON results: a language-tagged literal has no datatype (rdf:langString, rdf:dirLangString)
    const type = term.datatypeString;
    if (type && !lang) bindingVal.datatype = type;

    return bindingVal;
  }

  if (term.termType === "BlankNode") {
    return {
      value: term.value,
      type: "bnode",
    };
  }
  if ((term.termType as string) === "Quad") {
    // A quoted triple (RDF-star, RDF 1.2 triple term): shown as its text, see flattenTripleTerms
    const quad = term as unknown as N3.Quad;
    const triple = rawTriple(quad);
    return { type: "literal", value: termToString({ type: "triple", value: triple }), triple };
  }
  return {
    value: term.value,
    type: "uri",
  };
}

/** The parts of a quoted triple as result terms, for termToString */
function rawTriple(quad: N3.Quad): any {
  const raw = (t: any): any =>
    (t.termType as string) === "Quad" ? { type: "triple", value: rawTriple(t) } : n3TermToSparqlBinding(t as N3.Term);
  return { subject: raw(quad.subject), predicate: raw(quad.predicate), object: raw(quad.object) };
}
export default function (queryResponse: any): Parser.SparqlResults {
  return quadsToSparqlResults(getTurtleAsStatements(queryResponse));
}

/** Triples as SPARQL results with the variables subject, predicate and object */
export function quadsToSparqlResults(statements: N3.Quad[]): Parser.SparqlResults {
  const vars = ["subject", "predicate", "object"];
  const bindings = statements.map((statement) => {
    const binding: Parser.Binding = {
      subject: n3TermToSparqlBinding(statement.subject),
      predicate: n3TermToSparqlBinding(statement.predicate),
      object: n3TermToSparqlBinding(statement.object),
    };
    return binding;
  });
  return {
    head: {
      vars: vars,
    },
    results: {
      bindings: bindings,
    },
  };
}
/**
 * Parse a Turtle-family response. When `prefixes` is given, the prefixes the response declares are added to it.
 */
export function getTurtleAsStatements(queryResponse: any, prefixes?: { [label: string]: string }): N3.Quad[] {
  const parser = new N3.Parser();
  // When no the response has no body use an empty string
  const parsed = parser.parse(queryResponse || "", null, (label, namespace) => {
    if (prefixes && !(label in prefixes)) prefixes[label] = namespace.value;
  });
  return parsed;
}
