import Parser from "./";
import { flattenTripleTerms } from "./tripleTerm";
import { isAskHeader } from "./csv";

const XSD = "http://www.w3.org/2001/XMLSchema#";

type Term = { type: string; value: any; datatype?: string; "xml:lang"?: string };

const ESCAPES: { [c: string]: string } = {
  t: "\t",
  n: "\n",
  r: "\r",
  b: "\b",
  f: "\f",
  '"': '"',
  "'": "'",
  "\\": "\\",
};

function unescapeString(value: string): string {
  return value.replace(/\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|.)/g, (match, code: string) => {
    if (code[0] === "u" || code[0] === "U") return String.fromCodePoint(parseInt(code.substring(1), 16));
    return code in ESCAPES ? ESCAPES[code] : match;
  });
}

/** Reads one RDF term in the TSV syntax of SPARQL 1.1 (with RDF 1.2 triple terms), from position `i` */
function readTerm(text: string, i: number): [Term, number] {
  while (text[i] === " ") i++;
  if (text.startsWith("<<(", i)) {
    const [subject, a] = readTerm(text, i + 3);
    const [predicate, b] = readTerm(text, a);
    const [object, c] = readTerm(text, b);
    let end = c;
    while (text[end] === " ") end++;
    if (!text.startsWith(")>>", end)) throw new Error(`Could not read triple term in "${text}"`);
    return [{ type: "triple", value: { subject, predicate, object } }, end + 3];
  }
  if (text[i] === "<") {
    const end = text.indexOf(">", i);
    if (end < 0) throw new Error(`Could not read IRI in "${text}"`);
    return [{ type: "uri", value: unescapeString(text.substring(i + 1, end)) }, end + 1];
  }
  if (text.startsWith("_:", i)) {
    const match = /^_:[^\s)]+/.exec(text.substring(i))!;
    return [{ type: "bnode", value: match[0].substring(2) }, i + match[0].length];
  }
  if (text[i] === '"' || text[i] === "'") {
    const quote = text[i];
    let end = i + 1;
    while (end < text.length && text[end] !== quote) end += text[end] === "\\" ? 2 : 1;
    const term: Term = { type: "literal", value: unescapeString(text.substring(i + 1, end)) };
    let next = end + 1;
    if (text[next] === "@") {
      const lang = /^@[A-Za-z0-9-]+/.exec(text.substring(next))![0];
      term["xml:lang"] = lang.substring(1);
      next += lang.length;
    } else if (text.startsWith("^^<", next)) {
      const close = text.indexOf(">", next);
      term.datatype = text.substring(next + 3, close);
      next = close + 1;
    }
    return [term, next];
  }
  // Numbers and booleans are written without quotes
  const token = /^[^\s)]+/.exec(text.substring(i))?.[0] || "";
  let datatype = XSD + "string";
  if (/^(true|false)$/.test(token)) datatype = XSD + "boolean";
  else if (/^[+-]?\d+$/.test(token)) datatype = XSD + "integer";
  else if (/^[+-]?\d*\.\d+$/.test(token)) datatype = XSD + "decimal";
  else if (/^[+-]?(\d+\.?\d*|\.\d+)[eE][+-]?\d+$/.test(token)) datatype = XSD + "double";
  const term: Term = { type: "literal", value: token };
  if (datatype !== XSD + "string") term.datatype = datatype;
  return [term, i + token.length];
}

export function parseTsvTerm(text: string): Term | undefined {
  if (text.trim() === "") return undefined;
  return readTerm(text, 0)[0];
}

export default function (tsvString: string): Parser.SparqlResults {
  const lines = tsvString.split(/\r?\n/);
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  if (!lines.length) return { head: { vars: [] }, results: { bindings: [] } };

  const [headersString, ...rows] = lines;
  // An ASK answer: some endpoints send only "true" or "false", or one column with that value
  if (rows.length === 0 && /^(true|false)$/i.test(headersString.trim())) {
    return { head: {} as any, boolean: headersString.trim().toLowerCase() === "true" };
  }
  if (rows.length === 1 && !headersString.includes("\t") && isAskHeader(headersString)) {
    const value = rows[0]
      .replace(/^"|"(\^\^.*)?$/g, "")
      .trim()
      .toLowerCase();
    if (/^(true|false|1|0)$/.test(value)) return { head: {} as any, boolean: value === "true" || value === "1" };
  }

  const headers = headersString.split("\t").map((header) => header.trim().replace(/^[?$]/, ""));
  const bindings = rows.map((row) => {
    const binding: Parser.Binding = {};
    for (const [index, value] of row.split("\t").entries()) {
      const term = parseTsvTerm(value);
      if (term && headers[index] !== undefined) binding[headers[index]] = term as Parser.BindingValue;
    }
    return flattenTripleTerms(binding);
  });

  return { head: { vars: headers }, results: { bindings } };
}
