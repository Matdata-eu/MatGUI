import type { StringStream, StreamParser, IndentContext } from "@codemirror/language";
export interface State {
  tokenize: (stream: StringStream, state: State) => string;
  inLiteral: "SINGLE" | "DOUBLE" | undefined;
  errorStartPos: number | undefined;
  errorEndPos: number | undefined;
  queryType:
    | "SELECT"
    | "CONSTRUCT"
    | "ASK"
    | "DESCRIBE"
    | "INSERT"
    | "DELETE"
    | "LOAD"
    | "CLEAR"
    | "CREATE"
    | "DROP"
    | "COPY"
    | "MOVE"
    | "ADD"
    | undefined;
  inPrefixDecl: boolean;
  allowVars: boolean;
  allowBnodes: boolean;
  storeProperty: boolean;
  OK: boolean;
  possibleCurrent: string[];
  possibleNext: string[];
  stack: any[];
  variables: { [varName: string]: string };
  prefixes: { [prefLabel: string]: string };
  complete: boolean;
  lastProperty: string;
  lastPropertyIndex: number;
  errorMsg: string | undefined;
  lastPredicateOffset: number;
  currentPnameNs: string | undefined;
  possibleFullIri: boolean;
  inConstructTemplate: boolean;
  seenWhereClause: boolean;
  constructVariables: { [varName: string]: string };
  whereVariables: { [varName: string]: string };
  pendingToken: Token | undefined;
  bracketStack: Array<{ type: string; level: number }>;
  bracketLevel: number;
  /**
   * One entry per predicate (verb) of a triple pattern in a WHERE clause whose object list is still
   * being parsed. `complex` is set when the predicate is not a simple path (IRI, 'a' or a variable),
   * in which case SPARQL 1.2 disallows reifiers and annotations. `depth` is the parser stack depth
   * below the object list, or undefined while the predicate itself is being parsed.
   */
  verbPaths: Array<{ complex: boolean; depth: number | undefined }>;
  /** Whether an annotation block at this point would be preceded by an explicit reifier (~ id) */
  annotationHasReifier: boolean;
  /**
   * Scopes in a WHERE clause of a CONSTRUCT or INSERT query that change whether a variable there binds a
   * value usable in the template (see `whereVariables`). Like `verbPaths`, each scope ends once the parser
   * stack shrinks below `depth`.
   */
  scopeFrames: ScopeFrame[];
  /** The last terminal the parser matched */
  lastTerminal: string | undefined;
  /** The IRI of the last BASE declaration, resolved against the BASE before it */
  base: string | undefined;
}
/**
 * Resolves a relative IRI against a base IRI. Returns the IRI unchanged when it is absolute, when there is no
 * base, or when the base can't serve as one.
 */
export function resolveIri(iri: string, base: string | undefined): string {
  if (!base || /^[a-z][a-z0-9+.-]*:/i.test(iri)) return iri;
  try {
    return new URL(iri, base).href;
  } catch {
    return iri;
  }
}
/**
 * - `hide`: FILTER, MINUS, (NOT) EXISTS, HAVING and ORDER BY: variables in it bind nothing outside it
 * - `bind`: BIND and GROUP BY: only the variable after AS is bound
 * - `subselect`: a subquery: only the variables it selects are bound outside it
 */
export interface ScopeFrame {
  kind: "hide" | "bind" | "subselect";
  depth: number;
  /** subselect: still in the SELECT clause */
  inSelect: boolean;
  /** subselect: parentheses depth in the SELECT clause */
  parenDepth: number;
  /** subselect: SELECT * */
  star: boolean;
  /** subselect: variables bound in its WHERE clause */
  bound: { [varName: string]: string };
  /** subselect: selected variables, "as" for `(expr AS ?x)` and "plain" for `?x` */
  projected: { [varName: string]: "as" | "plain" };
}
export interface Token {
  quotePos: "end" | "start" | "content" | undefined;
  cat: string;
  style: string;
  string: string;
  start: number;
}
import * as grammar from "./_tokenizer-table.js";

export interface TokenizerConfig {
  indentUnit?: number;
}

/**
 * All token style names that the tokenizer can emit (the space-separated
 * parts of the `style` strings). Exported so that the CodeMirror 6 language
 * definition can build a token table and a highlight style for them.
 */
export const TOKEN_STYLES = [
  "ws",
  "comment",
  "variable-3",
  "atom",
  "meta",
  "number",
  "string",
  "string-2",
  "punc",
  "keyword",
  "error",
  "bracket",
  "bracket-level-0",
  "bracket-level-1",
  "bracket-level-2",
  "bracket-level-3",
  "bracket-paren",
  "bracket-mismatch",
] as const;
export type TokenStyle = (typeof TOKEN_STYLES)[number];

export function copyState(s: State): State {
  return {
    ...s,
    possibleCurrent: s.possibleCurrent.slice(),
    possibleNext: s.possibleNext.slice(),
    stack: s.stack.slice(),
    variables: { ...s.variables },
    prefixes: { ...s.prefixes },
    constructVariables: { ...s.constructVariables },
    whereVariables: { ...s.whereVariables },
    pendingToken: s.pendingToken ? { ...s.pendingToken } : undefined,
    bracketStack: s.bracketStack.map((b) => ({ ...b })),
    verbPaths: s.verbPaths.map((v) => ({ ...v })),
    scopeFrames: s.scopeFrames.map((f) => ({ ...f, bound: { ...f.bound }, projected: { ...f.projected } })),
  };
}

