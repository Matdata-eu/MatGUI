---
"@matdata/yasr": patch
---

An answer without rows now says "No results returned by the query" on every results view that needs rows (Geo, Graph, Chart), instead of "Could not render results" with the raw response (#288). The selected view stays selected and draws the next answer that has rows.
