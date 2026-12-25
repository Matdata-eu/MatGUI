---
"@matdata/yasgui": minor
---

Credentials and headers in `requestConfig` (`basicAuth`, `bearerAuth`, `apiKeyAuth`, `oauth2Auth`, `headers`) are now sent to the configured endpoint only, and are no longer stored with the tabs. A tab that switches to another endpoint, or a tab opened on another endpoint, queries it without them. To send them to more endpoints, list those in the new `credentialEndpoints` option. Credentials set on a tab with `setRequestConfig` are cleared when the user switches that tab to another endpoint.
