import { EventEmitter } from "events";
import { merge, filter, mapValues, uniqueId } from "lodash-es";
import getDefaults from "./defaults";
import type { Plugin, PluginConstructor } from "./plugins";
import { Storage as YStorage, removeClass, addClass, hasClass } from "@matdata/yasgui-utils";
import Parser from "./parsers";
export { default as Parser } from "./parsers";
import { addScript, addCss, sanitize } from "./helpers";
import { DescribePanel } from "./describe/DescribePanel";
import type { DescribeOptions } from "./describe/DescribePanel";
import type { DescribeDirection } from "./describe/resourceQuery";
import { icon, type IconName } from "./describe/icons";
import { DownloadMenu, type DownloadChoice } from "./downloadMenu";
export { RDF_FORMATS, serializeRdf } from "./rdfExport";
export type { RdfFormat, RdfFormatId } from "./rdfExport";
import { getDefaultViewFromQuery, resolveViewToPlugin } from "./defaultView";
export { getDefaultViewFromQuery, resolveViewToPlugin } from "./defaultView";

import "./main.scss";
import "./scss/tokens.scss";
import "./scss/toolbar.scss";
import "./scss/describe.scss";
import "./scss/header.scss";

export interface PersistentConfig {
  selectedPlugin?: string;
  pluginsConfig?: { [pluginName: string]: any };
}

export interface Yasr {
  on(event: "change", listener: (instance: Yasr) => void): this;
  emit(event: "change", instance: Yasr): boolean;
  on(event: "draw", listener: (instance: Yasr, plugin: Plugin<any>) => void): this;
  emit(event: "draw", instance: Yasr, plugin: Plugin<any>): boolean;
  on(event: "drawn", listener: (instance: Yasr, plugin: Plugin<any>) => void): this;
  emit(event: "drawn", instance: Yasr, plugin: Plugin<any>): boolean;
  on(event: "toggle-help", listener: (instance: Yasr) => void): this;
  emit(event: "toggle-help", instance: Yasr): boolean;
  /** The results went into or out of fullscreen */
  on(event: "fullscreenChange", listener: (isFullscreen: boolean) => void): this;
  emit(event: "fullscreenChange", isFullscreen: boolean): boolean;
  on(event: "describe", listener: (instance: Yasr, iri: string, direction: DescribeDirection) => void): this;
  emit(event: "describe", instance: Yasr, iri: string, direction: DescribeDirection): boolean;
}

/**
 * Capabilities of the yasr host that plugins can feature-detect.
 * Plugins should check `yasr.hostApi?.describe` / `yasr.hostApi?.toolbar`, never version strings.
 */
export interface YasrHostApi {
  readonly version: 2;
  /** `yasr.describe()` / `yasr.closeDescribe()` and the "describe" event are available. */
  readonly describe: true;
  /** `yasr.getPluginToolbar()` and the shared `.yasr_toolbar*` classes are available. */
  readonly toolbar: true;
  /** `yasr.executeQuery()` honours `extraArgs` and `endpoint` in its options (host API 2). */
  readonly queryRequest: true;
  /**
   * `yasr.askAssistant()` hands a question to the AI assistant of the host. Only true when the host
   * configured an assistant (MatGUI does when AI support is not switched off).
   */
  readonly assistant: boolean;
}

/** A question a plugin asks the AI assistant of the host, see [[Yasr.askAssistant]] */
export interface AssistantRequest {
  /** Short title shown above the answer, e.g. "Explain this chart" */
  title: string;
  /** The question or instruction for the model */
  prompt: string;
  /**
   * Extra context the model needs, e.g. the chart settings or a query plan. It is shown to the user in
   * "What was sent", so keep it to what the question needs.
   */
  context?: string;
}

/** AI assistant of the host, set by MatGUI. See [[Config.assistant]] */
export interface AssistantHooks {
  /** Ask the assistant to fix the query that produced this error */
  fixError?: (error: Parser.ErrorSummary) => void;
  /** Copy a prompt for the error to the clipboard, for users without an AI service */
  copyErrorPrompt?: (error: Parser.ErrorSummary) => void | Promise<boolean>;
  /** Whether answers are generated in the host (true) or the prompt is only copied (false) */
  isConnected?: () => boolean;
  /** Hand a plugin's question to the assistant */
  ask?: (request: AssistantRequest) => void;
}
/** A message shown instead of a view, for an answer that no view is meant for */
interface AnswerNotice {
  kind: "noRows" | "updateDone" | "emptyAnswer" | "webPage";
  text: string;
  detail?: string;
}

const MAX_NOTICE_DETAIL = 2000;

/** Whether an answer is an HTML page (e.g. the home page of a site, given as endpoint) */
function isWebPage(contentType: string | undefined, body: string): boolean {
  if (contentType && /text\/html|application\/xhtml\+xml/i.test(contentType)) return true;
  return /^(<\?xml[^>]*>\s*)?<!doctype html|^<html[\s>]/i.test(body);
}

/** The readable text of a non-empty answer to an update (some endpoints answer with a short HTML or text message) */
function textOfAnswer(body: string): string | undefined {
  if (!body) return;
  let text = body;
  if (/^\s*</.test(body)) {
    try {
      const doc = new DOMParser().parseFromString(body, "text/html");
      text = doc.body?.textContent || "";
    } catch {}
  }
  text = text
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
  if (!text) return;
  return text.length > MAX_NOTICE_DETAIL ? text.slice(0, MAX_NOTICE_DETAIL) + "\u2026" : text;
}

