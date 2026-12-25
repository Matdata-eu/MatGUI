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
