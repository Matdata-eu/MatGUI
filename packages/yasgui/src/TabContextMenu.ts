import { showCopyValue } from "./dialogs";
import { addClass } from "@matdata/yasgui-utils";
import { default as Yasgui, getRandomId } from "./";
import Tab from "./Tab";
import { TabListEl } from "./TabElements";
import { cloneDeep } from "lodash-es";
import { getWorkspaceBackend } from "./queryManagement/backends/getWorkspaceBackend";
import { queryIdFromMetadata } from "./queryManagement/queryRefs";
import "./TabContextMenu.scss";
export interface TabContextConfig {
  name: string;
  action: (this: HTMLElement, ev: MouseEvent) => any;
  enabled: boolean;
}
export default class TabContextMenu {
  private yasgui: Yasgui;
  private contextEl!: HTMLElement;
  private newTabEl!: HTMLElement;
  private renameTabEl!: HTMLElement;
  private duplicateTabEl!: HTMLElement;
  private saveManagedQueryEl!: HTMLElement;
  private saveAsRqFileEl!: HTMLElement;
  private copyManagedQueryUriEl!: HTMLElement;
  private closeTabEl!: HTMLElement;
  private closeOtherTabsEl!: HTMLElement;
  private reOpenOldTab!: HTMLElement;
  private rootEl: HTMLElement;
  private tabRef: TabListEl | undefined; // Need to store it due to scrolling updates
  /** The element that had the focus when the menu opened (the tab); it gets it back on Escape */
  private returnFocusEl: HTMLElement | null = null;
  constructor(yasgui: Yasgui, rootEl: HTMLElement) {
    this.yasgui = yasgui;
    this.rootEl = rootEl;
    document.addEventListener("click", this.handleContextClick);
  }
  private getMenuItemEl(text?: string) {
    const item = document.createElement("li");
    addClass(item, "context-menu-item");
    item.setAttribute("role", "menuitem");
    item.tabIndex = -1;
    // Make sure hitting 'rmb' multiple times doesn't close the menu
    item.addEventListener("contextmenu", (event) => {
      event.stopPropagation();
    });
    if (text !== undefined) item.innerText = text;
    return item;
  }
  private draw(rootEl: HTMLElement) {
    this.contextEl = document.createElement("div");
    const dropDownList = document.createElement("ul");
    addClass(dropDownList, "context-menu-list");
    dropDownList.setAttribute("role", "menu");
    dropDownList.setAttribute("aria-label", "Tab actions");
    dropDownList.addEventListener("keydown", this.handleMenuKeydown);
    // Tabbing away closes the menu
    dropDownList.addEventListener("focusout", (event) => {
      const next = event.relatedTarget as Node | null;
      if (next && !dropDownList.contains(next)) this.closeConfigMenu();
    });

    this.newTabEl = this.getMenuItemEl("New Tab");
    // We can set the function for addTab here already, as it doesn't need any outside data
    this.newTabEl.onclick = () => this.yasgui.addTab(true);

    this.renameTabEl = this.getMenuItemEl("Rename Tab");

    this.duplicateTabEl = this.getMenuItemEl("Duplicate Tab");

    this.saveManagedQueryEl = this.getMenuItemEl("Save as managed query");

    this.saveAsRqFileEl = this.getMenuItemEl("Save as .rq file");

    this.copyManagedQueryUriEl = this.getMenuItemEl("Copy URI");

    this.closeTabEl = this.getMenuItemEl("Close Tab");

    this.closeOtherTabsEl = this.getMenuItemEl("Close other tabs");

    this.reOpenOldTab = this.getMenuItemEl("Undo close Tab");

    // Add items to list
    dropDownList.appendChild(this.newTabEl);
    dropDownList.appendChild(this.renameTabEl);
    dropDownList.appendChild(this.duplicateTabEl);
    dropDownList.appendChild(this.saveManagedQueryEl);
    dropDownList.appendChild(this.saveAsRqFileEl);
    dropDownList.appendChild(this.copyManagedQueryUriEl);
    // Add divider
    const divider = document.createElement("hr");
    divider.setAttribute("role", "separator");
    dropDownList.appendChild(divider);
    dropDownList.appendChild(this.closeTabEl);
    dropDownList.appendChild(this.closeOtherTabsEl);
    dropDownList.appendChild(this.reOpenOldTab);
    this.contextEl.appendChild(dropDownList);
    addClass(this.contextEl, "yasgui", "context-menu");
    rootEl.appendChild(this.contextEl);
  }
  public redraw() {
    if (this.contextEl && this.tabRef?.tabEl) {
      const bounding = this.tabRef.tabEl.getBoundingClientRect();
      this.contextEl.style.top = `${window.pageYOffset + bounding.bottom}px`;
    }
  }
  handleContextClick = (event: MouseEvent) => {
    if (event.button !== 2) {
      this.closeConfigMenu();
    } else if (event.target !== this.contextEl) {
      this.closeConfigMenu();
    } else {
      event.stopImmediatePropagation();
    }
  };