export class Yasr extends EventEmitter {
  public results?: Parser;
  public rootEl: HTMLDivElement;
  public headerEl: HTMLDivElement;
  /** Toolbar slot for the drawn plugin, see [[getPluginToolbar]]. */
  public pluginToolbarEl: HTMLDivElement;
  public fallbackInfoEl: HTMLDivElement;
  public resultsEl: HTMLDivElement;
  public pluginControls!: HTMLDivElement;
  public config: Config;
  public storage: YStorage;
  public plugins: { [name: string]: Plugin<any> } = {};
  // private persistentConfig: PersistentConfig;
  public helpDrawn: Boolean = false;
  private drawnPlugin: string | undefined;
  private selectedPlugin: string | undefined;
  private fullscreenBtn: HTMLButtonElement | undefined;
  private isFullscreen: boolean = false;
  private loadingEl: HTMLDivElement | undefined;
  private isLoading: boolean = false;

  // Result history
  private static readonly MAX_HISTORY_SIZE = 20;
  private resultHistory: { data: any; duration?: number }[] = [];
  private historyIndex: number = -1;
  private historyBackBtn: HTMLButtonElement | undefined;
  private historyForwardBtn: HTMLButtonElement | undefined;

  // Utils
  public utils = { addScript: addScript, addCSS: addCss, sanitize: sanitize };

  /** Host capabilities for feature detection by plugins. */
  public readonly hostApi: YasrHostApi;
  private describePanel: DescribePanel | undefined;

  constructor(parent: HTMLElement, conf: Partial<Config> = {}, data?: any) {
    super();
    if (!parent) throw new Error("No parent passed as argument. Dont know where to draw YASR");
    this.hostApi = Object.freeze({
      version: 2,
      describe: true,
      toolbar: true,
      queryRequest: true,
      assistant: !!conf.assistant?.ask,
    } as const);
    this.rootEl = document.createElement("div");
    this.rootEl.className = "yasr";
    parent.appendChild(this.rootEl);
    this.config = merge({}, Yasr.defaults, conf);
    this.normalizePluginNames();

    //Do some post processing
    this.storage = new YStorage(Yasr.storageNamespace);
    this.getConfigFromStorage();
    this.headerEl = document.createElement("div");
    this.headerEl.className = "yasr_header";
    this.rootEl.appendChild(this.headerEl);
    this.pluginToolbarEl = document.createElement("div");
    this.pluginToolbarEl.className = "yasr_pluginToolbar";
    this.pluginToolbarEl.setAttribute("role", "toolbar");
    this.rootEl.appendChild(this.pluginToolbarEl);
    this.fallbackInfoEl = document.createElement("div");
    this.fallbackInfoEl.className = "yasr_fallback_info";
    this.rootEl.appendChild(this.fallbackInfoEl);
    this.resultsEl = document.createElement("div");
    this.resultsEl.className = "yasr_results";
    this.resultsEl.id = uniqueId("resultsId");
    this.rootEl.appendChild(this.resultsEl);
    this.createLoadingElement();
    this.initializePlugins();
    this.drawHeader();

    const resp = data || this.getResponseFromStorage();
    if (resp) this.setResponse(resp);
  }
  /**
   * The registered name of a plugin, matched without regard to case ("table" is "Table"), so configurations
   * written for older versions, where the plugin names were lowercase, keep working.
   */
  private canonicalPluginName(name: string): string {
    if (!name || Yasr.plugins[name] || this.config.plugins[name]) return name;
    const lower = name.toLowerCase();
    const known = [...Object.keys(Yasr.plugins), ...Object.keys(this.config.plugins)];
    return known.find((key) => key.toLowerCase() === lower) || name;
  }

  /** Rewrite plugin names in the configuration to their registered names (see [[canonicalPluginName]]) */
  private normalizePluginNames() {
    const registered = Object.keys(Yasr.plugins);
    const canonical = (name: string) =>
      Yasr.plugins[name] ? name : registered.find((key) => key.toLowerCase() === name.toLowerCase()) || name;
    const plugins: Config["plugins"] = {};
    // Exact names first, so that a differently cased entry of the embedder is merged over the default one
    const entries = Object.entries(this.config.plugins || {}).sort(
      ([a], [b]) => Number(canonical(a) !== a) - Number(canonical(b) !== b),
    );
    for (const [name, conf] of entries) {
      const key = canonical(name);
      const existing = plugins[key];
      plugins[key] = conf && existing && typeof conf === "object" ? merge({}, existing, conf) : conf;
    }
    this.config.plugins = plugins;
    this.config.pluginOrder = (this.config.pluginOrder || [])
      .map(canonical)
      .filter((name, i, all) => all.indexOf(name) === i);
    if (this.config.defaultPlugin) this.config.defaultPlugin = canonical(this.config.defaultPlugin);
  }

  private getConfigFromStorage() {
    const storageId = this.getStorageId(this.config.persistenceLabelConfig);
    if (storageId) {
      const persistentConfig: PersistentConfig | undefined = this.storage.get(storageId);
      if (persistentConfig) {
        this.selectedPlugin = persistentConfig.selectedPlugin
          ? this.canonicalPluginName(persistentConfig.selectedPlugin)
          : undefined;
        for (const pluginName in persistentConfig.pluginsConfig) {
          const pConf = persistentConfig.pluginsConfig[pluginName];
          if (pConf && this.config.plugins[pluginName]) this.config.plugins[pluginName].dynamicConfig = pConf;
        }
      }
    }
  }

  /**
   * Ask the [[ Config.errorRenderers | configured error renderers ]] for a
   * custom rendering of [[`error`]].
   *
   * @param  error the error for which to find a custom rendering
   * @return       the first custom rendering found, or `undefined` if none was found.
   */
  public async renderError(error: Parser.ErrorSummary): Promise<HTMLElement | undefined> {
    // Chain the errorRenderers to get the first special rendering of the error
    // if no special rendering is found, return undefined
    let element: HTMLElement | undefined = undefined;
    if (this.config.errorRenderers !== undefined) {
      for (const renderer of this.config.errorRenderers) {
        element = await renderer(error);
        if (element !== undefined) break; // we found the first special case, so return that!
      }
    }
    return element;
  }

