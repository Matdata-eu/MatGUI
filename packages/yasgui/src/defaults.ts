import { Config } from "./";
import Yasr from "@matdata/yasr";
import { default as Yasqe } from "@matdata/yasqe";
import { CatalogueItem } from "./endpointSelect";
import { defaultAiConfig } from "./ai/types";
import { closestElementId, migrateStoragePrefix } from "@matdata/yasgui-utils";

export default function initialize(): Config<CatalogueItem> {
  return {
    autofocus: true,
    endpointInfo: undefined,
    persistenceId: function (yasgui) {
      // The id of the closest element with one, so instances in different containers keep their own tabs.
      // Before 6.19 every instance used "yagui_"; move that saved state to the new key on first use.
      const id = closestElementId(yasgui.rootEl);
      migrateStoragePrefix("yagui__", "yagui_" + id + "_");
      return "yagui_" + id;
    },
    tabName: "Query",
    persistencyExpire: 60 * 60 * 24 * 30,
    persistenceLabelResponse: "response",
    persistenceLabelConfig: "config",
    yasqe: Yasqe.defaults,
    yasr: Yasr.defaults,
    theme: undefined,
    showThemeToggle: true,
    showBrand: true,
    showCommandPalette: true,
    showQuickStart: true,
    quickStartOnFirstVisit: true,
    orientation: "vertical",
    hideQuery: false,
    showSnippetsBar: false,
    iriHover: true,
    iriHoverLovFallback: true,
    helpUrl: "https://matgui-doc.matdata.eu/docs/user-guide",
    showWhatsNew: true,
    endpointDescribe: {
      enabled: true,
      timeoutMs: 60000,
      maxConcurrentQueries: 2,
      fetchMetadata: true,
      autocomplete: true,
    },
    ai: { ...defaultAiConfig },
    sparqlAnything: true,
    endpointButtons: undefined,
    endpointCatalogueOptions: {
      getData: () => {
        return [
          {
            endpoint: "https://dbpedia.org/sparql",
          },
          {
            endpoint: "https://query.wikidata.org/bigdata/namespace/wdq/sparql",
          },
        ];
      },
      keys: [],
      renderItem: (data, source) => {
        const contentDiv = document.createElement("div");

        contentDiv.style.display = "flex";
        contentDiv.style.flexDirection = "column";
        const endpointSpan = document.createElement("span");
        endpointSpan.innerHTML =
          data.matches.endpoint?.reduce(
            (current, object) => (object.highlight ? current + object.text.bold() : current + object.text),
            "",
          ) || "";
        contentDiv.appendChild(endpointSpan);
        source.appendChild(contentDiv);
      },
    },
    copyEndpointOnNewTab: true,
    populateFromUrl: true,
    autoAddOnInit: true,
    requestConfig: Yasqe.defaults.requestConfig,
    contextMenuContainer: undefined,
  };
}
