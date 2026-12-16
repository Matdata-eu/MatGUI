import { default as Yasqe, Token } from "./";
export type Prefixes = { [prefixLabel: string]: string };
export function addPrefixes(yasqe: Yasqe, prefixes: string | Prefixes) {
  // Keep the prefixes folded when they were
  const collapsed = yasqe.prefixesCollapsed();
  var existingPrefixes = yasqe.getPrefixesFromQuery();
  //for backwards compatability, we stil support prefixes value as string (e.g. 'rdf: <http://fbfgfgf>'
  if (typeof prefixes == "string") {
    addPrefixAsString(yasqe, prefixes);
  } else {
    for (var pref in prefixes) {
      if (!(pref in existingPrefixes)) addPrefixAsString(yasqe, pref + ": <" + prefixes[pref] + ">");
    }
  }
  yasqe.collapsePrefixes(collapsed);
}

export function addPrefixAsString(yasqe: Yasqe, prefixString: string) {
  const collapsed = yasqe.prefixesCollapsed();
  yasqe.getDoc().replaceRange("PREFIX " + prefixString + "\n", {
    line: getFirstLineAfterLeadingComments(yasqe),
    ch: 0,
  });

  yasqe.collapsePrefixes(collapsed);
}
/**
 * The first line below the comment lines the query starts with, so that added prefixes
 * don't push a leading comment such as `#defaultView:Map` down.
 */
export function getFirstLineAfterLeadingComments(yasqe: Yasqe): number {
  const doc = yasqe.getDoc();
  let line = 0;
  while (line <= doc.lastLine() && doc.getLine(line).trim().startsWith("#")) line++;
  // A query that is nothing but comments gets its prefixes at the top
  return line > doc.lastLine() ? 0 : line;
}
export function removePrefixes(yasqe: Yasqe, prefixes: Prefixes) {
  const collapsed = yasqe.prefixesCollapsed();
  var escapeRegex = function (string: string) {
    //taken from http://stackoverflow.com/questions/3561493/is-there-a-regexp-escape-function-in-javascript/3561711#3561711
    return string.replace(/[-\/\\^$*+?.()|[\]{}]/g, "\\$&");
  };
  for (var pref in prefixes) {
    yasqe.setValue(
      yasqe
        .getValue()
        .replace(
          new RegExp("PREFIX\\s*" + pref + ":\\s*" + escapeRegex("<" + prefixes[pref] + ">") + "\\s*", "ig"),
          "",
        ),
    );
  }
  yasqe.collapsePrefixes(collapsed);
}

/**
 * Get defined prefixes from query as array, in format {"prefix:" "uri"}
 *
 * @param cm
 * @returns {Array}
 */
export function getPrefixesFromQuery(yasqe: Yasqe): Token["state"]["prefixes"] {
  //Use precise here. We want to be sure we use the most up to date state. If we're
  //not, we might get outdated prefixes from the current query (creating loops such
  //as https://github.com/TriplyDB/YASGUI/issues/84)
  return yasqe.getTokenAt(
    { line: yasqe.getDoc().lastLine(), ch: yasqe.getDoc().getLine(yasqe.getDoc().lastLine()).length },
    true,
  ).state.prefixes;
}

export function getIndentFromLine(yasqe: Yasqe, line: number, charNumber: number = 1): string {
  var token = yasqe.getTokenAt({
    line: line,
    ch: charNumber,
  });
  if (token == null || token == undefined || token.type != "ws") {
    return "";
  } else {
    return token.string + getIndentFromLine(yasqe, line, token.end + 1);
  }
}
