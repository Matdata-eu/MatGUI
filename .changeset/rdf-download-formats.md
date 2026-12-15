---
"@matdata/yasr": minor
"@matdata/yasgui": minor
---

Download graph results (CONSTRUCT / DESCRIBE) in more RDF formats. The arrow next to **Download** in the results header opens a menu with the original response, Turtle, N-Triples, TriG, N-Quads, JSON-LD and RDF/XML, plus the active view's own download (e.g. CSV). Each format can also be copied to the clipboard. The conversion runs in the browser, uses the prefixes of the response and the query, and the last chosen format is remembered for the Download button. The Graph view now has a working download too.

Yasr exports `RDF_FORMATS` and `serializeRdf`, and `yasr.download()` takes an optional format.
