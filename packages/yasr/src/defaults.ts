import { Config } from "./";
import { closestElementId, migrateStoragePrefix } from "@matdata/yasgui-utils";
export default function get(): Config {
  return {
    persistenceId: function (yasr) {
      // The id of the closest element with one; before 6.19 the parents were not searched, so the saved state
      // of an instance without an id of its own moves to the new key on first use
      const id = closestElementId(yasr.rootEl);
      migrateStoragePrefix("yasr__", "yasr_" + id + "_");
      return "yasr_" + id;
    },
    getPlainQueryLinkToEndpoint: undefined,
    persistencyExpire: 60 * 60 * 24 * 30,
    persistenceLabelResponse: "response",
    persistenceLabelConfig: "config",
    maxPersistentResponseSize: 100000,
    prefixes: {},
    plugins: {},
    pluginOrder: ["Table", "response", "Geo", "Graph", "Chart", "Explain"],
    defaultPlugin: "Table",
  };
}
