import { EventEmitter } from "events";
import { merge, find, isEqual } from "lodash-es";
import initializeDefaults from "./defaults";
import PersistentConfig from "./PersistentConfig";
import { default as Tab, PersistedJson as PersistedTabJson } from "./Tab";

import { EndpointSelectConfig, CatalogueItem } from "./endpointSelect";
import * as shareLink from "./linkUtils";
import TabElements from "./TabElements";
import { default as Yasqe, PartialConfig as YasqeConfig, RequestConfig } from "@matdata/yasqe";
import { default as Yasr, Config as YasrConfig } from "@matdata/yasr";
import { addClass, removeClass, ensureWebStorage } from "@matdata/yasgui-utils";
import ChartPlugin from "@matdata/yasgui-chart-plugin";
import ExplainPlugin from "@matdata/yasgui-explain-plugin";
import GeoPlugin from "@matdata/yasgui-geo-plugin";
import GraphPlugin from "@matdata/yasgui-graph-plugin";
import TablePlugin from "@matdata/yasgui-table-plugin";
import { moveTabIdToFront, removeTabId } from "./tabNavigationHistory";
import * as dialogs from "./dialogs";
import { setDialogHost, showAlert, showConfirm, showToast } from "./dialogs";
import HttpWorkspaceBackend from "./queryManagement/backends/HttpWorkspaceBackend";
import { asWorkspaceBackendError } from "./queryManagement/backends/errors";
import {
  findWebWorkspace,
  getWorkspaceUrlFromLink,
  removeWorkspaceParamFromLink,
} from "./queryManagement/workspaceLink";
import "@matdata/yasgui-chart-plugin/dist/yasgui-chart-plugin.min.css";
import "@matdata/yasgui-explain-plugin/dist/yasgui-explain-plugin.min.css";
import "@matdata/yasgui-graph-plugin/dist/yasgui-graph-plugin.min.css";
import "@matdata/yasgui-table-plugin/dist/yasgui-table-plugin.min.css";
import { ThemeManager, Theme } from "./ThemeManager";
import QueryBrowser from "./queryManagement/QueryBrowser";
import EndpointDescribePanel, { EndpointDescribeConfig } from "./endpointDescribe/EndpointDescribePanel";
import SparqlAnythingSupport from "./sparqlAnything/SparqlAnythingSupport";
import SidePanel from "./sidePanel/SidePanel";
import CommandPalette from "./CommandPalette";
import HelpMenu from "./HelpMenu";
import QuickStart from "./QuickStart";
import WhatsNew from "./whatsNew/WhatsNew";
import AiAssistant from "./ai/AiAssistant";
import type { AiConfig } from "./ai/types";
import "./index.scss";
import "./themes.scss";
import "./github-dark-theme.scss";
import "./editor-themes.scss";
import "../../yasr/src/scss/global.scss";
import "@matdata/yasgui-geo-plugin/dist/yasgui-compat.css";

// Register plugins to Yasr
// The Table and Graph plugins bring their own declarations of the plugin types, which differ from Yasr's
Yasr.registerPlugin("Table", TablePlugin as any);
Yasr.registerPlugin("Geo", GeoPlugin);
Yasr.registerPlugin("Graph", GraphPlugin as any);
Yasr.registerPlugin("Chart", ChartPlugin);
Yasr.registerPlugin("Explain", ExplainPlugin);
if (typeof window !== "undefined") {
  //We're storing yasqe and yasr as a member of Yasgui, but _also_ in the window
  //That way, we dont have to tweak e.g. pro plugins to register themselves to both
  //Yasgui.Yasr _and_ Yasr.
  if (Yasqe) (window as any).Yasqe = Yasqe;
  if (Yasr) (window as any).Yasr = Yasr;
}
export type YasguiRequestConfig = Omit<RequestConfig<Yasgui>, "adjustQueryBeforeRequest"> & {
  adjustQueryBeforeRequest: RequestConfig<Yasqe>["adjustQueryBeforeRequest"];
};
export interface EndpointButton {
  endpoint: string;
  label: string;
}

