/**
 * The results header's Download button with a menu of formats. For a graph result (CONSTRUCT / DESCRIBE) the menu
 * offers the original response, the RDF formats in [[RDF_FORMATS]] and the active view's own download (e.g. the
 * table's CSV), each also as "copy to clipboard". For other results the button keeps calling the view's download.
 */
import type * as N3 from "n3";
import { addClass, removeClass } from "@matdata/yasgui-utils";
import { icon } from "./describe/icons";
import type { DownloadInfo, Plugin } from "./plugins";
import {
  RDF_FORMATS,
  extensionForContentType,
  getRdfFormat,
  hasNamedGraphs,
  mergePrefixes,
  serializeRdf,
  type PrefixMap,
  type RdfFormatId,
} from "./rdfExport";
import type Parser from "./parsers";

/** What a menu entry downloads: the response as received, the active view's own export, or an RDF format */
export type DownloadChoice = "original" | "view" | RdfFormatId;

const STORAGE_KEY = "yasr_downloadFormat";
/** Always available, after the response's and the query's own prefixes */
const COMMON_PREFIXES: PrefixMap = {
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
  owl: "http://www.w3.org/2002/07/owl#",
};

/** Above this many characters, copying is refused and the user is pointed at the download */
export const MAX_COPY_LENGTH = 10_000_000;

export interface DownloadMenuHost {
  getResults(): Parser | undefined;
  /** The drawn plugin and its label, if any */
  getDrawnPlugin(): { plugin: Plugin<any>; label: string; name: string } | undefined;
  getPrefixes(): PrefixMap;
  getFileName(): string | undefined;
}

interface Payload {
  data: string;
  filename: string;
  contentType: string;
}

export function readStoredChoice(): DownloadChoice | undefined {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    if (value === "original" || value === "view" || getRdfFormat(value)) return value as DownloadChoice;
  } catch {}
  return undefined;
}

function storeChoice(choice: DownloadChoice) {
  try {
    window.localStorage.setItem(STORAGE_KEY, choice);
  } catch {}
}

/** Save a string or data URL as a file */
export function saveFile(data: string, filename: string, contentType: string) {
  let url: string;
  let revoke = false;
  if (data.startsWith("data:")) {
    url = data;
  } else {
    // A byte order mark lets Excel read a CSV file as UTF-8 (accented and non-Latin text)
    const bom = isCsv(filename, contentType) && !data.startsWith("\ufeff") ? "\ufeff" : "";
    url = window.URL.createObjectURL(new Blob([bom + data], { type: contentType || "text/plain" }));
    revoke = true;
  }
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  if (revoke) window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}

function isCsv(filename: string, contentType: string): boolean {
  return /\.csv$/i.test(filename) || /text\/csv/i.test(contentType || "");
}

/** The local date as YYYY-MM-DD, added to download file names so that downloads of the same tab don't overwrite */
export function dateStamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function extensionOf(filename: string): string | undefined {
  const match = /\.([A-Za-z0-9]+)$/.exec(filename);
  return match ? match[1] : undefined;
}

export class DownloadMenu {
  public readonly el: HTMLDivElement;
  private mainBtn: HTMLAnchorElement;
  private menuBtn: HTMLButtonElement;
  private menuEl: HTMLDivElement;
  private statusEl: HTMLDivElement;
  private open = false;
  private onDocumentClick = (event: MouseEvent) => {
    if (this.open && !this.el.contains(event.target as Node)) this.close();
  };

