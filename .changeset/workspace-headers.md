---
"@matdata/yasgui": minor
---

Workspaces in a SPARQL endpoint: the page that embeds Yasgui can give the headers for their requests with the new `workspaceHeaders` option, for example the key of the signed-in user. The headers are asked for per request and are never stored. "Add workspace" says why the workspaces of an endpoint could not be listed, instead of "No existing workspaces found".
