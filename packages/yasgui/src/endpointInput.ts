/**
 * Turning the text typed in the endpoint picker into an endpoint URL.
 */

/** An endpoint the picker knows (catalogue, history or quick switch), with the text it can be found by */
export interface KnownEndpoint {
  endpoint: string;
  /** Searchable text, such as the label and description; the endpoint itself is always searched */
  text?: string;
}

export type TypedEndpointResult =
  /** The field is empty: keep the current endpoint */
  { kind: "empty" } | { kind: "endpoint"; endpoint: string } | { kind: "invalid"; message: string };

/** Text with a scheme, such as `https://` or `ftp://` */
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
/** A host name (with at least one dot), localhost or an IP address, optionally with a port and a path */
const HOST_LIKE =
  /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z][a-z0-9-]*[a-z0-9])(:\d{1,5})?([/?#]\S*)?$/i;
const LOCAL_HOST = /^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])(:|\/|$)/i;

function withoutScheme(url: string) {
  return url.replace(/^https?:\/\//i, "");
}

function isHttpUrl(url: string) {
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && !!parsed.hostname;
  } catch {
    return false;
  }
}

/** Known endpoints whose endpoint or text contains every word of the typed text (case-insensitive) */
export function matchingEndpoints(typed: string, known: KnownEndpoint[]): string[] {
  const words = typed.toLowerCase().match(/\S+/g) || [];
  if (!words.length) return [];
  const result: string[] = [];
  for (const item of known) {
    const haystack = `${item.endpoint} ${item.text || ""}`.toLowerCase();
    if (words.every((word) => haystack.indexOf(word) >= 0) && result.indexOf(item.endpoint) < 0) {
      result.push(item.endpoint);
    }
  }
  return result;
}

/**
 * Resolve the text typed in the endpoint picker:
 * - a known endpoint, or a known endpoint typed without `https://`, is that endpoint;
 * - an http(s) URL, or a path on this site (`/sparql`), is used as typed;
 * - a host name without a scheme (`example.org/sparql`) gets `https://` (`http://` for localhost);
 * - other text that matches exactly one known endpoint picks that endpoint;
 * - anything else is refused with a hint.
 */
export function resolveTypedEndpoint(typed: string, known: KnownEndpoint[]): TypedEndpointResult {
  const text = (typed || "").trim();
  if (!text) return { kind: "empty" };

  const exact = known.find((item) => item.endpoint === text);
  if (exact) return { kind: "endpoint", endpoint: exact.endpoint };

  if (SCHEME.test(text)) {
    if (isHttpUrl(text)) return { kind: "endpoint", endpoint: text };
    return { kind: "invalid", message: "Endpoints are web addresses: use a URL that starts with https://" };
  }

  // A path on the site that hosts MatGUI
  if (/^\.{0,2}\//.test(text) && !/\s/.test(text)) return { kind: "endpoint", endpoint: text };

  // A known endpoint typed without its scheme, as the picker displays it
  const bare = withoutScheme(text).replace(/\/$/, "");
  const sameAddress = known.find((item) => withoutScheme(item.endpoint).replace(/\/$/, "") === bare);
  if (sameAddress) return { kind: "endpoint", endpoint: sameAddress.endpoint };

  if (HOST_LIKE.test(text)) {
    const url = `${LOCAL_HOST.test(text) ? "http" : "https"}://${text}`;
    if (isHttpUrl(url)) return { kind: "endpoint", endpoint: url };
  }

  const matches = matchingEndpoints(text, known);
  if (matches.length === 1) return { kind: "endpoint", endpoint: matches[0] };
  if (matches.length > 1) {
    return {
      kind: "invalid",
      message: "Several endpoints match. Pick one from the list, or type the full URL of the endpoint.",
    };
  }
  return {
    kind: "invalid",
    message: "This is not an endpoint URL. Type the address of a SPARQL endpoint, such as https://example.org/sparql.",
  };
}
