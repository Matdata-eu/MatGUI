import DOMPurify from "dompurify";
export { default as Storage } from "./Storage";

const { sanitize } = DOMPurify;

export function hasClass(el: Element | undefined, className: string) {
  if (!el) return;
  if (el.classList) return el.classList.contains(className);
  else return !!el.className.match(new RegExp("(\\s|^)" + className + "(\\s|$)"));
}

export function addClass(el: Element | undefined | null, ...classNames: string[]) {
  if (!el) return;
  for (const className of classNames) {
    if (el.classList) el.classList.add(className);
    else if (!hasClass(el, className)) el.className += " " + className;
  }
}

export function removeClass(el: Element | undefined | null, className: string) {
  if (!el) return;
  if (el.classList) el.classList.remove(className);
  else if (hasClass(el, className)) {
    var reg = new RegExp("(\\s|^)" + className + "(\\s|$)");
    el.className = el.className.replace(reg, " ");
  }
}

export function getAsValue<E, A>(valueOrFn: E | ((arg: A) => E), arg: A): E {
  if (typeof valueOrFn === "function") return (valueOrFn as any)(arg);
  if (typeof valueOrFn === "string") return sanitize(valueOrFn) as any;
  return valueOrFn;
}

/**
 * The id of the element or of its closest ancestor that has one ("" when none has). Used for the default
 * `persistenceId` of Yasgui, Yasqe and Yasr, so instances in different containers save their state apart.
 */
export function closestElementId(el: Element | null | undefined): string {
  for (let elem: Node | null | undefined = el; elem; elem = elem.parentNode) {
    if ((elem as Element).id) return (elem as Element).id;
  }
  return "";
}

function getLocalStorage(): globalThis.Storage | undefined {
  try {
    return typeof window !== "undefined" ? window.localStorage : undefined;
  } catch {
    // Storage is blocked, for example in a sandboxed iframe
    return undefined;
  }
}

const migratedStoragePrefixes = new Set<string>();
/**
 * Move every localStorage key that starts with `oldPrefix` to the same key with `newPrefix`, unless a key with
 * the new name already exists. The old keys are removed, so only the first instance to ask gets them. Runs once
 * per pair of prefixes per page load; does nothing when storage is not available.
 */
export function migrateStoragePrefix(oldPrefix: string, newPrefix: string) {
  if (!oldPrefix || oldPrefix === newPrefix) return;
  const pair = oldPrefix + "\u0000" + newPrefix;
  if (migratedStoragePrefixes.has(pair)) return;
  migratedStoragePrefixes.add(pair);
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    const oldKeys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(oldPrefix) && !key.startsWith(newPrefix)) oldKeys.push(key);
    }
    for (const oldKey of oldKeys) {
      const newKey = newPrefix + oldKey.substring(oldPrefix.length);
      const value = storage.getItem(oldKey);
      if (value !== null && storage.getItem(newKey) === null) storage.setItem(newKey, value);
      storage.removeItem(oldKey);
    }
  } catch (e) {
    console.warn("Could not move the saved state to its new storage key", e);
  }
}

function createMemoryStorage(): globalThis.Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    key: (index: number) => Array.from(items.keys())[index] ?? null,
    getItem: (key: string) => (items.has(String(key)) ? (items.get(String(key)) as string) : null),
    setItem: (key: string, value: string) => void items.set(String(key), String(value)),
    removeItem: (key: string) => void items.delete(String(key)),
    clear: () => items.clear(),
  };
}

/**
 * Where the browser refuses access to `localStorage` and `sessionStorage` (a sandboxed iframe without
 * `allow-same-origin`, or storage blocked by the user), put an in-memory storage in their place, so MatGUI and
 * its plugins work and only forget their state when the page closes. Returns false when storage was replaced.
 */
export function ensureWebStorage(): boolean {
  if (typeof window === "undefined") return true;
  let available = true;
  for (const name of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[name];
      if (storage) continue;
    } catch {
      // Reading the property throws a SecurityError
    }
    available = false;
    try {
      Object.defineProperty(window, name, { value: createMemoryStorage(), configurable: true });
    } catch {
      // Can't replace it; the code using it has to cope
    }
  }
  if (!available && !warnedNoStorage) {
    warnedNoStorage = true;
    console.warn("Browser storage is not available here: MatGUI keeps tabs and settings only until the page closes.");
  }
  return available;
}
let warnedNoStorage = false;