export interface EndpointConfig {
  endpoint: string;
  label?: string; // Optional label for the endpoint
  showAsButton?: boolean; // Whether to show as a quick-switch button (requires label)
  authentication?:
    | {
        type: "basic";
        username: string;
        password: string;
      }
    | {
        type: "bearer";
        token: string;
      }
    | {
        type: "apiKey";
        headerName: string;
        apiKey: string;
      }
    | {
        type: "oauth2";
        clientId: string;
        authorizationEndpoint: string;
        tokenEndpoint: string;
        redirectUri?: string;
        scope?: string;
        accessToken?: string;
        idToken?: string; // ID token for OIDC/Azure AD authentication
        refreshToken?: string;
        tokenExpiry?: number; // Unix timestamp in milliseconds
      };
}
export interface Config<EndpointObject extends CatalogueItem = CatalogueItem> {
  /**
   * Autofocus yasqe on load or tab switch
   */
  autofocus: boolean;
  endpointInfo: ((tab?: Tab) => Element) | undefined;
  copyEndpointOnNewTab: boolean;
  tabName: string;
  endpointCatalogueOptions: EndpointSelectConfig<EndpointObject>;
  endpointButtons?: EndpointButton[];
  //The function allows us to modify the config before we pass it on to a tab
  populateFromUrl: boolean | ((configFromUrl: PersistedTabJson) => PersistedTabJson);
  /**
   * Whether a query opened from a share link runs on load (default: "safe").
   * "safe": runs, unless the request would carry saved credentials (auth headers or cookies) or the query is
   * invalid; then the user is asked to review it first. "always": runs unless it is an update. "never": loads
   * the query without running it. Update queries never run from a link.
   */
  autoRunSharedQueries?: shareLink.AutoRunSharedQueries;
  autoAddOnInit: boolean;
  persistenceId: ((yasr: Yasgui) => string) | string | null;
  persistenceLabelConfig: string;
  persistenceLabelResponse: string;
  persistencyExpire: number;
  yasqe: Partial<YasqeConfig>;
  yasr: YasrConfig;
  requestConfig: YasguiRequestConfig;
  /**
   * Other endpoints that may receive the credentials of `requestConfig` (basicAuth, bearerAuth, apiKeyAuth,
   * oauth2Auth and headers). By default they are only sent to `requestConfig.endpoint`.
   */
  credentialEndpoints?: string[];
  /**
   * Headers for the requests of a workspace in a SPARQL endpoint (saved queries), for example the key of the
   * page's signed-in user. Called for every request with the address it goes to; return nothing for an address
   * that must not receive them. The headers are not stored, and a request that has them does not follow
   * redirects. Not used for an endpoint that the user stored an authentication for.
   */
  workspaceHeaders?: (
    endpoint: string,
  ) => { [name: string]: string } | undefined | Promise<{ [name: string]: string } | undefined>;
  contextMenuContainer: HTMLElement | undefined;
  theme?: Theme;
  showThemeToggle?: boolean;
  /** Show the MatGUI glyph and name at the start of the top bar (default: true) */
  showBrand?: boolean;
  /**
   * Search box for saved queries, commands and settings in the top bar, also opened with Ctrl+K / ⌘K
   * (default: true)
   */
  showCommandPalette?: boolean;
  /**
   * "How MatGUI works": a short tour of five pages, in the help menu of the top bar (default: true).
   * Set to false to leave it out.
   */
  showQuickStart?: boolean;
  /**
   * Open the quick start tour the first time someone uses MatGUI in this browser (default: true). Only applies
   * when `showQuickStart` is on. The dismissal is remembered in local storage.
   */
  quickStartOnFirstVisit?: boolean;
  /**
   * Layout orientation: 'vertical' (default) or 'horizontal' (side-by-side)
   * 'vertical': YASQE on top, YASR below
   * 'horizontal': YASQE on left, YASR on right
   */
  orientation?: "vertical" | "horizontal";
  /**
   * Open new tabs with the query editor hidden, so only the results show (default: false). Users can
   * show the query with the "Show query" button. Share links can also set this with `hideQuery=true`.
   */
  hideQuery?: boolean;
  /**
   * Show the code snippets bar above the editor in all tabs (global setting).
   * Off by default: the snippets are available from the Insert menu of the query bar.
   */
  showSnippetsBar?: boolean;
  /**
   * Documentation link in the menu of the help button in the top bar. Set to false to leave it out (the button
   * hides when its menu has no other entries, such as the quick start tour or what's new).
   */
  helpUrl?: string | false;
  /**
   * Show "What's new" in the help menu, with a dot on the help button after an update (default: true)
   */
  showWhatsNew?: boolean;
  /**
   * Show the label, description and type of an IRI when hovering it in the query editor, fetched from the
   * endpoint of the tab (default: true). Users can switch it off in the editor settings.
   */
  iriHover?: boolean;
  /**
   * Look up vocabulary terms in LOV (Linked Open Vocabularies) when the endpoint doesn't describe them
   * (default: true)
   */
  iriHoverLovFallback?: boolean;
  /**
   * "Describe endpoint" panel: service description, VoID and overview queries of the current endpoint
   */
  endpointDescribe: EndpointDescribeConfig;
  /**
   * AI assistant: natural language to SPARQL, explaining and fixing queries, explaining results. Talks to an
   * OpenAI-compatible API with the user's own key, or to a proxy of the embedding site (`ai.proxy`). Set
   * `ai: { enabled: false }` to remove it, including "Copy for AI".
   */
  ai: Partial<AiConfig>;
  /**
   * Help with SPARQL Anything queries (default: true): a chip on each `SERVICE <x-sparql-anything:...>` block
   * loads the structure of its source from the endpoint, for autocompletion, a "Source" view in the side panel
   * with a preview and a query builder. Inactive for queries without such a block.
   */
  sparqlAnything?: boolean;
}
export type PartialConfig = {
  [P in keyof Config]?: Config[P] extends object ? Partial<Config[P]> : Config[P];
};

