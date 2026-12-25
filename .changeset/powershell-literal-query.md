---
"@matdata/yasqe": patch
---

The PowerShell command of the share popup passes the query text literally, in a single-quoted here-string, so variables such as `$this` in a query are kept as they are.