  public getStorageId(label: string, getter?: Config["persistenceId"]): string | undefined {
    const persistenceId = getter || this.config.persistenceId;
    if (!persistenceId) return;
    if (typeof persistenceId === "string") return persistenceId + "_" + label;
    return persistenceId(this) + "_" + label;
  }

  public somethingDrawn() {
    return !!this.resultsEl.children.length;
  }
  /**
   * Empties fallback element
   * CSS will make sure the outline is hidden when empty
   */
  public emptyFallbackElement() {
    // This is quicker than `<node>.innerHtml = ""`
    while (this.fallbackInfoEl.firstChild) this.fallbackInfoEl.removeChild(this.fallbackInfoEl.firstChild);
  }
  public getSelectedPluginName(): string {
    return this.selectedPlugin || this.config.defaultPlugin;
  }
  public getSelectedPlugin() {
    if (this.plugins[this.getSelectedPluginName()]) {
      return this.plugins[this.getSelectedPluginName()];
    }
    console.warn(`Tried using plugin ${this.getSelectedPluginName()}, but seems this plugin isnt registered in yasr.`);
  }
  /**
   * Update selectors, based on whether they can actuall draw something, and which plugin is currently selected
   */
  private updatePluginSelectors(enabledPlugins?: string[]) {
    if (!this.pluginSelectorsEl) return;
    // Without rows, every view says so ("No results returned by the query"): none is unavailable
    if (enabledPlugins && this.hasNoRows()) enabledPlugins = Object.keys(this.plugins);
    for (const pluginName in this.config.plugins) {
      const plugin = this.plugins[pluginName];
      if (plugin && !plugin.hideFromSelection) {
        if (enabledPlugins) {
          const button = this.pluginSelectorsEl.querySelector<HTMLElement>(".select_" + pluginName);
          const name = plugin.label || pluginName;
          if (enabledPlugins.indexOf(pluginName) >= 0) {
            //make sure enabled
            removeClass(button, "disabled");
            button?.removeAttribute("aria-disabled");
            if (button) button.title = name;
          } else {
            //make sure disabled: announced as unavailable, and a click doesn't switch to it
            addClass(button, "disabled");
            button?.setAttribute("aria-disabled", "true");
            if (button) button.title = `${name} can't show this result`;
          }
        }
        const selector = this.pluginSelectorsEl.querySelector(".select_" + pluginName);
        if (pluginName === this.getSelectedPluginName()) {
          addClass(selector, "selected");
          selector?.setAttribute("aria-selected", "true");
        } else {
          removeClass(selector, "selected");
          selector?.setAttribute("aria-selected", "false");
        }
      }
    }
  }