export type TabJson = PersistedTabJson;

export interface Yasgui {
  on(event: string | symbol, listener: (...args: any[]) => void): this;

  on(event: "tabSelect", listener: (instance: Yasgui, newTabId: string) => void): this;
  emit(event: "tabSelect", instance: Yasgui, newTabId: string): boolean;
  on(event: "tabClose", listener: (instance: Yasgui, tab: Tab) => void): this;
  emit(event: "tabClose", instance: Yasgui, tab: Tab): boolean;
  on(event: "query", listener: (instance: Yasgui, tab: Tab) => void): this;
  emit(event: "query", instance: Yasgui, tab: Tab): boolean;
  on(event: "queryBefore", listener: (instance: Yasgui, tab: Tab) => void): this;
  emit(event: "queryBefore", instance: Yasgui, tab: Tab): boolean;
  on(event: "queryAbort", listener: (instance: Yasgui, tab: Tab) => void): this;
  emit(event: "queryAbort", instance: Yasgui, tab: Tab): boolean;
  on(event: "queryResponse", listener: (instance: Yasgui, tab: Tab) => void): this;
  emit(event: "queryResponse", instance: Yasgui, tab: Tab): boolean;
  on(event: "tabChange", listener: (instance: Yasgui, tab: Tab) => void): this;
  emit(event: "tabChange", instance: Yasgui, tab: Tab): boolean;
  on(event: "tabAdd", listener: (instance: Yasgui, newTabId: string) => void): this;
  emit(event: "tabAdd", instance: Yasgui, newTabId: string): boolean;
  on(event: "tabOrderChanged", listener: (instance: Yasgui, tabList: string[]) => void): this;
  emit(event: "tabOrderChanged", instance: Yasgui, tabList: string[]): boolean;
  on(event: "fullscreen-enter", listener: (instance: Yasgui) => void): this;
  emit(event: "fullscreen-enter", instance: Yasgui): boolean;
  on(event: "fullscreen-leave", listener: (instance: Yasgui) => void): this;
  emit(event: "fullscreen-leave", instance: Yasgui): boolean;
  on(event: "endpointHistoryChange", listener: (instance: Yasgui, history: string[]) => void): this;
  emit(event: "endpointHistoryChange", instance: Yasgui, history: string[]): boolean;
  on(event: "autocompletionShown", listener: (instance: Yasgui, tab: Tab, widget: any) => void): this;
  emit(event: "autocompletionShown", instance: Yasgui, tab: Tab, widget: any): boolean;
  on(event: "autocompletionClose", listener: (instance: Yasgui, tab: Tab) => void): this;
  emit(event: "autocompletionClose", instance: Yasgui, tab: Tab): boolean;
}
export class Yasgui extends EventEmitter {
  public rootEl: HTMLDivElement;
  public tabElements: TabElements;
  public _tabs: { [tabId: string]: Tab } = {};
  public tabPanelsEl: HTMLDivElement;
  public config: Config;
  public persistentConfig: PersistentConfig;
  public themeManager: ThemeManager;
  public queryBrowser: QueryBrowser;
  public endpointDescribe: EndpointDescribePanel | undefined;
  /** Left side panel hosting the query browser (Queries) and the endpoint overview (Endpoint) */
  public sidePanel: SidePanel;
  /** Ctrl+K search for saved queries, commands and settings (unless `showCommandPalette` is false) */
  public commandPalette: CommandPalette | undefined;
  /** Menu of the help button in the top bar; add entries with `helpMenu.addItem()` */
  public helpMenu: HelpMenu;
  /** "How MatGUI works" tour, unless `showQuickStart` is false */
  public quickStart: QuickStart | undefined;
  /** What's new dialog (help menu and Ctrl+K search), unless `showWhatsNew` is false */
  public whatsNew: WhatsNew | undefined;
  /** AI assistant (the "AI" view of the side panel), unless `ai.enabled` is false */
  public aiAssistant: AiAssistant | undefined;
  /** SPARQL Anything support (the "Source" view of the side panel), unless `sparqlAnything` is false */
  public sparqlAnything: SparqlAnythingSupport | undefined;
  public mainEl: HTMLDivElement;
  private recentTabIds: string[] = [];
  private navigationSnapshot: string[] | null = null;
  private navigationCursor = 0;
  public static Tab = Tab;
  /** In-app alert, confirm and toast, in the MatGUI style, for plugins and embedding pages */
  public static dialogs = dialogs;
  constructor(parent: HTMLElement, config: PartialConfig = {}) {
    super();
    // Without storage (e.g. a sandboxed iframe) keep the state in memory instead of failing to start
    ensureWebStorage();
    this.rootEl = document.createElement("div");
    addClass(this.rootEl, "yasgui");
    parent.appendChild(this.rootEl);
    if (Yasgui.parentHasNoHeight(parent)) addClass(this.rootEl, "yasgui--contentHeight");
    setDialogHost(this.rootEl);
    Yasgui.instances.push(this);
    Yasgui.lastActiveInstance = this;
    // The instance the user works in last gets the page-wide shortcuts (Ctrl+K, Ctrl+B, F8, ...)
    this.rootEl.addEventListener("focusin", this.markActive);
    this.rootEl.addEventListener("pointerdown", this.markActive);

    this.config = merge({}, Yasgui.defaults, config);

    // Initialize theme manager. `theme` is the initial theme: a theme the user picked wins.
    this.themeManager = new ThemeManager(this.rootEl, this.config.theme);
    this.themeManager.listenToSystemTheme();
    this.persistentConfig = new PersistentConfig(this);
    this.warnOnSharedStorage();

    // Set persistentConfig reference in ThemeManager so it can access CodeMirror theme preference
    this.themeManager.setPersistentConfig(this.persistentConfig);

    // The snippets bar only shows when the embedder turns it on with `showSnippetsBar: true`; the snippets
    // are in the Insert menu and the Ctrl+K search. A value saved by the former settings checkbox is ignored.

    // Load persisted orientation if available
    const persistedOrientation = this.persistentConfig.getOrientation();
    if (persistedOrientation !== undefined) {
      this.config.orientation = persistedOrientation;
    }

    this.helpMenu = new HelpMenu(this);
    if (this.config.showQuickStart) this.quickStart = new QuickStart(this);
    if (this.config.showWhatsNew) this.whatsNew = new WhatsNew(this);
    this.tabElements = new TabElements(this);
    this.tabPanelsEl = document.createElement("div");
    addClass(this.tabPanelsEl, "yasgui-tabPanels");
    // Tab panels and the docked endpoint describe panel sit side by side
    this.mainEl = document.createElement("div");
    addClass(this.mainEl, "yasgui-main");
    this.sidePanel = new SidePanel(this);
    if (this.config.showCommandPalette) this.commandPalette = new CommandPalette(this);
    this.mainEl.appendChild(this.sidePanel.getElement());
    this.mainEl.appendChild(this.tabPanelsEl);
    // An unpinned side panel moves out of the way when the user starts writing a query
    this.tabPanelsEl.addEventListener("focusin", (event) => {
      const target = event.target as HTMLElement | null;
      if (target && target.closest && target.closest(".yasqe")) this.sidePanel.yieldToEditor();
    });

    this.queryBrowser = new QueryBrowser(this);
    this.queryBrowser.attachToSidePanel(this.sidePanel, this.sidePanel.addView("queries", "Queries", "fileText"));
    // Created before the tabs, so their results views get the assistant hooks
    if (this.config.ai?.enabled !== false) this.aiAssistant = new AiAssistant(this);
    // Also created before the tabs: their editors ask it for chips and autocompletion terms
    if (this.config.sparqlAnything !== false) this.sparqlAnything = new SparqlAnythingSupport(this);
    this.on("tabClose", (_yasgui, tab) => {
      this.removeTabFromRecentHistory(tab.getId());
    });

    this.rootEl.appendChild(this.tabElements.drawTabsList());
    this.rootEl.appendChild(this.mainEl);
    this.rootEl.appendChild(this.queryBrowser.getElement());
    let executeIdAfterInit: string | undefined;
    let optionsFromUrl: PersistedTabJson | undefined;
    // Read before the share link below, which clears the hash
    const workspaceFromLink = this.config.populateFromUrl ? this.takeWorkspaceUrlFromLink() : undefined;
    if (this.config.populateFromUrl) {
      optionsFromUrl = shareLink.getConfigFromUrl(Tab.getDefaults(this));
      if (optionsFromUrl) {
        const tabId = this.findTabIdForConfig(optionsFromUrl);
        if (tabId) {
          // when a config is already present,
          const persistentYasr = this.persistentConfig.getTab(tabId).yasr;
          const existingTab = this.persistentConfig.getTab(tabId);
          if (optionsFromUrl.queryHidden) existingTab.queryHidden = true;
          else delete existingTab.queryHidden;
          this.persistentConfig.getTab(tabId).yasr = {
            // Override the settings
            settings: optionsFromUrl.yasr.settings,
            // Keep the old response to save data/time
            response: persistentYasr.response,
          };
          this.persistentConfig.setActive(tabId);
          if (!persistentYasr.response) {
            //we did have a tab already open for this link, but there wasnt a response
            //probably, it's too large to put in local storage
            //so, lets make sure we execute the query
            executeIdAfterInit = tabId;
          }
        } else {
          this.persistentConfig.setTab(
            optionsFromUrl.id,
            typeof this.config.populateFromUrl === "function"
              ? this.config.populateFromUrl(optionsFromUrl)
              : optionsFromUrl,
          );
          executeIdAfterInit = optionsFromUrl.id;
        }
      }
    }
    const tabs = this.persistentConfig.getTabs();
    if (!tabs.length && this.config.autoAddOnInit) {
      const newTab = this.addTab(true);
      this.persistentConfig.setActive(newTab.getId());
      this.emit("tabChange", this, newTab);
      this.recordTabInRecentHistory(newTab.getId());
    } else {
      for (const tabId of tabs) {
        this._tabs[tabId] = new Tab(this, this.persistentConfig.getTab(tabId));
        this._registerTabListeners(this._tabs[tabId]);
        // this.tabs[tabId].on("close", tab => this.closeTabId(tab.getId()));
        this.tabElements.drawTab(tabId);
      }
      const activeTabId = this.persistentConfig.getActiveId();
      if (activeTabId) {
        this.markTabSelected(activeTabId);
        this.recordTabInRecentHistory(activeTabId);
        if (executeIdAfterInit && executeIdAfterInit === activeTabId) {
          this.runSharedQuery(this.getTab(activeTabId) as Tab);
        }
        // }
      }
    }
    if (this.config.endpointDescribe?.enabled) {
      // Registers itself as the "Endpoint" view of the side panel
      this.endpointDescribe = new EndpointDescribePanel(this);
    } else {
      this.sidePanel.restore();
    }
    if (workspaceFromLink) {
      // After the first paint, so the dialog opens over the interface
      window.setTimeout(() => {
        if (this.rootEl.isConnected) void this.addWebWorkspace(workspaceFromLink);
      }, 300);
    } else if (this.quickStart && this.config.quickStartOnFirstVisit && !QuickStart.hasBeenSeen()) {
      // After the first paint, so the tour opens over the interface it explains
      const quickStart = this.quickStart;
      QuickStart.markSeen();
      window.setTimeout(() => {
        if (this.rootEl.isConnected) quickStart.open();
      }, 300);
    }
  }
  /**
   * Whether the container is drawn but has no height of its own (its height comes from its content, which is
   * still empty). MatGUI then takes a minimum height instead of collapsing; in a container with a height it
   * stays inside that height.
   */
  private static parentHasNoHeight(parent: HTMLElement): boolean {
    if (typeof parent.getClientRects !== "function" || !parent.getClientRects().length) return false;
    return parent.getBoundingClientRect().height < 1;
  }

