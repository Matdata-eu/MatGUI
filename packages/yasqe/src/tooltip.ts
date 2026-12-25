/**
 * Write our own tooltip, to avoid loading another library for just this functionality. For now, we only use tooltip for showing parse errors, so this is quite a tailored solution
 * Requirements:
 * 		position tooltip within codemirror frame as much as possible, to avoid z-index issues with external things on page
 * 		use html as content
 *
 * Each editor has one tooltip element, shared by all its gutter icons, so tooltips can't pile up.
 * The icons are replaced on every edit (see `checkSyntax`), which means the icon under the mouse
 * can disappear without a `mouseout`: [[hideTooltip]] is called whenever the icons are cleared,
 * and the tooltip also hides when the page scrolls or a key is pressed.
 */
import Yasqe from "./";

const tooltips = new WeakMap<Yasqe, HTMLDivElement>();

function getTooltipEl(yasqe: Yasqe): HTMLDivElement {
  let el = tooltips.get(yasqe);
  if (!el || !el.isConnected) {
    el = document.createElement("div");
    el.className = "yasqe_tooltip";
    el.setAttribute("role", "tooltip");
    el.style.display = "none";
    yasqe.rootEl.appendChild(el);
    tooltips.set(yasqe, el);
  }
  return el;
}

/** Hides the tooltip of this editor, if it is showing. */
export function hideTooltip(yasqe: Yasqe) {
  const el = tooltips.get(yasqe);
  if (el) el.style.display = "none";
  stopListening();
}

let activeHide: (() => void) | undefined;
function stopListening() {
  if (!activeHide) return;
  window.removeEventListener("scroll", activeHide, true);
  window.removeEventListener("keydown", activeHide, true);
  window.removeEventListener("mousedown", activeHide, true);
  activeHide = undefined;
}

export default function tooltip(yasqe: Yasqe, parent: HTMLElement, html: string) {
  // Render the tooltip inside the yasqe root (so the scoped `.yasqe .yasqe_tooltip`
  // styles apply) but position it `fixed` relative to the icon. Fixed positioning
  // escapes the `overflow` clipping of the CodeMirror gutter/scroller, which would
  // otherwise hide the tooltip behind the editor.
  parent.onmouseover = function (this: GlobalEventHandlers) {
    const anchor = this as HTMLElement;
    // `this` is the element the handler fires on. The gutter marker is rendered as a clone of
    // `parent`, so position relative to `this` rather than the (possibly detached) `parent`.
    if (!anchor.isConnected) return;
    const el = getTooltipEl(yasqe);
    el.innerHTML = html;
    el.style.display = "block";
    el.style.position = "fixed";
    el.style.zIndex = "10000";
    el.style.marginTop = "0";
    // Below the line, so the tooltip doesn't cover the line it is about; above it when there
    // is no room below.
    const rect = anchor.getBoundingClientRect();
    const lineEl = anchor.closest(".cm-gutterElement") as HTMLElement | null;
    const lineRect = lineEl ? lineEl.getBoundingClientRect() : rect;
    el.style.left = `${rect.left}px`;
    el.style.top = `${lineRect.bottom + 4}px`;
    const height = el.offsetHeight;
    if (lineRect.bottom + 4 + height > window.innerHeight && lineRect.top - 4 - height >= 0) {
      el.style.top = `${lineRect.top - 4 - height}px`;
    }

    stopListening();
    activeHide = () => hideTooltip(yasqe);
    window.addEventListener("scroll", activeHide, true);
    window.addEventListener("keydown", activeHide, true);
    window.addEventListener("mousedown", activeHide, true);
  };
  parent.onmouseout = function () {
    hideTooltip(yasqe);
  };
}
