---
"@matdata/yasgui": patch
---

The endpoint picker uses a typed URL when you click elsewhere (such as Run) instead of silently switching back, adds `https://` to an address typed without it, picks the single matching endpoint for other text and refuses text that is not an endpoint with a hint. A cleared field keeps the current endpoint.