  /** Instances on the page that are not destroyed, in the order they were created */
  private static instances: Yasgui[] = [];
  private static lastActiveInstance: Yasgui | undefined;
  private markActive = () => {
    Yasgui.lastActiveInstance = this;
  };

  /**
   * Whether a page-wide keyboard shortcut is meant for this instance: the key was pressed inside it, or with
   * nothing focused (the page body) while this is the instance used last. Keys typed in the host page's own
   * fields are left alone.
   */
  public isKeyboardTarget(event: Event): boolean {
    const target = event.target as Node | null;
    if (target && this.rootEl.contains(target)) return true;
    // Inside a shadow root the event is retargeted to the host element; look at the real target
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    if (path.includes(this.rootEl)) return true;
    const nothingFocused =
      !target || target === document.body || target === document.documentElement || target === document;
    if (!nothingFocused) return false;
    const active =
      Yasgui.lastActiveInstance && Yasgui.instances.includes(Yasgui.lastActiveInstance)
        ? Yasgui.lastActiveInstance
        : Yasgui.instances[Yasgui.instances.length - 1];
    return active === this;
  }

  /** Two instances that save under the same key overwrite each other's tabs; say how to avoid that */
  private warnOnSharedStorage() {
    const storageId = this.persistentConfig.getStorageId();
    if (!storageId) return;
    const other = Yasgui.instances.find((y) => y !== this && y.persistentConfig?.getStorageId() === storageId);
    if (other) {
      console.warn(
        `Two MatGUI instances on this page save their tabs under the same key ("${storageId}"), so they overwrite each other. Give each container element its own id, or set a different \`persistenceId\` per instance.`,
      );
    }
  }

