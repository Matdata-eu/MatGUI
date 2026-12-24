import Parser from "./";
import * as Papa from "papaparse";

export default function (csvString: string) {
  const csvStringToJsonObject = Papa.parse(csvString, { header: true, skipEmptyLines: true });
  if (csvStringToJsonObject.meta.fields === undefined) {
    throw new Error("Could not parse CSV, no headers found!");
  }
  const header = csvStringToJsonObject.meta.fields;
  const lines = csvStringToJsonObject.data as Record<string, string>[];

  // An ASK answer: some endpoints send only "true" or "false", or one column with that value (Virtuoso: 1 or 0)
  if (header.length === 1 && lines.length === 0 && /^(true|false)$/i.test(header[0].trim())) {
    return { head: {} as any, boolean: header[0].trim().toLowerCase() === "true" };
  }
  if (header.length === 1 && lines.length === 1 && /ask|bool/i.test(header[0])) {
    const value = String(lines[0][header[0]]).trim().toLowerCase();
    if (/^(true|false|1|0)$/.test(value)) return { head: {} as any, boolean: value === "true" || value === "1" };
  }

  const sparqlData = lines.map((row) => {
    const bindingObject: Parser.Binding = {};
    for (const variable in row) {
      bindingObject[variable] = { value: row[variable], type: "literal" };
    }
    return bindingObject;
  });

  const sparqlResults: Parser.SparqlResults = {
    head: {
      vars: header,
    },
    results: {
      bindings: sparqlData,
    },
  };

  return sparqlResults;
}