  private getCompatiblePlugins(): string[] {
    if (!this.results)
      return Object.keys(
        filter(this.config.plugins, (val) => (typeof val === "object" && val.enabled) || (val as any) === true),
      );

    const supportedPlugins: { name: string; priority: number }[] = [];
    for (const pluginName in this.plugins) {
      if (this.plugins[pluginName].canHandleResults()) {
        supportedPlugins.push({ name: pluginName, priority: this.getPluginPriority(pluginName) });
      }
    }
    return supportedPlugins.sort((p1, p2) => p2.priority - p1.priority).map((p) => p.name);
  }
  /**
   * A plugin's priority. Some plugins (Table, Graph) declare it as a static getter on their class
   * instead of on the instance: without this, they had no priority and the Response view won the fallback.
   */
  private getPluginPriority(pluginName: string): number {
    const plugin = this.plugins[pluginName] as Plugin<any> & { constructor?: { priority?: unknown } };
    const priority = typeof plugin.priority === "number" ? plugin.priority : plugin.constructor?.priority;
    return typeof priority === "number" && Number.isFinite(priority) ? priority : 0;
  }
  public draw() {
    this.updateHelpButton();
    this.updateResponseInfo();
    if (!this.results) return;
    const compatiblePlugins = this.getCompatiblePlugins();
    if (this.drawnPlugin && this.getSelectedPluginName() !== this.drawnPlugin) {
      while (this.pluginControls.firstChild) {
        this.pluginControls.firstChild.remove();
      }
      this.emptyPluginToolbar();
      this.plugins[this.drawnPlugin].destroy?.();
    }
    let pluginToDraw: string | undefined;
    const notice = this.getAnswerNotice();
    if (notice?.kind === "updateDone") {
      // Whatever view is selected: an update has no result to show, only the endpoint's message
      this.drawNotice(notice);
      return;
    }
    if (this.getSelectedPlugin() && this.getSelectedPlugin()?.canHandleResults()) {
      pluginToDraw = this.getSelectedPluginName();
      // When present remove fallback box
      this.emptyFallbackElement();
    } else if (this.hasNoRows()) {
      this.drawNoRows();
      return;
    } else if (notice) {
      this.drawNotice(notice);
      return;
    } else if (compatiblePlugins[0]) {
      if (this.drawnPlugin) {
        this.plugins[this.drawnPlugin].destroy?.();
      }
      pluginToDraw = compatiblePlugins[0];
      // Signal to create the plugin+
      this.fillFallbackBox(pluginToDraw);
    }
    if (pluginToDraw) {
      this.drawnPlugin = pluginToDraw;

      this.emit("draw", this, this.plugins[pluginToDraw]);
      const plugin = this.plugins[pluginToDraw];
      const initPromise = plugin.initialize ? plugin.initialize() : Promise.resolve();
      initPromise.then(
        async () => {
          // `drawnPlugin` is unset when an answer without rows was drawn in the meantime
          if (pluginToDraw && this.drawnPlugin) {
            // make sure to clear the object _here_
            // otherwise we run into race conditions when draw is executed
            // shortly after each other, and the plugin uses an initialize function
            // as a result, things can be rendered _twice_
            while (this.resultsEl.firstChild) this.resultsEl.firstChild.remove();
            this.emptyPluginToolbar();
            this.updatePluginToolbarLabel(pluginToDraw);
            await this.plugins[pluginToDraw].draw(this.config.plugins[pluginToDraw].dynamicConfig);
            this.updateResultsScrollFocus();
            this.emit("drawn", this, this.plugins[pluginToDraw]);
            this.updateExportHeaders();
            this.updatePluginSelectors(compatiblePlugins);
          }
        },
        (_e) => console.error,
      );
    } else {
      this.emptyPluginToolbar();
      this.resultsEl.textContent = "cannot render result";
      this.updateExportHeaders();
      this.updatePluginSelectors(compatiblePlugins);
    }
  }
  /** Whether the query succeeded with an answer that holds no rows (or, for a graph, no triples) */
  private hasNoRows(): boolean {
    return !!this.results && !this.results.getError() && this.results.getBindings()?.length === 0;
  }
  /**
   * Say that the answer has no rows, for a selected plugin that needs rows to draw (a map, a chart).
   * That is not a failure of the plugin, so it stays selected and draws the next answer with rows.
   */
  private drawNoRows() {
    this.drawNotice({ kind: "noRows", text: "No results returned by the query" });
  }
  /**
   * What to say instead of drawing a view, for a successful answer that no view is meant for:
   * an update that is done, or a web page where SPARQL results were expected.
   */
  private getAnswerNotice(): AnswerNotice | undefined {
    const results = this.results;
    if (!results || results.getError()) return;
    const status = results.getStatus();
    if (status !== undefined && (status < 200 || status >= 300)) return;
    const body = (results.getOriginalResponseAsString() || "").trim();
    const mode = this.config.getQueryMode?.();
    const time = results.getResponseTime();
    const seconds = time ? ` in ${time / 1000} s` : "";
    if (mode === "update") {
      // An answer that a view can draw (e.g. Virtuoso's JSON with a row per statement) is shown as usual
      if (body && results.getType() && (results.getBindings() || results.getStatements())) return;
      return { kind: "updateDone", text: `Update done${seconds}`, detail: textOfAnswer(body) };
    }
    if (!body) {
      return mode === "query"
        ? { kind: "emptyAnswer", text: `The endpoint answered${seconds}, without content.` }
        : { kind: "updateDone", text: `Done${seconds}: the endpoint answered without content.` };
    }
    if (isWebPage(results.getContentType(), body)) {
      return {
        kind: "webPage",
        text: "This address returned a web page, not SPARQL results. Check the endpoint URL.",
        detail: "Open the Response view to see the page source.",
      };
    }
  }
  /**
   * Show a message in place of a view: an answer without rows, a done update, a web page.
   * That is not a failure of the selected view, so it stays selected and draws the next answer it can show.
   */
  private drawNotice(notice: AnswerNotice) {
    if (this.drawnPlugin) this.plugins[this.drawnPlugin].destroy?.();
    this.drawnPlugin = undefined;
    this.emptyFallbackElement();
    this.emptyPluginToolbar();
    while (this.pluginControls.firstChild) this.pluginControls.firstChild.remove();
    const messageEl = document.createElement("p");
    addClass(messageEl, notice.kind === "noRows" ? "yasr_noRows" : "yasr_notice");
    messageEl.setAttribute("role", "status");
    messageEl.dataset.notice = notice.kind;
    messageEl.textContent = notice.text;
    const children: HTMLElement[] = [messageEl];
    if (notice.detail) {
      const detailEl = document.createElement(notice.kind === "updateDone" ? "pre" : "p");
      addClass(detailEl, "yasr_noticeDetail");
      detailEl.textContent = notice.detail;
      children.push(detailEl);
    }
    this.resultsEl.replaceChildren(...children);
    this.downloadMenu?.update();
    // No view draws this answer, so none is marked as unable to: each stays selectable for the next answer
    this.updatePluginSelectors(Object.keys(this.plugins));
  }
  //just an alias for `draw`. That way, we've got a consistent api with yasqe
  public refresh() {
    this.draw();
  }
  public destroy() {
    this.describePanel?.destroy();
    this.downloadMenu?.destroy();
    if (this.drawnPlugin) this.plugins[this.drawnPlugin]?.destroy?.();
    this.removeAllListeners();
    this.rootEl.remove();
  }

  /**
   * The toolbar slot for the drawn plugin: a full-width `div.yasr_pluginToolbar`
   * directly under the yasr header. yasr empties it before every plugin `draw()`
   * and hides it while it is empty, so plugins that don't use it change nothing.
   * Style controls inside it with the shared classes `yasr_toolbarButton`,
   * `yasr_toolbarSelect`, `yasr_toolbarSearch`, `yasr_toolbarGroup` and `yasr_toolbarSpacer`.
   */
  public getPluginToolbar(): HTMLDivElement {
    return this.pluginToolbarEl;
  }

  private emptyPluginToolbar() {
    while (this.pluginToolbarEl.firstChild) this.pluginToolbarEl.firstChild.remove();
  }

  private updatePluginToolbarLabel(pluginName: string) {
    const label = this.plugins[pluginName]?.label || pluginName;
    this.pluginToolbarEl.setAttribute("aria-label", `${label} view options`);
  }

  /**
   * Show a resource in the shared describe panel: a side panel with the triples
   * in which `iri` is the subject (`direction: "outgoing"`, default) or the
   * object (`"incoming"`), fetched through [[executeQuery]]. The panel has its
   * own back/forward history; `newHistory: false` adds to it instead of starting
   * a new one. `source` names the calling view ("Opened from Map").
   *
   * Resolves once the triples are shown (or the request failed or was superseded).
   * Emits "describe" (yasr, iri, direction) each time a resource is shown.
   */
  /**
   * Hand a question to the AI assistant of the host (see `hostApi.assistant`). Returns false when no
   * assistant is available, so a plugin can hide its AI button.
   */
  public askAssistant(request: AssistantRequest): boolean {
    const ask = this.config.assistant?.ask;
    if (!ask) return false;
    ask(request);
    return true;
  }