  /** The `?workspace=` URL of the page, removed from the address bar so a reload does not ask again */
  private takeWorkspaceUrlFromLink(): string | undefined {
    if (typeof window === "undefined" || !window.location) return undefined;
    const manifestUrl = getWorkspaceUrlFromLink(window.location.href);
    if (!manifestUrl) return undefined;
    try {
      window.history.replaceState(window.history.state, "", removeWorkspaceParamFromLink(window.location.href));
    } catch {
      // The parameter stays in the address bar; the workspace is only added once anyway
    }
    return manifestUrl;
  }

  /**
   * Add a read-only web workspace from the URL of its workspace.json, after the user confirms, and show it in
   * the query browser. A workspace that is already configured is shown without asking.
   * Used for links with `?workspace=<url>`; embedding pages can call it too.
   */
  public async addWebWorkspace(manifestUrl: string): Promise<string | undefined> {
    const existing = findWebWorkspace(this.persistentConfig.getWorkspaces(), manifestUrl);
    if (existing) {
      this.queryBrowser.showWorkspace(existing.id);
      return existing.id;
    }

    let info: { label?: string; description?: string; queryCount: number };
    try {
      info = await new HttpWorkspaceBackend({ id: "preview", label: "", type: "http", manifestUrl }).getManifestInfo();
    } catch (e) {
      await showAlert(`The workspace from this link could not be loaded. ${asWorkspaceBackendError(e).message}`, {
        host: this.rootEl,
        title: "Workspace not added",
      });
      return undefined;
    }

    const label = info.label || new URL(manifestUrl).host;
    const queries = `${info.queryCount} ${info.queryCount === 1 ? "query" : "queries"}`;
    const ok = await showConfirm(
      `Add the read-only workspace "${label}" (${queries}) published at ${manifestUrl}? You can browse and open its queries. A query only runs when you press Run.`,
      { host: this.rootEl, title: "Add workspace", confirmLabel: "Add workspace", cancelLabel: "Not now" },
    );
    if (!ok) return undefined;

    const id = `ws_web_${Date.now().toString(36)}_${Math.random().toString(16).slice(2, 8)}`;
    this.persistentConfig.addOrUpdateWorkspace({
      id,
      type: "http",
      label,
      description: info.description,
      manifestUrl,
      readOnly: true,
    });
    this.queryBrowser.showWorkspace(id);
    return id;
  }

