import { isEqual } from "lodash-es";

/**
 * Request config keys that carry credentials. When they come from the configuration of the Yasgui instance,
 * they are sent to the configured endpoint only (and to `credentialEndpoints`), and they are not stored with
 * the tabs.
 */
export const CREDENTIAL_AUTH_KEYS = ["basicAuth", "bearerAuth", "apiKeyAuth", "oauth2Auth"] as const;
export type CredentialAuthKey = (typeof CREDENTIAL_AUTH_KEYS)[number];

export interface ConfiguredCredentials {
  basicAuth?: any;
  bearerAuth?: any;
  apiKeyAuth?: any;
  oauth2Auth?: any;
  headers?: { [name: string]: string };
}

function normalizeEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim();
  try {
    return new URL(trimmed).href;
  } catch {
    return trimmed;
  }
}

/** Whether the credentials of the configuration may be sent to `endpoint` */
export function credentialsApplyTo(endpoint: string | undefined, allowedEndpoints: unknown[]): boolean {
  if (!endpoint || typeof endpoint !== "string") return false;
  const target = normalizeEndpoint(endpoint);
  return allowedEndpoints.some((allowed) => typeof allowed === "string" && normalizeEndpoint(allowed) === target);
}

/**
 * The request config of the Yasgui configuration without its credentials, for a new tab to start from.
 * Credentials are added at request time, for the configured endpoint only.
 */
export function withoutConfiguredCredentials<T extends { [key: string]: any }>(requestConfig: T): T {
  const copy: { [key: string]: any } = { ...requestConfig };
  for (const key of CREDENTIAL_AUTH_KEYS) delete copy[key];
  copy.headers = {};
  return copy as T;
}

/**
 * Remove from the request config of a stored tab the credentials that earlier versions copied into it from the
 * Yasgui configuration: auth settings and headers with exactly the configured values.
 * Returns a new object; the given one is not changed.
 */
export function stripCopiedCredentials<T extends { [key: string]: any }>(
  tabRequestConfig: T,
  configRequestConfig: { [key: string]: any } | undefined,
): T {
  if (!tabRequestConfig || !configRequestConfig) return tabRequestConfig;
  const copy: { [key: string]: any } = { ...tabRequestConfig };
  for (const key of CREDENTIAL_AUTH_KEYS) {
    const configured = configRequestConfig[key];
    if (configured !== undefined && typeof configured !== "function" && isEqual(copy[key], configured)) {
      delete copy[key];
    }
  }
  const configHeaders = configRequestConfig.headers;
  if (
    configHeaders &&
    typeof configHeaders === "object" &&
    copy.headers &&
    typeof copy.headers === "object" &&
    !Array.isArray(copy.headers)
  ) {
    const headers: { [name: string]: string } = { ...copy.headers };
    for (const [name, value] of Object.entries(configHeaders)) {
      if (headers[name] === value) delete headers[name];
    }
    copy.headers = headers;
  }
  return copy as T;
}

/**
 * Add the credentials of the Yasgui configuration to the request config of a tab.
 * A value the tab sets itself wins; headers are merged, those of the tab win.
 */
export function addConfiguredCredentials<T extends { [key: string]: any }>(
  requestConfig: T,
  configured: ConfiguredCredentials,
): T {
  const result: { [key: string]: any } = { ...requestConfig };
  for (const key of CREDENTIAL_AUTH_KEYS) {
    if (result[key] === undefined && configured[key] !== undefined) result[key] = configured[key];
  }
  if (configured.headers && typeof configured.headers === "object" && Object.keys(configured.headers).length) {
    const own = result.headers && typeof result.headers === "object" ? result.headers : {};
    result.headers = { ...configured.headers, ...own };
  }
  return result as T;
}