  public describe(iri: string, options?: DescribeOptions): Promise<void> {
    if (!this.describePanel) this.describePanel = new DescribePanel(this);
    return this.describePanel.describe(iri, options);
  }

  /** Close the shared describe panel (no-op when it is closed). */
  public closeDescribe(): void {
    this.describePanel?.close();
  }

  /** Whether the shared describe panel is open. */
  public isDescribeOpen(): boolean {
    return !!this.describePanel?.isOpen();
  }

  getPrefixes(): Prefixes {
    if (this.config.prefixes) {
      if (typeof this.config.prefixes === "function") {
        return this.config.prefixes(this);
      } else {
        return this.config.prefixes;
      }
    }
    return {};
  }
  public selectPlugin(plugin: string) {
    plugin = this.canonicalPluginName(plugin);
    if (this.selectedPlugin === plugin) {
      // Don't re-render when selecting the same plugin. Also see #1893
      return;
    }
    if (this.config.plugins[plugin]) {
      this.selectedPlugin = plugin;
    } else {
      console.warn(`Plugin ${plugin} does not exist.`);
      this.selectedPlugin = this.config.defaultPlugin;
    }
    this.storeConfig();
    this.emit("change", this);
    this.updatePluginSelectors();
    this.draw();
  }

  /**
   * Select the plugin that a `#defaultView:<name>` comment in `query` asks for, without
   * drawing: call it before [[setResponse]] so the next draw uses that plugin. When the
   * plugin can't render the results, yasr falls back as usual.
   *
   * @returns the selected plugin name, or `undefined` when the query names no known view.
   */
  public selectPluginFromQuery(query: string | undefined): string | undefined {
    const view = getDefaultViewFromQuery(query);
    if (!view) return undefined;
    const pluginName = resolveViewToPlugin(view, this.plugins);
    if (!pluginName) {
      console.warn(`Query asks for view "${view}", but no matching plugin is registered in yasr.`);
      return undefined;
    }
    if (this.selectedPlugin !== pluginName) {
      this.selectedPlugin = pluginName;
      this.storeConfig();
      this.emit("change", this);
      this.updatePluginSelectors();
    }
    return pluginName;
  }
  private pluginSelectorsEl!: HTMLUListElement;
  drawPluginSelectors() {
    this.pluginSelectorsEl = document.createElement("ul");
    this.pluginSelectorsEl.className = "yasr_btnGroup";
    this.pluginSelectorsEl.setAttribute("role", "tablist");
    this.pluginSelectorsEl.setAttribute("aria-label", "Result views");
    const pluginOrder = this.config.pluginOrder;
    Object.keys(this.config.plugins)
      .sort()
      .forEach((plugin) => {
        if (pluginOrder.indexOf(plugin) === -1) pluginOrder.push(plugin);
      });
    for (const pluginName of pluginOrder) {
      if (!this.config.plugins[pluginName] || !this.config.plugins[pluginName].enabled) {
        continue;
      }
      const plugin = this.plugins[pluginName];

      if (!plugin) continue; //plugin not loaded
      if (plugin.hideFromSelection) continue;
      const name = plugin.label || pluginName;
      const button = document.createElement("button");
      addClass(button, "yasr_btn", "select_" + pluginName);
      button.title = name;
      button.type = "button";
      button.setAttribute("aria-label", `Shows ${name} view`);
      button.setAttribute("role", "tab");
      if (plugin.getIcon) {
        const icon = plugin.getIcon();
        if (icon) {
          // icon.className = '';
          addClass(icon, "plugin_icon");
          button.appendChild(icon);
        }
      }
      const nameEl = document.createElement("span");
      nameEl.textContent = name;
      button.appendChild(nameEl);
      button.addEventListener("click", () => {
        // A view that can't show the current result is not selected (its title says why)
        if (button.getAttribute("aria-disabled") === "true") return;
        this.selectPlugin(pluginName);
      });
      const li = document.createElement("li");
      li.setAttribute("role", "presentation");
      li.appendChild(button);
      this.pluginSelectorsEl.appendChild(li);
    }

    if (this.pluginSelectorsEl.children.length >= 1) this.headerEl.appendChild(this.pluginSelectorsEl);
    this.updatePluginSelectors();
  }
  private fillFallbackBox(fallbackElement?: string) {
    this.emptyFallbackElement();

    // Do not show fallback render warnings for plugins without a selector.
    if (this.plugins[fallbackElement || this.drawnPlugin || ""]?.hideFromSelection) return;

    const selectedPlugin = this.getSelectedPlugin();
    const fallbackPluginLabel =
      this.plugins[fallbackElement || this.drawnPlugin || ""]?.label || fallbackElement || this.drawnPlugin;
    const selectedPluginLabel = selectedPlugin?.label || this.getSelectedPluginName();

    const textElement = document.createElement("p");
    textElement.setAttribute("role", "status");
    textElement.append(`${selectedPluginLabel} can't show this result, so it is shown in ${fallbackPluginLabel}.`);
    if (selectedPlugin?.helpReference) {
      const linkElement = document.createElement("a");
      linkElement.textContent = `${selectedPluginLabel} documentation`;
      linkElement.href = selectedPlugin.helpReference;
      linkElement.rel = "noopener noreferrer";
      linkElement.target = "_blank";
      textElement.append(" See the ", linkElement, " for what it needs.");
    }

    this.fallbackInfoEl.appendChild(textElement);
  }
  private drawPluginElement() {
    const spaceElement = document.createElement("div");
    addClass(spaceElement, "space_element");
    this.headerEl.appendChild(spaceElement);
    this.pluginControls = document.createElement("div");
    this.pluginControls.setAttribute("id", "yasr_plugin_control");
    addClass(this.pluginControls, "yasr_plugin_control");
    this.pluginControls.setAttribute("aria-controls", this.resultsEl.id);
    this.headerEl.appendChild(this.pluginControls);
  }