  /**
   * Run the query of a tab opened from a share link, unless that would be unsafe without the user reviewing it
   */
  private runSharedQuery(tab: Tab) {
    const yasqe = tab.getYasqe();
    if (!yasqe) return;
    yasqe.checkSyntax();
    let sendsCredentials = false;
    try {
      sendsCredentials = yasqe.requestSendsCredentials();
    } catch {
      // A failing request config is reported when the query runs; treat it as credentialed to be safe
      sendsCredentials = true;
    }
    const blocker = shareLink.getSharedQueryRunBlocker(
      { queryMode: yasqe.getQueryMode(), queryValid: yasqe.queryValid, sendsCredentials },
      this.config.autoRunSharedQueries,
    );
    if (!blocker) {
      tab.query().catch(() => {});
      return;
    }
    // An update or invalid query is not run, so the reader needs to see it
    if ((blocker === "update" || blocker === "invalid") && tab.isQueryHidden()) tab.setQueryHidden(false);
    const canRun = blocker === "credentials" || blocker === "disabled";
    showToast(shareLink.sharedQueryBlockedMessage(blocker, tab.getEndpoint()), {
      host: this.rootEl,
      kind: blocker === "disabled" ? "info" : "warning",
      duration: canRun ? 0 : 10000,
      action: canRun ? { label: "Run query", onClick: () => tab.query().catch(() => {}) } : undefined,
    });
  }
  public hasFullscreen(fullscreen: boolean) {
    if (fullscreen) {
      this.emit("fullscreen-enter", this);
      addClass(this.rootEl, "hasFullscreen");
    } else {
      this.emit("fullscreen-leave", this);
      removeClass(this.rootEl, "hasFullscreen");
    }
  }
  public getStorageId(label: string, getter?: Config["persistenceId"]): string | undefined {
    const persistenceId = getter || this.config.persistenceId;
    if (!persistenceId) return undefined;
    if (typeof persistenceId === "string") return persistenceId + "_" + label;
    return persistenceId(this) + "_" + label;
  }
  public createTabName(name?: string, i: number = 0) {
    if (!name) name = this.config.tabName;
    var fullName = name + (i > 0 ? " " + i : "");
    if (this.tabNameTaken(fullName)) fullName = this.createTabName(name, i + 1);
    return fullName;
  }
  public tabNameTaken(name: string) {
    return find(this._tabs, (tab) => tab.getName() === name);
  }
  public getTab(tabId?: string): Tab | undefined {
    if (tabId) {
      return this._tabs[tabId];
    }
    const currentTabId = this.persistentConfig.currentId();
    if (currentTabId) return this._tabs[currentTabId];
  }