export default function (config: TokenizerConfig = {}): StreamParser<State> {
  const ll1_table = grammar.table;

  // The last alternative is [#x10000-#xEFFFF], i.e. a UTF-16 surrogate pair
  const PN_CHARS_BASE =
    "(?:[A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD]|[\\uD800-\\uDB7F][\\uDC00-\\uDFFF])";
  const PN_CHARS_U = PN_CHARS_BASE + "|_";

  const PN_CHARS = "(" + PN_CHARS_U + "|-|[0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040])";
  const VARNAME = "(" + PN_CHARS_U + "|[0-9])" + "(" + PN_CHARS_U + "|[0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040])*";
  const VAR1 = "\\?" + VARNAME;
  const VAR2 = "\\$" + VARNAME;

  const PN_PREFIX = "(" + PN_CHARS_BASE + ")(((" + PN_CHARS + ")|\\.)*(" + PN_CHARS + "))?";

  const HEX = "[0-9A-Fa-f]";
  const PERCENT = "(%" + HEX + HEX + ")";
  const PN_LOCAL_ESC = "(\\\\[_~\\.\\-!\\$&'\\(\\)\\*\\+,;=/\\?#@%])";
  const PLX = "(" + PERCENT + "|" + PN_LOCAL_ESC + ")";
  const PN_LOCAL =
    "(" + PN_CHARS_U + "|:|[0-9]|" + PLX + ")((" + PN_CHARS + "|\\.|:|" + PLX + ")*(" + PN_CHARS + "|:|" + PLX + "))?";
  const BLANK_NODE_LABEL = "_:(" + PN_CHARS_U + "|[0-9])((" + PN_CHARS + "|\\.)*" + PN_CHARS + ")?";
  const PNAME_NS = "(" + PN_PREFIX + ")?:";
  const PNAME_LN = PNAME_NS + PN_LOCAL;
  // Language tag with optional (SPARQL 1.2) base direction, e.g. @en-US or @ar--rtl
  const LANG_DIR = "@[a-zA-Z]+(-[a-zA-Z0-9]+)*(--[a-zA-Z]+)?";

  const EXPONENT = "[eE][\\+-]?[0-9]+";
  const INTEGER = "[0-9]+";
  const DECIMAL = "[0-9]*\\.[0-9]+";
  const DOUBLE = "(([0-9]+\\.[0-9]*" + EXPONENT + ")|(\\.[0-9]+" + EXPONENT + ")|([0-9]+" + EXPONENT + "))";

  const INTEGER_POSITIVE = "\\+" + INTEGER;
  const DECIMAL_POSITIVE = "\\+" + DECIMAL;
  const DOUBLE_POSITIVE = "\\+" + DOUBLE;
  const INTEGER_NEGATIVE = "-" + INTEGER;
  const DECIMAL_NEGATIVE = "-" + DECIMAL;
  const DOUBLE_NEGATIVE = "-" + DOUBLE;

  const ECHAR = "\\\\[tbnrf\\\\\"']";

  //IMPORTANT: this unicode rule is not in the official grammar.
  //Reason: https://github.com/YASGUI/YASQE/issues/49
  //unicode escape sequences (which the sparql spec considers part of the pre-processing of sparql queries)
  //are marked as invalid. We have little choice (other than adding a layer of complixity) than to modify the grammar accordingly
  //however, for now only allow these escape sequences in literals (where actually, this should be allows in e.g. prefixes as well)
  //Escape sequences may not encode surrogate code points (U+D800 - U+DFFF), not even as a pair
  const hex4 = HEX + "{4}";
  const notSurrogate = "(?![dD][89a-fA-F])";
  const unicode =
    "(\\\\u" + notSurrogate + hex4 + "|\\\\U00(10" + hex4 + "|0(?=" + HEX + notSurrogate + ")" + HEX + hex4 + "))";
  const IRI_REF = '<([^<>"`|{}^\\\\\\x00-\\x20]|' + unicode + ")*>";
  const STRING_LITERAL1 = "'(([^\\x27\\x5C\\x0A\\x0D])|" + ECHAR + "|" + unicode + ")*'";
  const STRING_LITERAL2 = '"(([^\\x22\\x5C\\x0A\\x0D])|' + ECHAR + "|" + unicode + ')*"';

  const STRING_LITERAL_LONG: {
    [key: string]: {
      CAT: string;
      QUOTES: string;
      CONTENTS: string;
      COMPLETE?: string;
    };
  } = {
    SINGLE: {
      CAT: "STRING_LITERAL_LONG1",
      QUOTES: "'''",
      CONTENTS: "(('|'')?([^'\\\\]|" + ECHAR + "|" + unicode + "))*",
    },
    DOUBLE: {
      CAT: "STRING_LITERAL_LONG2",
      QUOTES: '"""',
      CONTENTS: '(("|"")?([^"\\\\]|' + ECHAR + "|" + unicode + "))*",
    },
  };
  for (const key in STRING_LITERAL_LONG) {
    STRING_LITERAL_LONG[key].COMPLETE =
      STRING_LITERAL_LONG[key].QUOTES + STRING_LITERAL_LONG[key].CONTENTS + STRING_LITERAL_LONG[key].QUOTES;
  }
  //some regular expressions not used in regular terminals, because this is used accross lines
  interface LiteralRegex {
    name: string;
    regex: RegExp;
    style: string;
  }
  var stringLiteralLongRegex: {
    [k: string]: {
      complete: LiteralRegex;
      contents: LiteralRegex;
      closing: LiteralRegex;
      quotes: LiteralRegex;
    };
  } = {};
  for (const key in STRING_LITERAL_LONG) {
    stringLiteralLongRegex[key] = {
      complete: {
        name: "STRING_LITERAL_LONG_" + key,
        regex: new RegExp("^" + STRING_LITERAL_LONG[key].COMPLETE),
        style: "string",
      },
      contents: {
        name: "STRING_LITERAL_LONG_" + key,
        // One or two quotes at the end of a line are content: the line break separates them from the closing quotes
        regex: new RegExp(
          "^" + STRING_LITERAL_LONG[key].CONTENTS + "(" + STRING_LITERAL_LONG[key].QUOTES.charAt(0) + "{1,2}$)?",
        ),
        style: "string",
      },
      closing: {
        name: "STRING_LITERAL_LONG_" + key,
        regex: new RegExp("^" + STRING_LITERAL_LONG[key].CONTENTS + STRING_LITERAL_LONG[key].QUOTES),
        style: "string",
      },
      quotes: {
        name: "STRING_LITERAL_LONG_QUOTES_" + key,
        regex: new RegExp("^" + STRING_LITERAL_LONG[key].QUOTES),
        style: "string",
      },
    };
  }

  const WS = "[\\x20\\x09\\x0D\\x0A]";
  // Careful! Code mirror feeds one line at a time with no \n
  // ... but otherwise comment is terminated by \n
  const COMMENT = "#([^\\n\\r]*[\\n\\r]|[^\\n\\r]*$)";
  const WS_OR_COMMENT_STAR = "(" + WS + "|(" + COMMENT + "))*";
  const NIL = "\\(" + WS_OR_COMMENT_STAR + "\\)";
  const ANON = "\\[" + WS_OR_COMMENT_STAR + "\\]";
  const terminals = [
    {
      name: "WS",
      regex: new RegExp("^" + WS + "+"),
      style: "ws",
    },

    {
      name: "COMMENT",
      regex: new RegExp("^" + COMMENT),
      style: "comment",
    },

    {
      name: "IRI_REF",
      regex: new RegExp("^" + IRI_REF),
      style: "variable-3",
    },

    {
      name: "VAR1",
      regex: new RegExp("^" + VAR1),
      style: "atom",
    },

    {
      name: "VAR2",
      regex: new RegExp("^" + VAR2),
      style: "atom",
    },

    {
      name: "LANG_DIR",
      regex: new RegExp("^" + LANG_DIR),
      style: "meta",
    },

    {
      name: "DOUBLE",
      regex: new RegExp("^" + DOUBLE),
      style: "number",
    },

    {
      name: "DECIMAL",
      regex: new RegExp("^" + DECIMAL),
      style: "number",
    },

    {
      name: "INTEGER",
      regex: new RegExp("^" + INTEGER),
      style: "number",
    },

    {
      name: "DOUBLE_POSITIVE",
      regex: new RegExp("^" + DOUBLE_POSITIVE),
      style: "number",
    },

    {
      name: "DECIMAL_POSITIVE",
      regex: new RegExp("^" + DECIMAL_POSITIVE),
      style: "number",
    },

    {
      name: "INTEGER_POSITIVE",
      regex: new RegExp("^" + INTEGER_POSITIVE),
      style: "number",
    },

    {
      name: "DOUBLE_NEGATIVE",
      regex: new RegExp("^" + DOUBLE_NEGATIVE),
      style: "number",
    },

    {
      name: "DECIMAL_NEGATIVE",
      regex: new RegExp("^" + DECIMAL_NEGATIVE),
      style: "number",
    },

    {
      name: "INTEGER_NEGATIVE",
      regex: new RegExp("^" + INTEGER_NEGATIVE),
      style: "number",
    },
    //		stringLiteralLongRegex.SINGLE.complete,
    //		stringLiteralLongRegex.DOUBLE.complete,
    //		stringLiteralLongRegex.SINGLE.quotes,
    //		stringLiteralLongRegex.DOUBLE.quotes,

    {
      name: "STRING_LITERAL1",
      regex: new RegExp("^" + STRING_LITERAL1),
      style: "string",
    },

    {
      name: "STRING_LITERAL2",
      regex: new RegExp("^" + STRING_LITERAL2),
      style: "string",
    },

    // Enclosed comments won't be highlighted
    {
      name: "NIL",
      regex: new RegExp("^" + NIL),
      style: "punc",
    },

    // Enclosed comments won't be highlighted
    {
      name: "ANON",
      regex: new RegExp("^" + ANON),
      style: "punc",
    },

    {
      name: "PNAME_LN",
      regex: new RegExp("^" + PNAME_LN),
      style: "string",
    },

    {
      name: "PNAME_NS",
      regex: new RegExp("^" + PNAME_NS),
      style: "string-2",
    },

    {
      name: "BLANK_NODE_LABEL",
      regex: new RegExp("^" + BLANK_NODE_LABEL),
      style: "string-2",
    },
  ];

  function getPossibles(symbol: string) {
    var possibles = [],
      possiblesOb = ll1_table[symbol];
    if (possiblesOb != undefined) {
      for (const property in possiblesOb) {
        possibles.push(property.toString());
      }
    } else {
      possibles.push(symbol);
    }
    return possibles;
  }

  function tokenBase(stream: StringStream, state: State): string {
    // If we have a pending token from a previous split, consume it from stream and return style
    if (state.pendingToken) {
      const token = state.pendingToken;
      state.pendingToken = undefined;
      // Advance the stream by the length of the pending token
      stream.pos += token.string.length;
      // Don't parse, just return the style
      return token.style;
    }

    function nextToken(): Token {
      let consumed: string[];
      if (state.inLiteral) {
        var closingQuotes = false;
        //multi-line literal. try to parse contents.
        consumed = stream.match(stringLiteralLongRegex[state.inLiteral].contents.regex as any, true, false) as any;
        if (consumed && consumed[0].length == 0) {
          //try seeing whether we can consume closing quotes, to avoid stopping
          consumed = stream.match(stringLiteralLongRegex[state.inLiteral].closing.regex as any, true, false) as any;
          closingQuotes = true;
        }

        if (consumed && consumed[0].length > 0) {
          //some string content here.
          const returnObj: Token = {
            quotePos: closingQuotes ? "end" : "content",
            cat: STRING_LITERAL_LONG[state.inLiteral].CAT,
            style: stringLiteralLongRegex[state.inLiteral].complete.style,
            string: consumed[0],
            start: stream.start,
          };
          if (closingQuotes) state.inLiteral = undefined;
          return returnObj;
        }
      }

      //Multiline literals
      for (const quoteType in stringLiteralLongRegex) {
        consumed = stream.match(stringLiteralLongRegex[quoteType].quotes.regex as any, true, false) as any;
        if (consumed) {
          var quotePos: Token["quotePos"];
          if (state.inLiteral) {
            //end of literal. everything is fine
            state.inLiteral = undefined;
            quotePos = "end";
          } else {
            state.inLiteral = <any>quoteType;
            quotePos = "start";
          }
          return {
            cat: STRING_LITERAL_LONG[quoteType].CAT,
            style: stringLiteralLongRegex[quoteType].quotes.style,
            string: consumed[0],
            quotePos: quotePos,
            start: stream.start,
          };
        }
      }

      // Tokens defined by individual regular expressions
      for (var i = 0; i < terminals.length; ++i) {
        consumed = stream.match(terminals[i].regex as any, true, false) as any;
        if (consumed) {
          // Special handling for PNAME_LN: split into prefix (string-2) and local name (string)
          if (terminals[i].name === "PNAME_LN") {
            const fullString = consumed[0];
            const colonIndex = fullString.indexOf(":");
            if (colonIndex >= 0) {
              const prefixPart = fullString.substring(0, colonIndex + 1);
              const localPart = fullString.substring(colonIndex + 1);

              // Store the local name part for next token call
              if (localPart.length > 0) {
                state.pendingToken = {
                  cat: "PNAME_LN_LOCAL",
                  style: "string",
                  string: localPart,
                  start: stream.start + prefixPart.length,
                  quotePos: undefined,
                };

                // Back up the stream to just after the prefix part
                stream.pos = stream.start + prefixPart.length;

                // Return the prefix part
                return {
                  cat: "PNAME_LN_PREFIX",
                  style: "string-2",
                  string: prefixPart,
                  start: stream.start,
                  quotePos: undefined,
                };
              }
            }
          }

          return {
            cat: terminals[i].name,
            style: terminals[i].style,
            string: consumed[0],
            start: stream.start,
            quotePos: undefined,
          };
        }
      }

      // Keywords
      consumed = stream.match(grammar.keywords, true, false) as any;
      if (consumed) {
        const cat = stream.current().toUpperCase();
        // The tokens INSERT DATA, DELETE DATA and DELETE WHERE need white space between the words
        if ((cat === "DATA" || cat === "WHERE") && /(INSERT|DELETE)$/i.test(stream.string.slice(0, stream.start))) {
          state.errorMsg = "Expected white space before " + cat;
          return {
            cat: "<invalid_token>",
            style: "error",
            string: consumed[0],
            start: stream.start,
            quotePos: undefined,
          };
        }
        return {
          cat,
          style: "keyword",
          string: consumed[0],
          start: stream.start,
          quotePos: undefined,
        };
      }

      // Punctuation
      consumed = stream.match(grammar.punct, true, false) as any;
      if (consumed) {
        const punctChar = consumed[0];
        let style = "punc";

        // Rainbow bracket colorization (only for curly braces)
        // Parentheses and square brackets always have the same color
        if (punctChar === "{") {
          // Opening curly brace - rainbow color
          state.bracketStack.push({ type: punctChar, level: state.bracketLevel });
          style = "bracket bracket-level-" + (state.bracketLevel % 4);
          state.bracketLevel++;
        } else if (punctChar === "}") {
          // Closing curly brace - rainbow color
          if (state.bracketStack.length > 0) {
            const last = state.bracketStack.pop();
            if (last) {
              state.bracketLevel = last.level;
              style = "bracket bracket-level-" + (last.level % 4);
            }
          } else {
            // Unmatched closing bracket
            style = "bracket bracket-mismatch";
          }
        } else if (punctChar === "[" || punctChar === "(") {
          // Opening parenthesis or square bracket - constant color
          style = "bracket bracket-paren";
        } else if (punctChar === "]" || punctChar === ")") {
          // Closing parenthesis or square bracket - constant color
          style = "bracket bracket-paren";
        }

        return {
          cat: stream.current(),
          style: style,
          string: consumed[0],
          start: stream.start,
          quotePos: undefined,
        };
      }

      // Token is invalid
      // better consume something anyway, or else we're stuck
      consumed = stream.match(/^.[A-Za-z0-9]*/ as any, true, false) as any;
      return {
        cat: "<invalid_token>",
        style: "error",
        string: consumed[0],
        start: stream.start,
        quotePos: undefined,
      };
    }

    function recordFailurePos() {
      // tokenOb.style= "sp-invalid";
      const col = stream.column();
      state.errorStartPos = col;
      state.errorEndPos = col + tokenOb.string.length;
    }
    function setQueryType(s: string) {
      if (state.queryType == null) {
        switch (s) {
          case "SELECT":
          case "CONSTRUCT":
          case "ASK":
          case "DESCRIBE":
          case "INSERT":
          case "DELETE":
          case "LOAD":
          case "CLEAR":
          case "CREATE":
          case "DROP":
          case "COPY":
          case "MOVE":
          case "ADD":
            state.queryType = s;
        }
      }
    }

    // Some fake non-terminals are just there to have side-effect on state
    // - i.e. allow or disallow variables and bnodes in certain non-nesting
    // contexts
    function setSideConditions(topSymbol: string) {
      if (topSymbol === "prefixDecl") {
        state.inPrefixDecl = true;
      } else {
        state.inPrefixDecl = false;
      }
      switch (topSymbol) {
        case "disallowVars":
          state.allowVars = false;
          break;
        case "allowVars":
          state.allowVars = true;
          break;
        case "disallowBnodes":
          state.allowBnodes = false;
          break;
        case "allowBnodes":
          state.allowBnodes = true;
          break;
        case "storeProperty":
          state.storeProperty = true;
          break;
        case "constructTemplate":
          state.inConstructTemplate = true;
          break;
        case "whereClause":
          state.inConstructTemplate = false;
          state.seenWhereClause = true;
          break;
      }
    }

    function checkSideConditions(topSymbol: string, nextSymbols: string[]) {
      return (
        (state.allowVars || topSymbol != "var") &&
        (state.allowBnodes ||
          (topSymbol != "blankNode" &&
            topSymbol != "blankNodePropertyList" &&
            topSymbol != "blankNodePropertyListPath" &&
            !introducesImplicitReifier(topSymbol, nextSymbols))) &&
        !violatesSimplePathCondition(topSymbol)
      );
    }

    // A reified triple or annotation without an explicit reifier id gets a fresh blank node as reifier,
    // which is not allowed where blank nodes are disallowed (DELETE DATA, DELETE WHERE and DELETE templates)
    function introducesImplicitReifier(topSymbol: string, nextSymbols: string[]) {
      const implicit =
        ((topSymbol === "?varOrReifierId" || topSymbol === "?reifier") && nextSymbols.length === 0) ||
        ((topSymbol === "annotationBlock" || topSymbol === "annotationBlockPath") && !state.annotationHasReifier);
      if (implicit) {
        state.errorMsg =
          "A reifier must be given explicitly (e.g. ~ :id) here: an implicit reifier is a blank node, and blank nodes are not allowed in DELETE";
      }
      return implicit;
    }

    function currentVerbPath() {
      return state.verbPaths[state.verbPaths.length - 1];
    }

    // Call after popping a symbol from the parser stack: once the symbol directly below an object
    // list has been popped, that object list (and its predicate) has been fully parsed
    function pruneVerbPaths() {
      let top = currentVerbPath();
      while (top && top.depth !== undefined && state.stack.length < top.depth) {
        state.verbPaths.pop();
        top = currentVerbPath();
      }
    }

    // SPARQL 1.2: a reifier or annotation is only allowed after a triple whose predicate is a simple path
    function violatesSimplePathCondition(topSymbol: string) {
      if (topSymbol !== "pathReifier" && topSymbol !== "annotationBlockPath") return false;
      const verbPath = currentVerbPath();
      if (verbPath && verbPath.complex) {
        state.errorMsg =
          "Reifiers and annotations are only allowed after a triple whose predicate is an IRI, 'a' or a variable, not a property path";
        return true;
      }
      return false;
    }

    // Keep track of predicates in property lists that allow property paths (see State.verbPaths)
    function trackVerbPath(topSymbol: string, rhsLength: number) {
      if (topSymbol === "verbPath" || topSymbol === "verbSimple") {
        state.verbPaths.push({ complex: false, depth: undefined });
      } else if (topSymbol === "objectListPath") {
        const verbPath = currentVerbPath();
        if (verbPath && verbPath.depth === undefined) verbPath.depth = state.stack.length - rhsLength;
      }
    }
    const complexPathTokens = ["/", "|", "^", "!", "(", "*", "?", "+", "{"];

    /*
     * Template variable check (CONSTRUCT and INSERT): `constructVariables` holds the variables of the
     * template, `whereVariables` the variables the WHERE clause binds. A variable that only occurs in a
     * FILTER, MINUS, EXISTS, ORDER BY or HAVING, in a BIND expression, or in a subquery that doesn't select
     * it, is not bound (see State.scopeFrames).
     */
    function checksTemplate() {
      return state.queryType === "CONSTRUCT" || state.queryType === "INSERT" || state.queryType === "DELETE";
    }
    function topScopeFrame() {
      return state.scopeFrames[state.scopeFrames.length - 1];
    }
    // A variable bound at the level of frame `index` (or of the WHERE clause, when there is no frame)
    function bindAt(varName: string, index: number) {
      const frame = state.scopeFrames[index];
      if (!frame) state.whereVariables[varName] = varName;
      else if (frame.kind === "subselect" && !frame.inSelect) frame.bound[varName] = varName;
    }
    function recordTemplateCheckVariable(varName: string) {
      if (!checksTemplate()) return;
      if (state.inConstructTemplate) {
        state.constructVariables[varName] = varName;
        return;
      }
      if (!state.seenWhereClause) return;
      const index = state.scopeFrames.length - 1;
      const frame = state.scopeFrames[index];
      if (!frame) {
        bindAt(varName, index);
      } else if (frame.kind === "bind") {
        if (state.lastTerminal === "AS") bindAt(varName, index - 1);
      } else if (frame.kind === "subselect") {
        if (!frame.inSelect) frame.bound[varName] = varName;
        else if (state.lastTerminal === "AS") frame.projected[varName] = "as";
        else if (frame.parenDepth === 0) frame.projected[varName] = "plain";
      }
    }
    function trackScope(topSymbol: string, rhsLength: number) {
      if (topSymbol === "update") {
        // the next operation of an update request
        state.inConstructTemplate = false;
        return;
      }
      if (!checksTemplate()) return;
      if (topSymbol === "quadPattern") {
        // the template of INSERT { ... } (DELETE { ... } is not checked)
        state.inConstructTemplate = state.lastTerminal === "INSERT";
        return;
      }
      const top = topScopeFrame();
      if (topSymbol === "whereClause" && top && top.kind === "subselect") top.inSelect = false;
      if (!state.seenWhereClause || state.inConstructTemplate) return;
      let kind: ScopeFrame["kind"] | undefined;
      switch (topSymbol) {
        case "filter":
        case "minusGraphPattern":
        case "existsFunc":
        case "notExistsFunc":
        case "havingClause":
        case "orderClause":
          kind = "hide";
          break;
        case "bind":
        case "groupClause":
          kind = "bind";
          break;
        case "subSelect":
          kind = "subselect";
          break;
      }
      if (!kind) return;
      state.scopeFrames.push({
        kind,
        depth: state.stack.length - rhsLength,
        inSelect: kind === "subselect",
        parenDepth: 0,
        star: false,
        bound: {},
        projected: {},
      });
    }
    // Call after popping a symbol from the parser stack (see pruneVerbPaths)
    function pruneScopeFrames() {
      let top = topScopeFrame();
      while (top && state.stack.length < top.depth) {
        state.scopeFrames.pop();
        if (top.kind === "subselect") {
          const index = state.scopeFrames.length - 1;
          const frame = top;
          const selected = frame.star
            ? Object.keys(frame.bound)
            : Object.keys(frame.projected).filter((v) => frame.projected[v] === "as" || frame.bound[v]);
          for (const varName of selected) bindAt(varName, index);
        }
        top = topScopeFrame();
      }
    }
    function trackTerminal(tokenCat: string) {
      if (checksTemplate()) {
        const top = topScopeFrame();
        if (top && top.kind === "subselect" && top.inSelect) {
          if (tokenCat === "(") top.parenDepth++;
          else if (tokenCat === ")") top.parenDepth--;
          else if (tokenCat === "*" && top.parenDepth === 0) top.star = true;
        }
        if (tokenCat === "WHERE" && state.queryType !== "CONSTRUCT") {
          // INSERT { ... } WHERE { ... }
          state.inConstructTemplate = false;
          state.seenWhereClause = true;
        }
      }
      state.lastTerminal = tokenCat;
    }

    // CodeMirror works with one line at a time,
    // but newline should behave like whitespace
    // - i.e. a definite break between tokens (for autocompleter)
    if (stream.pos == 0) state.possibleCurrent = state.possibleNext;

    const tokenOb = nextToken();

    // If this is a pending token (second part of a split), just return its style without parsing
    if (tokenOb.cat === "PNAME_LN_LOCAL") {
      state.possibleCurrent = state.possibleNext;
      return tokenOb.style;
    }

    if (tokenOb.cat == "<invalid_token>") {
      // set error state, and
      if (state.OK == true) {
        state.OK = false;
        recordFailurePos();
      }
      state.complete = false;
      // alert("Invalid:"+tokenOb.text);
      return tokenOb.style;
    }
    if (tokenOb.cat === "WS" || tokenOb.cat === "COMMENT" || (tokenOb.quotePos && tokenOb.quotePos != "end")) {
      state.possibleCurrent = state.possibleNext;
      state.possibleFullIri = false;
      return tokenOb.style;
    }
    // Otherwise, run the parser until the token is digested
    // or failure
    var finished = false;
    var topSymbol;
    // Treat PNAME_LN_PREFIX as PNAME_LN for parsing purposes
    const tokenCat = tokenOb.cat === "PNAME_LN_PREFIX" ? "PNAME_LN" : tokenOb.cat;
    if (state.possibleFullIri && tokenOb.string === ">") {
      state.possibleFullIri = false;
    }
    if (!state.possibleFullIri && tokenOb.string === "<") {
      state.possibleFullIri = true;
    }
    if (!tokenOb.quotePos || tokenOb.quotePos == "end") {
      // Incremental LL1 parse
      while (state.stack.length > 0 && tokenCat && state.OK && !finished) {
        topSymbol = state.stack.pop();
        pruneVerbPaths();
        pruneScopeFrames();
        if (topSymbol === "var" && tokenOb.string) {
          state.variables[tokenOb.string] = tokenOb.string;
          recordTemplateCheckVariable(tokenOb.string);
        }
        if (!ll1_table[topSymbol]) {
          // Top symbol is a terminal
          if (topSymbol == tokenCat) {
            if (state.inPrefixDecl) {
              if (topSymbol === "PNAME_NS" && tokenOb.string.length > 0) {
                state.currentPnameNs = tokenOb.string.slice(0, -1);
              } else if (typeof state.currentPnameNs === "string" && tokenOb.string.length > 1) {
                state.prefixes[state.currentPnameNs] = tokenOb.string.slice(1, -1);
                //reset current pname ns
                state.currentPnameNs = undefined;
              }
            }
            // Matching terminals
            // - consume token from input stream
            finished = true;
            setQueryType(topSymbol);
            if (tokenCat === "IRI_REF" && state.lastTerminal === "BASE") {
              state.base = resolveIri(tokenOb.string.slice(1, -1), state.base);
            }
            trackTerminal(tokenCat);
            const verbPath = currentVerbPath();
            if (verbPath && verbPath.depth === undefined && complexPathTokens.indexOf(tokenCat) >= 0) {
              verbPath.complex = true;
            }
            // An annotation block after '|}' or '>>' is not preceded by a reifier of the same triple
            if (tokenCat === "|}" || tokenCat === ">>") state.annotationHasReifier = false;
            // Check whether $ (end of input token) is poss next
            // for everything on stack
            var allNillable = true;
            for (var sp = state.stack.length; sp > 0; --sp) {
              if (state.stack[sp - 1] === "$") continue; // the end-of-input marker itself
              const item = ll1_table[state.stack[sp - 1]];
              if (!item || !item["$"]) allNillable = false;
            }

            state.complete = allNillable;
            if (state.storeProperty && tokenCat != "punc") {
              // A prefixed name is split into its prefix and local name (see PNAME_LN above):
              // store the whole name, e.g. `rdf:type` rather than `rdf:`
              // (set while this token was read; the compiler only sees it being cleared above)
              const localName = state.pendingToken as Token | undefined;
              state.lastProperty =
                tokenOb.cat === "PNAME_LN_PREFIX" && localName ? tokenOb.string + localName.string : tokenOb.string;
              state.lastPropertyIndex = tokenOb.start;
              state.storeProperty = false;
            } else if (tokenCat === "." || tokenCat === ";") {
              // the last property wont be relevant for what follows, so we reset it
              state.lastProperty = "";
              state.lastPropertyIndex = 0;
            }

            //check whether a used prefix is actually defined
            if (
              !state.inPrefixDecl &&
              (tokenCat === "PNAME_NS" || tokenCat === "PNAME_LN" || tokenCat === "PNAME_LN_PREFIX")
            ) {
              const colonIndex = tokenOb.string.indexOf(":");
              if (colonIndex >= 0) {
                const prefNs = tokenOb.string.slice(0, colonIndex);
                if (state.prefixes[prefNs] === undefined) {
                  state.OK = false;
                  recordFailurePos();
                  state.errorMsg = "Prefix '" + prefNs + "' is not defined";
                }
              }
            }
          } else {
            state.OK = false;
            state.complete = false;
            recordFailurePos();
          }
        } else {
          // topSymbol is nonterminal
          // - see if there is an entry for topSymbol
          // and nextToken in table
          const nextSymbols = ll1_table[topSymbol][tokenCat];
          if (nextSymbols != undefined && checkSideConditions(topSymbol, nextSymbols)) {
            // Match - copy RHS of rule to stack
            for (var i = nextSymbols.length - 1; i >= 0; --i) {
              state.stack.push(nextSymbols[i]);
            }
            // Peform any non-grammatical side-effects
            setSideConditions(topSymbol);
            trackVerbPath(topSymbol, nextSymbols.length);
            trackScope(topSymbol, nextSymbols.length);
            if (topSymbol === "reifier") state.annotationHasReifier = true;
            else if (topSymbol === "object" || topSymbol === "objectPath") state.annotationHasReifier = false;
          } else {
            // No match in table - fail
            state.OK = false;
            state.complete = false;
            recordFailurePos();
            state.stack.push(topSymbol); // Shove topSymbol back on stack
          }
        }
      }
    }
    if (!finished && state.OK) {
      state.OK = false;
      state.complete = false;
      recordFailurePos();
    }
    if (state.possibleNext.indexOf("a") >= 0) {
      //only store last pred offset when this prop isnt part of a property path
      //see #https://github.com/TriplyDB/YASGUI.YASQE/issues/105
      const line = stream.string;
      for (let i = tokenOb.start; i >= 0; i--) {
        if (line[i - 1] === " ") {
          //continue search
          continue;
        }
        if (line[i - 1] === "|" || line[i - 1] === "/") {
          //part of property path, not setting this val
        } else if (tokenOb.style === "punc") {
          //we've moved past the property path, and reached punctuation. This can happens when the object is a literal
          //So, simply not set this val (i.e. use value that was defined before this token)
        } else {
          state.lastPredicateOffset = tokenOb.start;
        }
        break;
      }
    }

    state.possibleCurrent = state.possibleNext;

    state.possibleNext = getPossibles(state.stack[state.stack.length - 1]);

    return tokenOb.style;
  }

  const indentTop: { [symbol: string]: number } = {
    "*[,, object]": 3,
    "*[(,),object]": 3,
    "*[(,),objectPath]": 3,
    "*[/,pathEltOrInverse]": 2,
    object: 2,
    objectPath: 2,
    objectList: 2,
    objectListPath: 2,
    storeProperty: 2,
    pathMod: 2,
    "?pathMod": 2,
    propertyListNotEmpty: 1,
    propertyList: 1,
    propertyListPath: 1,
    propertyListPathNotEmpty: 1,
    "?[verb,objectList]": 1,
    //		"?[or([verbPath, verbSimple]),objectList]": 1,
  };

  const indentTable: { [char: string]: number } = {
    "}": 1,
    "]": 1,
    ")": 1,
    "|}": 1,
    ">>": 1,
    ")>>": 1,
    "{": -1,
    "(": -1,
    "[": -1,
    "{|": -1,
    "<<": -1,
    "<<(": -1,
    //		"*[;,?[or([verbPath,verbSimple]),objectList]]": 1,
  };

  const closingBracketRegex = /^(\|\}|\)>>|>>|[\}\]\)])/;

  function indent(state: State, textAfter: string, indentUnit: number) {
    //just avoid we don't indent multi-line  literals
    if (state.inLiteral) return 0;
    if (
      state.lastPredicateOffset !== undefined &&
      state.stack.length &&
      state.stack[state.stack.length - 1] == "?[or([verbPath,verbSimple]),objectListPath]"
    ) {
      //we are after a semi-colon. I.e., nicely align this line with predicate position of previous line
      return state.lastPredicateOffset;
    } else {
      var n = 0; // indent level
      var i = state.stack.length - 1;
      const closeMatch = closingBracketRegex.exec(textAfter);
      if (closeMatch) {
        // Skip stack items until after matching bracket
        const closeBracket = closeMatch[1];
        for (; i >= 0; --i) {
          if (state.stack[i] == closeBracket) {
            --i;
            break;
          }
        }
      } else {
        // Consider nullable non-terminals if at top of stack
        let dn = indentTop[state.stack[i]];
        if (dn) {
          n += dn;
          --i;
        }
      }
      for (; i >= 0; --i) {
        let dn = indentTable[state.stack[i]];
        if (dn) {
          n += dn;
        }
      }
      return n * indentUnit;
    }
  }

  return {
    name: "sparql11",
    token: tokenBase,
    copyState,
    indent: (state: State, textAfter: string, context: IndentContext) =>
      indent(state, textAfter, context.unit ?? config.indentUnit ?? 2),
    languageData: {
      commentTokens: { line: "#" },
      indentOnInput: /^\s*(\|\}|\)>>|>>|[\}\]\)])$/,
      closeBrackets: { brackets: ["(", "[", "{", "'", '"'] },
    },
    startState: function (): State {
      return {
        tokenize: tokenBase,
        OK: true,
        complete: grammar.acceptEmpty,
        errorStartPos: undefined,
        errorEndPos: undefined,
        queryType: undefined,
        possibleCurrent: getPossibles(grammar.startSymbol),
        possibleNext: getPossibles(grammar.startSymbol),
        allowVars: true,
        allowBnodes: true,
        storeProperty: false,
        lastProperty: "",
        lastPropertyIndex: 0,
        inLiteral: undefined,
        stack: [grammar.startSymbol],
        lastPredicateOffset: config.indentUnit || 2,
        prefixes: {},
        variables: {},
        currentPnameNs: undefined,
        errorMsg: undefined,
        inPrefixDecl: false,
        possibleFullIri: false,
        inConstructTemplate: false,
        seenWhereClause: false,
        constructVariables: {},
        whereVariables: {},
        pendingToken: undefined,
        bracketStack: [],
        bracketLevel: 0,
        verbPaths: [],
        annotationHasReifier: false,
        scopeFrames: [],
        lastTerminal: undefined,
        base: undefined,
      };
    },
  };
}