  private drawHeader() {
    this.drawPluginSelectors();
    this.drawResponseInfo();
    this.drawPluginElement();
    this.drawHistoryButtons();
    this.drawDownloadIcon();
    this.drawFullscreenButton();
    if (this.loadingEl) {
      this.headerEl.appendChild(this.loadingEl);
    }
    this.drawDocumentationButton();
  }

  private drawHistoryButtons() {
    // Guard: only create buttons once
    if (this.historyBackBtn && this.historyForwardBtn) return;

    const createBtn = (ariaLabel: string, iconName: IconName, title: string): HTMLButtonElement => {
      const btn = document.createElement("button");
      addClass(btn, "yasr_btn", "yasr_btn_history", "btn_icon");
      btn.setAttribute("aria-label", ariaLabel);
      btn.title = title;
      btn.disabled = true;
      btn.appendChild(icon(iconName));
      return btn;
    };

    this.historyBackBtn = createBtn("Previous result", "chevron-left", "Previous result");
    this.historyBackBtn.addEventListener("click", () => this.navigateHistory(-1));

    this.historyForwardBtn = createBtn("Next result", "chevron-right", "Next result");
    this.historyForwardBtn.addEventListener("click", () => this.navigateHistory(1));

    this.headerEl.appendChild(this.historyBackBtn);
    this.headerEl.appendChild(this.historyForwardBtn);
  }

  private updateHistoryButtons() {
    if (!this.historyBackBtn || !this.historyForwardBtn) return;
    this.historyBackBtn.disabled = this.historyIndex <= 0;
    this.historyForwardBtn.disabled = this.historyIndex >= this.resultHistory.length - 1;
  }

  private navigateHistory(direction: -1 | 1) {
    const newIndex = this.historyIndex + direction;
    if (newIndex < 0 || newIndex >= this.resultHistory.length) return;
    this.historyIndex = newIndex;
    const entry = this.resultHistory[this.historyIndex];
    this.results = new Parser(entry.data, entry.duration);
    this.draw();
    this.updateHistoryButtons();
  }
  private downloadMenu: DownloadMenu | undefined;
  private drawDownloadIcon() {
    this.downloadMenu = new DownloadMenu({
      getResults: () => this.results,
      getDrawnPlugin: () => {
        // Without rows no plugin is drawn: offer the response as received
        const name =
          this.drawnPlugin || (this.hasNoRows() || this.getAnswerNotice()?.kind === "webPage" ? "response" : undefined);
        const plugin = name ? this.plugins[name] : undefined;
        if (!name || !plugin) return undefined;
        return { plugin, name, label: plugin.label || name };
      },
      getPrefixes: () => this.getPrefixes(),
      getFileName: () => this.config.getDownloadFileName?.(),
    });
    this.headerEl.appendChild(this.downloadMenu.el);
  }
  /**
   * A results pane that scrolls but holds nothing the keyboard can reach (a chart taller than the pane) takes the
   * focus itself, so it can be scrolled with the arrow keys
   */
  private updateResultsScrollFocus() {
    const el = this.resultsEl;
    const scrolls = el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
    const tabbable = el.querySelector(
      'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    if (scrolls && !tabbable) {
      el.tabIndex = 0;
      el.setAttribute("role", "region");
      el.setAttribute("aria-label", "Results");
    } else if (el.getAttribute("role") === "region") {
      el.removeAttribute("tabindex");
      el.removeAttribute("role");
      el.removeAttribute("aria-label");
    }
  }
  private dataElement!: HTMLDivElement;
  private drawResponseInfo() {
    this.dataElement = document.createElement("div");
    addClass(this.dataElement, "yasr_response_chip");
    // "6 results in 0.02 seconds" is announced after a run, while the focus stays in the editor
    this.dataElement.setAttribute("role", "status");
    this.headerEl.appendChild(this.dataElement);
    this.updateResponseInfo();
  }
  private updateResponseInfo() {
    let innerText = "";
    if (this.results) {
      removeClass(this.dataElement, "empty");
      const bindings = this.results.getBindings();
      if (bindings) {
        innerText += `${bindings.length} result${bindings.length === 1 ? "" : "s"}`; // Set amount of results
      }
      const responseTime = this.results.getResponseTime();
      if (responseTime) {
        if (!innerText) innerText = "Response";
        const time = responseTime / 1000;
        innerText += ` in ${time} second${time === 1 ? "" : "s"}`;
      }
    } else {
      addClass(this.dataElement, "empty");
    }
    this.dataElement.innerText = innerText;
  }
  private updateHelpButton() {
    const selectedPlugin = this.getSelectedPlugin();
    if (selectedPlugin?.helpReference) {
      const titleLabel = `View documentation of ${selectedPlugin.label || this.getSelectedPluginName()}`;
      this.documentationLink.href = selectedPlugin.helpReference;
      this.documentationLink.title = titleLabel;
      this.documentationLink.setAttribute("aria-label", titleLabel);
      removeClass(this.documentationLink, "disabled");
    } else {
      addClass(this.documentationLink, "disabled");
      this.documentationLink.title =
        "This plugin doesn't have a help reference yet. Please contact the maintainer to fix this";
    }
  }
  updateExportHeaders() {
    if (this.downloadMenu && this.drawnPlugin) this.downloadMenu.update();
  }

  private drawFullscreenButton() {
    this.fullscreenBtn = document.createElement("button");
    addClass(this.fullscreenBtn, "yasr_btn", "yasr_fullscreenButton", "btn_icon");
    this.fullscreenBtn.setAttribute("aria-label", "Toggle fullscreen");
    this.fullscreenBtn.setAttribute("tabindex", "0");
    this.fullscreenBtn.setAttribute("role", "button");

    const fullscreenIcon = icon("maximize");
    fullscreenIcon.classList.add("fullscreenIcon");
    this.fullscreenBtn.appendChild(fullscreenIcon);

    const fullscreenExitIcon = icon("minimize");
    fullscreenExitIcon.classList.add("fullscreenExitIcon");
    this.fullscreenBtn.appendChild(fullscreenExitIcon);

    this.fullscreenBtn.title = "Toggle fullscreen (F10)";
    this.fullscreenBtn.addEventListener("click", () => {
      this.toggleFullscreen();
    });
    this.fullscreenBtn.addEventListener("keydown", (event) => {
      if (event.code === "Space" || event.code === "Enter") {
        this.toggleFullscreen();
      }
    });

    this.headerEl.appendChild(this.fullscreenBtn);
  }

