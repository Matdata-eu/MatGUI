import Parser from "./";
import { flattenTripleTerms } from "./tripleTerm";

function prepare(json: any, postProcessBinding: Parser.PostProcessBinding): Parser.SparqlResults {
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("Could not parse json");
  // an ASK-query only returns a "boolean" field so we should check if are undefined here
  if (json.results && Array.isArray(json.results.bindings)) {
    for (const binding in json.results.bindings) {
      const flat = flattenTripleTerms(json.results.bindings[binding]);
      json.results.bindings[binding] = postProcessBinding ? postProcessBinding(flat) : flat;
    }
  }
  return json;
}

export default function (queryResponse: any, postProcessBinding: Parser.PostProcessBinding): Parser.SparqlResults {
  if (typeof queryResponse == "string") return prepare(JSON.parse(queryResponse), postProcessBinding);
  if (typeof queryResponse == "object" && queryResponse.constructor === {}.constructor) {
    return prepare(queryResponse, postProcessBinding);
  }
  throw new Error("Could not parse json");
}