  /** Menu keyboard pattern: arrows, Home and End move, Enter and Space choose, Escape closes */
  private handleMenuKeydown = (event: KeyboardEvent) => {
    const items = Array.from(this.contextEl.querySelectorAll<HTMLElement>("[role=menuitem]"));
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (i: number) => items[(i + items.length) % items.length]?.focus();
    switch (event.key) {
      case "ArrowDown":
        focusAt(index + 1);
        break;
      case "ArrowUp":
        focusAt(index < 0 ? -1 : index - 1);
        break;
      case "Home":
        focusAt(0);
        break;
      case "End":
        focusAt(-1);
        break;
      case "Enter":
      case " ": {
        const item = items[index];
        if (item && item.getAttribute("aria-disabled") !== "true") {
          const returnTo = this.returnFocusEl;
          item.click();
          this.closeConfigMenu();
          // Unless the action moved the focus (rename, a dialog), go back to the tab
          if (!document.activeElement || document.activeElement === document.body) returnTo?.focus();
        }
        break;
      }
      case "Escape": {
        const returnTo = this.returnFocusEl;
        this.closeConfigMenu();
        returnTo?.focus();
        break;
      }
      case "Tab":
        this.closeConfigMenu();
        return;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  public openConfigMenu(currentTabId: string, currentTabEl: TabListEl, event: MouseEvent) {
    if (!currentTabEl.tabEl) return;
    this.returnFocusEl = currentTabEl.tabEl.querySelector<HTMLElement>("[role=tab]");
    this.draw(this.rootEl);
    this.tabRef = currentTabEl;
    const tab = this.yasgui.getTab(currentTabId);
    const bounding = currentTabEl.tabEl.getBoundingClientRect();
    this.contextEl.style.left = `${window.pageXOffset + bounding.left}px`;
    this.contextEl.style.top = `${window.pageYOffset + bounding.bottom}px`;
    event.stopPropagation();

    // Set rename functionality
    this.renameTabEl.onclick = () => currentTabEl.startRename();

    // Duplicate tab functionality
    this.duplicateTabEl.onclick = () => {
      if (!tab) return;
      const config = cloneDeep(tab.getPersistedJson());
      config.id = getRandomId();
      this.yasgui.addTab(true, config);
    };

    this.saveManagedQueryEl.onclick = async () => {
      if (!tab) return;
      await tab.saveManagedQueryOrSaveAsManagedQuery();
      this.closeConfigMenu();
    };

    this.saveAsRqFileEl.onclick = () => {
      if (!tab) return;
      tab.downloadAsRqFile().catch((error) => console.error("Failed to download the query", error));
      this.closeConfigMenu();
    };

    // Copy URI for managed query tabs
    const meta = tab?.getManagedQueryMetadata();
    if (meta) {
      const workspaceConfig = this.yasgui.persistentConfig?.getWorkspaces().find((w) => w.id === meta.workspaceId);
      if (workspaceConfig) {
        const queryId = queryIdFromMetadata(meta);
        if (queryId) {
          const backend = getWorkspaceBackend(workspaceConfig, {
            persistentConfig: this.yasgui.persistentConfig,
          });
          const uri = backend.getQueryUri?.(queryId);
          if (uri) {
            this.copyManagedQueryUriEl.onclick = async () => {
              try {
                await navigator.clipboard.writeText(uri);
              } catch {
                void showCopyValue("Copy the URI of this query", uri, { host: this.yasgui.rootEl });
              }
              this.closeConfigMenu();
            };
          } else {
            addClass(this.copyManagedQueryUriEl, "disabled");
          }
        } else {
          addClass(this.copyManagedQueryUriEl, "disabled");
        }
      } else {
        addClass(this.copyManagedQueryUriEl, "disabled");
      }
    } else {
      addClass(this.copyManagedQueryUriEl, "disabled");
    }

    // Close tab functionality
    this.closeTabEl.onclick = () => tab?.close();

    // Close other tab functionality
    if (Object.keys(this.yasgui._tabs).length === 1) {
      addClass(this.closeOtherTabsEl, "disabled");
    } else {
      this.closeOtherTabsEl.onclick = () => {
        for (const tabId of Object.keys(this.yasgui._tabs)) {
          if (tabId !== currentTabId) (this.yasgui.getTab(tabId) as Tab).close();
        }
      };
    }
    if (this.yasgui.persistentConfig && this.yasgui.persistentConfig.hasLastClosedTab()) {
      this.reOpenOldTab.onclick = () => this.yasgui.restoreLastTab();
    } else {
      addClass(this.reOpenOldTab, "disabled");
    }
    for (const item of Array.from(this.contextEl.querySelectorAll(".context-menu-item.disabled"))) {
      item.setAttribute("aria-disabled", "true");
    }
    // The focus moves into the menu, so it works from the keyboard (context menu key) as well as the mouse
    this.contextEl.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled=true])")?.focus();
  }
  public closeConfigMenu = () => {
    this.tabRef = undefined;
    this.returnFocusEl = null;
    if (this.contextEl) this.contextEl.remove();
  };

  public static get(yasgui: Yasgui, rootEl: HTMLElement) {
    const instance = new TabContextMenu(yasgui, rootEl);
    return instance;
  }
  public unregisterEventListeners() {
    document.removeEventListener("click", this.handleContextClick);
  }
  public destroy() {
    this.unregisterEventListeners();
  }
}