  //only handle UI interaction, don't emit or store anything
  private markTabSelected(tabId: string): boolean {
    if (!this.persistentConfig.getTab(tabId)) {
      //there is no tab config for this id. We _probably_ deleted a tab by pressing 'x', which fires the 'selectTab'
      //event after. I.e., nothing to select anymore, and we should just ignore this
      return false;
    }
    //mark tab active
    this.tabElements.selectTab(tabId);

    //draw tab content
    if (!this._tabs[tabId]) {
      this._tabs[tabId] = new Tab(this, Tab.getDefaults(this));
    }
    this._tabs[tabId].show();
    for (const otherTabId in this._tabs) {
      if (otherTabId !== tabId) this._tabs[otherTabId].hide();
    }
    return true;
  }
  public selectTabId(tabId: string) {
    const tab = this.getTab();
    if (tab && tab.getId() !== tabId) {
      if (this.markTabSelected(tabId)) {
        this.recordTabInRecentHistory(tabId);
        //emit
        this.emit("tabSelect", this, tabId);
        this.persistentConfig.setActive(tabId);
      }
    }
    return tab;
  }
  private recordTabInRecentHistory(tabId: string) {
    // Any non-navigation selection commits the navigation and ends navigation mode.
    this.navigationSnapshot = null;
    this.recentTabIds = moveTabIdToFront(this.recentTabIds, tabId);
  }
  private removeTabFromRecentHistory(tabId: string) {
    this.recentTabIds = removeTabId(this.recentTabIds, tabId);
  }
  public selectRecentlyUsedTab(direction: "backward" | "forward" = "backward"): void {
    const activeTab = this.getTab();
    if (!activeTab) return;
    const activeTabId = activeTab.getId();

    // Initialize (or re-initialize) the navigation snapshot when starting a new navigation
    // sequence or when the active tab no longer matches the cursor position.
    // Snapshotting the history order lets repeated presses cycle through all tabs
    // instead of ping-ponging between the two most-recently-used ones.
    if (this.navigationSnapshot === null || this.navigationSnapshot[this.navigationCursor] !== activeTabId) {
      this.navigationSnapshot = [...this.recentTabIds];
      const activeIdx = this.navigationSnapshot.indexOf(activeTabId);
      this.navigationCursor = activeIdx >= 0 ? activeIdx : 0;
    }

    if (direction === "backward") {
      this.navigationCursor = Math.min(this.navigationCursor + 1, this.navigationSnapshot.length - 1);
    } else {
      this.navigationCursor = Math.max(this.navigationCursor - 1, 0);
    }

    const nextTabId = this.navigationSnapshot[this.navigationCursor];
    if (!nextTabId || nextTabId === activeTabId) return;

    // Select the tab without updating recentTabIds. The history is committed when the
    // user performs any non-navigation action that calls recordTabInRecentHistory.
    if (this.markTabSelected(nextTabId)) {
      this.emit("tabSelect", this, nextTabId);
      this.persistentConfig.setActive(nextTabId);
    }
  }
  /**
   * Checks if two persistent tab configuration are the same based.
   * It isnt a strict equality, as falsy values (e.g. a header that isnt set in one tabjson) isnt taken into consideration
   * Things like the yasr response are also not taken into consideration
   * @param tab1 Base comparable object
   * @param tab2 Second comparable object
   */
  private tabConfigEquals(tab1: PersistedTabJson, tab2: PersistedTabJson): boolean {
    let sameRequest = true;

    /**
     * Check request config
     */
    let key: keyof RequestConfig<Yasgui>;
    for (key in tab1.requestConfig) {
      if (!tab1.requestConfig[key]) continue;
      if (!isEqual(tab2.requestConfig[key], tab1.requestConfig[key])) {
        sameRequest = false;
      }
    }
    /**
     * Check yasqe settings
     */
    if (sameRequest) {
      sameRequest = (<Array<keyof PersistedTabJson["yasqe"]>>["endpoint", "value"]).every(
        (key) => tab1.yasqe[key] === tab2.yasqe[key],
      );
    }

    /**
     * Check yasr settings
     */
    if (sameRequest) {
      sameRequest =
        tab1.yasr.settings.selectedPlugin === tab2.yasr.settings.selectedPlugin &&
        isEqual(
          tab1.yasr.settings.pluginsConfig?.[tab1.yasr.settings?.selectedPlugin || ""],
          tab2.yasr.settings.pluginsConfig?.[tab2.yasr.settings?.selectedPlugin || ""],
        );
    }

    return sameRequest && tab1.name === tab2.name;
  }
  private findTabIdForConfig(tabConfig: PersistedTabJson) {
    return this.persistentConfig.getTabs().find((tabId) => {
      const tab = this.persistentConfig.getTab(tabId);
      return this.tabConfigEquals(tab, tabConfig);
    });
  }

  private _registerTabListeners(tab: Tab) {
    tab.on("change", (tab) => this.emit("tabChange", this, tab));
    tab.on("query", (tab) => this.emit("query", this, tab));
    tab.on("queryBefore", (tab) => this.emit("queryBefore", this, tab));
    tab.on("queryAbort", (tab) => this.emit("queryAbort", this, tab));
    tab.on("queryResponse", (tab) => this.emit("queryResponse", this, tab));
    tab.on("autocompletionShown", (tab, widget) => this.emit("autocompletionShown", this, tab, widget));
    tab.on("autocompletionClose", (tab) => this.emit("autocompletionClose", this, tab));
  }
  public _setPanel(panelId: string, panel: HTMLDivElement) {
    for (const id in this._tabs) {
      if (id !== panelId) this._tabs[id].hide();
    }
    this.tabPanelsEl.appendChild(panel);
  }
  public _removePanel(panel: HTMLDivElement | undefined) {
    if (panel) this.tabPanelsEl.removeChild(panel);
  }
  /**
   * Adds a tab to yasgui
   * @param setActive if the tab should become active when added
   * @param [partialTabConfig]  config to add to the Tab
   * @param [opts] extra options, atIndex, at which position the tab should be added, avoidDuplicateTabs: if the config already exists make that tab active
   *
   * @returns tab
   */
  /** All open tabs, in no particular order */
  public getTabs(): Tab[] {
    return Object.values(this._tabs);
  }