  constructor(private host: DownloadMenuHost) {
    this.el = document.createElement("div");
    addClass(this.el, "yasr_downloadGroup");

    this.mainBtn = document.createElement("a");
    addClass(this.mainBtn, "yasr_btn", "yasr_downloadIcon");
    this.mainBtn.download = ""; // should default to the file name of the blob
    this.mainBtn.setAttribute("aria-label", "Download Results");
    this.mainBtn.setAttribute("tabindex", "0"); // anchor elements with no href are not automatically included in the tabindex
    this.mainBtn.setAttribute("role", "button");
    this.mainBtn.appendChild(icon("download"));
    const labelEl = document.createElement("span");
    labelEl.textContent = "Download";
    this.mainBtn.appendChild(labelEl);
    this.mainBtn.addEventListener("click", () => this.downloadDefault());
    this.mainBtn.addEventListener("keydown", (event) => {
      // needed for accessibility
      if (event.code === "Space" || event.code === "Enter") {
        event.preventDefault();
        this.downloadDefault();
      }
    });
    this.el.appendChild(this.mainBtn);

    this.menuBtn = document.createElement("button");
    this.menuBtn.type = "button";
    addClass(this.menuBtn, "yasr_btn", "yasr_downloadMenuBtn", "btn_icon");
    this.menuBtn.setAttribute("aria-label", "Download or copy as another format");
    this.menuBtn.setAttribute("aria-haspopup", "menu");
    this.menuBtn.setAttribute("aria-expanded", "false");
    this.menuBtn.title = "Download or copy as another format";
    this.menuBtn.appendChild(icon("chevron-down", 14));
    this.menuBtn.addEventListener("click", () => (this.open ? this.close() : this.show()));
    this.menuBtn.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        this.show();
      }
    });
    this.el.appendChild(this.menuBtn);

    this.menuEl = document.createElement("div");
    addClass(this.menuEl, "yasr_downloadMenu");
    this.menuEl.setAttribute("role", "menu");
    this.menuEl.setAttribute("aria-label", "Download formats");
    this.menuEl.hidden = true;
    this.menuEl.addEventListener("keydown", (event) => this.onMenuKeydown(event));
    this.el.appendChild(this.menuEl);

    this.statusEl = document.createElement("div");
    addClass(this.statusEl, "yasr_downloadMenu_status");
    this.statusEl.setAttribute("role", "status");
    this.statusEl.setAttribute("aria-live", "polite");
  }

  /** The parsed graph of the current result, or undefined when it isn't an RDF graph */
  private getQuads(): N3.Quad[] | undefined {
    const results = this.host.getResults();
    if (!results || results.hasError()) return undefined;
    try {
      return results.getStatements() ?? undefined;
    } catch {
      return undefined;
    }
  }

  private getViewDownload(): { info: DownloadInfo; label: string; name: string } | undefined {
    const drawn = this.host.getDrawnPlugin();
    if (!drawn?.plugin.download) return undefined;
    const info = drawn.plugin.download(this.getBaseName());
    return info ? { info, label: drawn.label, name: drawn.name } : undefined;
  }

  /** The choice the main button uses: the remembered one for graphs, else the active view's download */
  private getDefaultChoice(isGraph: boolean): DownloadChoice | undefined {
    const view = this.getViewDownload();
    if (!isGraph) return view ? "view" : undefined;
    const stored = readStoredChoice();
    if (stored && (stored !== "view" || view)) return stored;
    return view && view.name !== "response" ? "view" : "original";
  }

  /** Refresh the button state after a result or view change */
  public update() {
    this.close();
    const isGraph = !!this.getQuads();
    this.menuBtn.hidden = !isGraph;
    const choice = this.getDefaultChoice(isGraph);
    if (!choice) {
      this.mainBtn.title = "Download not supported";
      addClass(this.mainBtn, "disabled");
      return;
    }
    removeClass(this.mainBtn, "disabled");
    this.mainBtn.title = this.describeChoice(choice);
  }

  private describeChoice(choice: DownloadChoice): string {
    if (choice === "view") {
      const view = this.getViewDownload();
      return view?.info.title || (view?.info as { buttonTitle?: string } | undefined)?.buttonTitle || "Download result";
    }
    if (choice === "original") return "Download the response as received";
    const format = getRdfFormat(choice);
    return format ? `Download as ${format.label} (.${format.extension})` : "Download result";
  }

  /** The host's file name (e.g. the tab name) with today's date */
  private getBaseName(): string | undefined {
    const name = this.host.getFileName();
    return name ? `${name}-${dateStamp()}` : undefined;
  }

  private getPayload(choice: DownloadChoice): Payload | undefined {
    const baseName = this.getBaseName() || `queryResults-${dateStamp()}`;
    if (choice === "view") {
      const view = this.getViewDownload();
      if (!view) return undefined;
      // Some views pass the file name on without an extension; add the one their content type implies
      const extension = extensionForContentType(view.info.contentType);
      const filename =
        extension && !extensionOf(view.info.filename) ? `${view.info.filename}.${extension}` : view.info.filename;
      return { data: view.info.getData(), filename, contentType: view.info.contentType };
    }
    const results = this.host.getResults();
    if (!results) return undefined;
    if (choice === "original") {
      const contentType = results.getContentType() || "text/plain";
      const extension =
        extensionForContentType(contentType) ?? (results.getType() === "xml" ? "rdf" : results.getType());
      return {
        data: results.getOriginalResponseAsString() || "",
        filename: `${baseName}${extension ? "." + extension : ""}`,
        contentType,
      };
    }
    const format = getRdfFormat(choice);
    const quads = this.getQuads();
    if (!format || !quads) return undefined;
    const prefixes = mergePrefixes(results.getResponsePrefixes(), this.host.getPrefixes(), COMMON_PREFIXES);
    return {
      data: serializeRdf(quads, format.id, prefixes),
      filename: `${baseName}.${format.extension}`,
      contentType: `${format.mediaType};charset=utf-8`,
    };
  }

  public downloadDefault() {
    if (this.mainBtn.classList.contains("disabled")) return;
    const choice = this.getDefaultChoice(!!this.getQuads());
    if (choice) this.download(choice, false);
  }

  /** Download in the given format. Errors open the menu with the message, so the user can pick another format */
  public download(choice: DownloadChoice, remember = true) {
    try {
      const payload = this.getPayload(choice);
      if (!payload) return;
      saveFile(payload.data, payload.filename, payload.contentType);
      if (remember) storeChoice(choice);
      this.close();
      this.update();
    } catch (error) {
      this.show();
      this.setStatus((error as Error)?.message || String(error), true);
    }
  }

  public async copy(choice: DownloadChoice) {
    try {
      const payload = this.getPayload(choice);
      if (!payload) return;
      if (payload.data.length > MAX_COPY_LENGTH) {
        this.setStatus("This result is too large to copy. Download it instead.", true);
        return;
      }
      await navigator.clipboard.writeText(payload.data);
      this.setStatus("Copied to the clipboard");
    } catch (error) {
      this.setStatus((error as Error)?.message || "Could not copy to the clipboard", true);
    }
  }

  private setStatus(message: string, isError = false) {
    this.statusEl.textContent = message;
    this.statusEl.classList.toggle("error", isError);
    this.statusEl.hidden = !message;
  }

  private buildMenu() {
    this.menuEl.innerHTML = "";
    const quads = this.getQuads() ?? [];
    const namedGraphs = hasNamedGraphs(quads);
    const results = this.host.getResults();
    const defaultChoice = this.getDefaultChoice(true);

    const heading = document.createElement("div");
    addClass(heading, "yasr_downloadMenu_heading");
    heading.textContent = "Download as";
    this.menuEl.appendChild(heading);

    const addRow = (choice: DownloadChoice, label: string, hint: string, note?: string) => {
      const row = document.createElement("div");
      addClass(row, "yasr_downloadMenu_row");
      row.setAttribute("role", "none");

      const item = document.createElement("button");
      item.type = "button";
      addClass(item, "yasr_downloadMenu_item");
      item.setAttribute("role", "menuitem");
      item.dataset.choice = choice;
      const checkEl = document.createElement("span");
      addClass(checkEl, "yasr_downloadMenu_check");
      if (choice === defaultChoice) checkEl.appendChild(icon("check", 14));
      item.appendChild(checkEl);
      const labelEl = document.createElement("span");
      addClass(labelEl, "yasr_downloadMenu_label");
      labelEl.textContent = label;
      item.appendChild(labelEl);
      if (note) {
        const noteEl = document.createElement("span");
        addClass(noteEl, "yasr_downloadMenu_note");
        noteEl.textContent = note;
        item.appendChild(noteEl);
      }
      const hintEl = document.createElement("span");
      addClass(hintEl, "yasr_downloadMenu_hint");
      hintEl.textContent = hint;
      item.appendChild(hintEl);
      item.title = `Download as ${label}${note ? ` (${note})` : ""}`;
      item.addEventListener("click", () => this.download(choice));
      row.appendChild(item);

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      addClass(copyBtn, "yasr_downloadMenu_copy");
      copyBtn.setAttribute("role", "menuitem");
      copyBtn.setAttribute("aria-label", `Copy as ${label}`);
      copyBtn.title = `Copy as ${label}`;
      copyBtn.dataset.choice = choice;
      copyBtn.appendChild(icon("copy", 14));
      copyBtn.addEventListener("click", () => void this.copy(choice));
      row.appendChild(copyBtn);

      this.menuEl.appendChild(row);
    };

    const originalExtension = extensionForContentType(results?.getContentType());
    addRow("original", "Original response", originalExtension ? `.${originalExtension}` : "");
    for (const format of RDF_FORMATS) {
      addRow(
        format.id,
        format.label,
        `.${format.extension}`,
        namedGraphs && !format.keepsGraphs ? "merges graphs" : undefined,
      );
    }
    const view = this.getViewDownload();
    if (view && view.name !== "response") {
      const extension = extensionOf(view.info.filename) ?? extensionForContentType(view.info.contentType);
      addRow("view", `${view.label} view`, extension ? `.${extension}` : "");
    }

    this.setStatus("");
    this.menuEl.appendChild(this.statusEl);
  }

  private items(): HTMLButtonElement[] {
    return Array.from(this.menuEl.querySelectorAll<HTMLButtonElement>("[role=menuitem]"));
  }

  public show() {
    if (this.open) return;
    this.buildMenu();
    this.open = true;
    this.menuEl.hidden = false;
    this.menuBtn.setAttribute("aria-expanded", "true");
    document.addEventListener("click", this.onDocumentClick, true);
    this.items()[0]?.focus();
  }

  public close() {
    if (!this.open) return;
    this.open = false;
    this.menuEl.hidden = true;
    this.menuBtn.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", this.onDocumentClick, true);
  }

  private onMenuKeydown(event: KeyboardEvent) {
    const items = this.items();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | undefined;
    if (event.key === "Escape") {
      event.preventDefault();
      this.close();
      this.menuBtn.focus();
      return;
    }
    if (event.key === "Tab") {
      this.close();
      return;
    }
    // Up/down move between formats, left/right between "download" and "copy" in a row
    if (event.key === "ArrowDown") next = index < 0 ? 0 : (index + 2) % items.length;
    if (event.key === "ArrowUp") next = index < 0 ? items.length - 2 : (index - 2 + items.length) % items.length;
    if (event.key === "ArrowRight" && index % 2 === 0) next = index + 1;
    if (event.key === "ArrowLeft" && index % 2 === 1) next = index - 1;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = items.length - 2;
    if (next !== undefined && items[next]) {
      event.preventDefault();
      items[next].focus();
    }
  }

  public destroy() {
    this.close();
  }
}