  public toggleFullscreen() {
    this.isFullscreen = !this.isFullscreen;
    if (this.isFullscreen) {
      addClass(this.rootEl, "fullscreen");
      if (this.fullscreenBtn) this.fullscreenBtn.title = "Exit fullscreen (F10)";
    } else {
      removeClass(this.rootEl, "fullscreen");
      if (this.fullscreenBtn) this.fullscreenBtn.title = "Toggle fullscreen (F10)";
    }
    this.emit("fullscreenChange", this.isFullscreen);
  }

  public getIsFullscreen() {
    return this.isFullscreen;
  }

  private createLoadingElement() {
    this.loadingEl = document.createElement("div");
    this.loadingEl.className = "yasr_loading_indicator";
    this.loadingEl.title = "Executing query...";
    this.loadingEl.innerHTML = `<div class="yasr_loading_spinner"></div>`;
    this.loadingEl.style.display = "none";
    // Will be appended to header in drawHeader
  }

  public showLoading() {
    this.isLoading = true;
    if (this.loadingEl) {
      this.loadingEl.style.display = "flex";
    }
  }

  public hideLoading() {
    this.isLoading = false;
    if (this.loadingEl) {
      this.loadingEl.style.display = "none";
    }
  }

  private documentationLink!: HTMLAnchorElement;
  private drawDocumentationButton() {
    this.documentationLink = document.createElement("a");
    addClass(this.documentationLink, "yasr_btn", "yasr_external_ref_btn", "btn_icon");
    this.documentationLink.appendChild(icon("circle-help"));
    this.documentationLink.href = "https://matgui-doc.matdata.eu/docs/user-guide";
    this.documentationLink.target = "_blank";
    this.documentationLink.rel = "noopener noreferrer";
    this.headerEl.appendChild(this.documentationLink); // We can do this as long as the help-element is the last item in the row
  }
  /**
   * Download the result the way the Download button does: for a graph result in the remembered format, otherwise
   * with the drawn plugin's download. Pass a format to choose it, e.g. `"jsonld"` or `"original"`.
   */
  download(format?: DownloadChoice) {
    if ((!this.drawnPlugin && !this.hasNoRows()) || !this.downloadMenu) return;
    if (format) this.downloadMenu.download(format, false);
    else this.downloadMenu.downloadDefault();
  }

  /** The browser storage is full: keep working without persisting, rather than deleting what was saved */
  public handleLocalStorageQuotaFull(_e: any) {
    console.warn("Local storage quota exceeded: the results view settings were not saved");
  }

  public getResponseFromStorage() {
    if (this.config.maxPersistentResponseSize <= 0) {
      const storageId = this.getStorageId(this.config.persistenceLabelResponse);
      if (storageId) this.storage.remove(storageId);
      return;
    }
    const storageId = this.getStorageId(this.config.persistenceLabelResponse);
    if (storageId) {
      return this.storage.get(storageId);
    }
  }
  public getPersistentConfig(): PersistentConfig {
    return {
      selectedPlugin: this.getSelectedPluginName(),
      pluginsConfig: mapValues(this.config.plugins, (plugin) => plugin.dynamicConfig),
    };
  }
  //This doesnt store the plugin complete config. Only those configs we want persisted
  public storePluginConfig(pluginName: string, conf: any) {
    this.config.plugins[pluginName].dynamicConfig = conf;
    this.storeConfig();
    this.emit("change", this);
  }
  private storeConfig() {
    const storageId = this.getStorageId(this.config.persistenceLabelConfig);
    if (storageId) {
      this.storage.set(
        storageId,
        this.getPersistentConfig(),
        this.config.persistencyExpire,
        this.handleLocalStorageQuotaFull,
      );
    }
  }
  private storeResponse() {
    const storageId = this.getStorageId(this.config.persistenceLabelResponse);
    if (storageId && this.config.maxPersistentResponseSize <= 0) {
      this.storage.remove(storageId);
      return;
    }
    if (storageId && this.results) {
      const storeObj = this.results.getAsStoreObject(this.config.maxPersistentResponseSize);
      if (storeObj && !storeObj.error) {
        this.storage.set(storageId, storeObj, this.config.persistencyExpire, () => {
          // Too large to keep: drop the previous stored response too, so it isn't shown for this query
          console.warn("Local storage quota exceeded: the query response was not saved");
          this.storage.remove(storageId);
        });
      } else {
        //remove old string;
        this.storage.remove(storageId);
      }
    }
  }
  public setResponse(data: any, duration?: number) {
    if (!data) return;
    this.hideLoading();
    this.results = new Parser(data, duration);

    // Truncate any forward history and push new entry
    this.resultHistory = this.resultHistory.slice(0, this.historyIndex + 1);
    this.resultHistory.push({ data, duration });
    // Cap history to avoid unbounded memory growth
    if (this.resultHistory.length > Yasr.MAX_HISTORY_SIZE) {
      this.resultHistory = this.resultHistory.slice(this.resultHistory.length - Yasr.MAX_HISTORY_SIZE);
    }
    this.historyIndex = this.resultHistory.length - 1;

    this.draw();
    this.updateHistoryButtons();

    this.storeResponse();
  }

