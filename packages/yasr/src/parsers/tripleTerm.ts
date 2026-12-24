import type Parser from "./";

/** A term as SPARQL 1.2 results write it: in JSON a triple term is `{ type: "triple", value: { subject, predicate, object } }` */
export interface ResultTerm {
  type: string;
  value: any;
  datatype?: string;
  "xml:lang"?: string;
  "its:dir"?: string;
}

function escapeLiteral(value: string): string {
  return value.replace(/["\\\n\r\t]/g, (c) =>
    c === "\n" ? "\\n" : c === "\r" ? "\\r" : c === "\t" ? "\\t" : `\\${c}`,
  );
}

/** Writes a result term in N-Triples style; a triple term as `<<( s p o )>>` */
export function termToString(term: ResultTerm | undefined): string {
  if (!term) return "";
  if (term.type === "uri") return `<${term.value}>`;
  if (term.type === "bnode") return `_:${term.value}`;
  if (term.type === "triple") {
    const t = term.value || {};
    return `<<( ${termToString(t.subject)} ${termToString(t.predicate)} ${termToString(t.object)} )>>`;
  }
  const lexical = `"${escapeLiteral(String(term.value))}"`;
  if (term["xml:lang"]) return `${lexical}@${term["xml:lang"]}${term["its:dir"] ? `--${term["its:dir"]}` : ""}`;
  if (term.datatype && term.datatype !== "http://www.w3.org/2001/XMLSchema#string") {
    return `${lexical}^^<${term.datatype}>`;
  }
  return lexical;
}

/**
 * The result views expect every value to be a string. A triple term is shown as its text (`<<( s p o )>>`),
 * as a literal, with the parts kept under `triple`.
 */
export function flattenTripleTerms(binding: Parser.Binding): Parser.Binding {
  for (const name in binding) {
    const term = binding[name] as unknown as ResultTerm;
    if (!term || (term.type !== "triple" && typeof term.value === "string")) continue;
    if (term.type === "triple" || (term.value && typeof term.value === "object")) {
      binding[name] = {
        type: "literal",
        value: termToString({ ...term, type: "triple" }),
        triple: term.value,
      };
    }
  }
  return binding;
}
