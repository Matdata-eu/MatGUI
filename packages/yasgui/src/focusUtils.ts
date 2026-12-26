/** Keyboard focus helpers for dialogs and menus */

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** Elements inside a container that Tab can reach, in document order */
export function getTabbable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && !el.closest("[inert], [aria-hidden='true']"),
  );
}

/**
 * Keep Tab and Shift+Tab inside a modal container. Call from a keydown handler; returns true when the key was
 * handled (the focus was moved).
 */
export function trapTabKey(container: HTMLElement, event: KeyboardEvent): boolean {
  if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return false;
  const items = getTabbable(container);
  const active = document.activeElement as HTMLElement | null;
  if (!items.length) {
    event.preventDefault();
    container.focus();
    return true;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const outside = !active || !container.contains(active);
  if (outside || (event.shiftKey && (active === first || active === container))) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return true;
  }
  if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

/** Move the focus back to an element, when it is still on the page */
export function restoreFocus(el: Element | null | undefined, fallback?: HTMLElement | null): void {
  const target = el instanceof HTMLElement && el.isConnected && el !== document.body ? el : fallback;
  if (target && target.isConnected) target.focus();
}

export interface ModalKeys {
  /** The element with `aria-modal`; Tab and Shift+Tab stay inside it */
  dialog: HTMLElement;
  /** Close the dialog, as its close button does */
  onEscape: () => void;
}

/** The dialogs opened with openModalKeys, the topmost last */
const openModals: ModalKeys[] = [];

function handleModalKey(event: KeyboardEvent) {
  const top = openModals[openModals.length - 1];
  if (!top || (event.key !== "Tab" && event.key !== "Escape")) return;
  // A dialog that handles its own keys, such as a confirmation, may be open on top of this one
  const focused = document.activeElement?.closest('[aria-modal="true"]');
  if (focused && focused !== top.dialog && !openModals.some((modal) => modal.dialog === focused)) return;
  // The dialogs behind this one listen to the document too
  event.stopPropagation();
  if (event.key === "Tab") {
    trapTabKey(top.dialog, event);
    return;
  }
  event.preventDefault();
  top.onEscape();
}

/**
 * Handle the keys of a modal dialog while it is open: Tab stays inside it, and Escape closes it but no dialog
 * behind it. Call the returned function when the dialog closes; it gives the focus back to the element that
 * had it before (or to `fallback`, when that element is gone).
 */
export function openModalKeys(modal: ModalKeys): (fallback?: HTMLElement | null) => void {
  const returnFocusEl = document.activeElement;
  if (!openModals.length) document.addEventListener("keydown", handleModalKey, true);
  openModals.push(modal);
  let released = false;
  return (fallback) => {
    if (released) return;
    released = true;
    openModals.splice(openModals.indexOf(modal), 1);
    if (!openModals.length) document.removeEventListener("keydown", handleModalKey, true);
    restoreFocus(returnFocusEl, fallback);
  };
}