  public addTab(
    setActive: boolean,
    partialTabConfig?: Partial<PersistedTabJson>,
    opts: { atIndex?: number; avoidDuplicateTabs?: boolean } = {},
  ): Tab {
    // The request settings of Settings → General apply to new tabs too; a tab config (e.g. from a share link) wins
    const requestSettings = this.persistentConfig.getRequestSettings();
    const tabConfig = merge(
      {},
      Tab.getDefaults(this),
      requestSettings ? { requestConfig: requestSettings } : {},
      partialTabConfig,
    );
    if (tabConfig.id && this.getTab(tabConfig.id)) {
      throw new Error("Duplicate tab ID");
    }
    // Check if we should copy the endpoint in the new tab and only copy if the tabConfig doesn't contain an endpoint
    if (this.config.copyEndpointOnNewTab && !partialTabConfig?.requestConfig?.endpoint) {
      const currentTab = this.getTab();
      if (currentTab) {
        tabConfig.requestConfig.endpoint = currentTab.getEndpoint();
      }
    }
    if (opts.avoidDuplicateTabs) {
      const foundTabId = this.findTabIdForConfig(tabConfig);
      if (foundTabId) {
        return this.selectTabId(foundTabId) as Tab;
      }
    }
    const tabId = tabConfig.id;
    const index = opts.atIndex;
    this.persistentConfig.addToTabList(tabId, index);
    this.emit("tabAdd", this, tabId);
    this._tabs[tabId] = new Tab(this, tabConfig);
    this.emit("tabChange", this, this._tabs[tabId]); //do emit, so the default config is persisted

    this.tabElements.addTab(tabId, index);
    this._registerTabListeners(this._tabs[tabId]);
    if (setActive) {
      this.persistentConfig.setActive(tabId);
      this._tabs[tabId].show();
      this.recordTabInRecentHistory(tabId);
    }
    return this._tabs[tabId];
  }
  public restoreLastTab() {
    const config = this.persistentConfig.retrieveLastClosedTab();
    if (config) {
      this.addTab(true, config.tab, { atIndex: config.index });
    }
  }
  /**
   * Get the current theme
   */
  public getTheme(): Theme {
    return this.themeManager.getTheme();
  }
  /**
   * Set the theme
   */
  public setTheme(theme: Theme): void {
    this.themeManager.setTheme(theme);
  }
  /**
   * Toggle between light and dark themes
   */
  public toggleTheme(): Theme {
    return this.themeManager.toggleTheme();
  }
  /**
   * Remove the instance: its elements, the listeners it added to the page, and its root element, so a new
   * instance can be created in the same container (for example when a single-page app navigates away and back).
   * What the user saved stays in local storage.
   */
  public destroy() {
    Yasgui.instances = Yasgui.instances.filter((y) => y !== this);
    if (Yasgui.lastActiveInstance === this) Yasgui.lastActiveInstance = undefined;
    this.rootEl.removeEventListener("focusin", this.markActive);
    this.rootEl.removeEventListener("pointerdown", this.markActive);
    this.themeManager.destroy();
    this.queryBrowser.destroy();
    this.removeAllListeners();
    this.endpointDescribe?.destroy();
    this.sparqlAnything?.destroy();
    this.aiAssistant?.destroy();
    this.commandPalette?.destroy();
    this.quickStart?.destroy();
    this.whatsNew?.destroy();
    this.helpMenu.destroy();
    this.sidePanel.destroy();
    this.tabElements.destroy();
    for (const tabId in this._tabs) {
      const tab = this._tabs[tabId];
      tab.destroy();
    }
    this._tabs = {};

    while (this.rootEl.firstChild) this.rootEl.firstChild.remove();
    this.rootEl.remove();
    // Dialogs of the next instance (or the page) should not look for this one
    if (Yasgui.instances.length) setDialogHost(Yasgui.instances[Yasgui.instances.length - 1].rootEl);
  }
  public static linkUtils = shareLink;
  public static Yasr = Yasr;
  public static Yasqe = Yasqe;
  public static defaults = initializeDefaults();
}

export function getRandomId() {
  return Math.random().toString(36).substring(7);
}

export * from "./queryManagement";

export type { Theme } from "./ThemeManager";
export default Yasgui;
