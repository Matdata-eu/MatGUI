import * as Autocompleter from "./";

/** Properties whose object is a class */
const CLASS_PROPERTIES = new Set([
  "a",
  "rdf:type",
  "<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>",
  "rdfs:domain",
  "<http://www.w3.org/2000/01/rdf-schema#domain>",
  "rdfs:range",
  "<http://www.w3.org/2000/01/rdf-schema#range>",
]);

var conf: Autocompleter.CompleterConfig = {
  onInitialize: function (_yasqe) {
    // validPosition: yasqe.autocompleters.notifications.show,
    // invalidPosition: yasqe.autocompleters.notifications.hide
  },
  get: function (yasqe, token) {
    return Autocompleter.fetchIriSuggestions(yasqe, "class", token);
  },
  isValidCompletionPosition: function (yasqe) {
    const token = yasqe.getCompleteToken();
    if (token.string[0] === "?" || token.string[0] === "$") return false;
    const cur = yasqe.getDoc().getCursor();
    const previousToken = yasqe.getPreviousNonWsToken(cur.line, token);
    return CLASS_PROPERTIES.has(previousToken.state.lastProperty);
  },
  preProcessToken: function (yasqe, token) {
    return Autocompleter.preprocessIriForCompletion(yasqe, token);
  },
  postProcessSuggestion: function (yasqe, token, suggestedString) {
    return Autocompleter.postprocessIriCompletion(yasqe, token, suggestedString);
  },
  bulk: false,
  name: "class",
};

export default conf;