  /**
   * Execute a background SPARQL query from within a plugin.
   *
   * This delegates to the `executeQuery` callback supplied in the Yasr
   * configuration (typically wired up by the Matgui `Tab`).  The raw
   * response is returned so the calling plugin can process it without
   * replacing the current result display.
   *
   * @param query    The SPARQL query string to execute.
   * @param options  Optional execution options (e.g. a custom Accept header).
   * @returns A Promise that resolves to the raw query response.
   */
  public executeQuery(query: string, options?: PluginQueryOptions): Promise<any> {
    if (this.config.executeQuery) {
      return this.config.executeQuery(query, options);
    }
    return Promise.reject(new Error("No executeQuery handler configured on this Yasr instance"));
  }

  private initializePlugins() {
    for (const plugin in this.config.plugins) {
      if (!this.config.plugins[plugin]) continue; //falsy value, so assuming it should be disabled
      if (Yasr.plugins[plugin]) {
        this.plugins[plugin] = new (<any>Yasr.plugins[plugin])(this);
      } else {
        console.warn("Wanted to initialize plugin " + plugin + " but could not find a matching registered plugin");
      }
    }
  }

  static defaults: Config = getDefaults();
  static plugins: { [key: string]: PluginConstructor } = {};
  static registerPlugin(name: string, plugin: PluginConstructor, enable = true) {
    Yasr.plugins[name] = plugin;
    if (enable) {
      Yasr.defaults.plugins[name] = { enabled: true };
    } else {
      Yasr.defaults.plugins[name] = { enabled: false };
    }
  }
  /**
   * Collection of Promises to load external scripts used by Yasr Plugins
   * That way, the plugins wont load similar scripts simultaneously
   */
  static Dependencies: { [name: string]: Promise<any> } = {};
  static storageNamespace = "triply";
  static clearStorage() {
    const storage = new YStorage(Yasr.storageNamespace);
    storage.removeNamespace();
  }
}

export type Prefixes = { [prefixLabel: string]: string };

/**
 * Options for executing a background query from a plugin.
 */
export interface PluginQueryOptions {
  /** Optional custom Accept header for the request (e.g. "text/turtle"). */
  acceptHeader?: string;
  /** Optional abort signal for cancelling in-flight background queries. */
  signal?: AbortSignal;
  /** Extra request parameters sent next to the query, e.g. `{ explain: "details" }` (host API 2). */
  extraArgs?: { [name: string]: string | string[] };
  /** Send the request to this URL instead of the tab's endpoint, with the tab's settings (host API 2). */
  endpoint?: string;
}

export interface PluginConfig {
  dynamicConfig?: any;
  staticConfig?: any;
  enabled?: boolean;
  /** Plugins read their own options here too, e.g. `plugins: { Geo: { defaultColor: "#ff5722" } }` */
  [option: string]: any;
}
export interface Config {
  persistenceId: ((yasr: Yasr) => string) | string | null;
  persistenceLabelResponse: string;
  persistenceLabelConfig: string;
  maxPersistentResponseSize: number;
  persistencyExpire: number;
  getPlainQueryLinkToEndpoint: (() => string | undefined) | undefined;
  getDownloadFileName?: () => string | undefined;
  /**
   * Optional: whether the query that produced the shown answer is a query or an update. MatGUI sets it, so
   * an update answered without content says "Update done" instead of an empty view.
   */
  getQueryMode?: () => "query" | "update" | undefined;
  plugins: { [pluginName: string]: PluginConfig };
  /** Options of plugins that read them from here, keyed by the name the plugin is registered under (e.g. `Table`) */
  pluginsOptions?: { [pluginName: string]: any };
  pluginOrder: string[];
  defaultPlugin: string;

  prefixes: Prefixes | ((yasr: Yasr) => Prefixes);

  /**
   * Custom renderers for errors.
   * Allow multiple to be able to add new custom renderers without having to
   * overwrite or explicitly call previously added or default ones.
   */
  errorRenderers?: ((error: Parser.ErrorSummary) => Promise<HTMLElement | undefined>)[];

  /**
   * Optional callback that allows plugins to execute a background SPARQL query.
   * When set (e.g. by the Matgui Tab), plugins can call `yasr.executeQuery(queryString)`
   * to run an arbitrary query and receive the raw response, independently of the
   * main query editor.
   *
   * @param query  The SPARQL query string to execute.
   * @param options  Optional execution options (e.g. a custom Accept header).
   * @returns A Promise that resolves to the raw query response.
   */
  executeQuery?: (query: string, options?: PluginQueryOptions) => Promise<any>;

  /**
   * Optional hook to open a SPARQL query in a new query tab. MatGUI sets it so
   * the describe panel can offer "Open as query"; the button is hidden when unset.
   */
  openQueryInNewTab?: (query: string) => void;

  /**
   * Optional AI assistant of the host. MatGUI sets it unless AI support is switched off: the error view then
   * offers "Fix with AI" / "Copy for AI", and plugins can use [[Yasr.askAssistant]].
   */
  assistant?: AssistantHooks;
}

export function registerPlugin(name: string, plugin: PluginConstructor, enable = true) {
  Yasr.plugins[name] = plugin;
  if (enable) {
    Yasr.defaults.plugins[name] = { enabled: true };
  } else {
    Yasr.defaults.plugins[name] = { enabled: false };
  }
}

import * as YasrPluginBoolean from "./plugins/boolean";
import * as YasrPluginResponse from "./plugins/response";
import * as YasrPluginError from "./plugins/error";

Yasr.registerPlugin("boolean", YasrPluginBoolean.default as any);
Yasr.registerPlugin("response", YasrPluginResponse.default as any);
Yasr.registerPlugin("error", YasrPluginError.default as any);

export type { Plugin, PluginConstructor, DownloadInfo } from "./plugins";
export type { DescribeOptions } from "./describe/DescribePanel";
export type { DescribeDirection } from "./describe/resourceQuery";
export { buildSubjectOfQuery, buildObjectOfQuery } from "./plugins/response/uriUtils";

export default Yasr;
