---
"@matdata/yasgui": patch
"@matdata/yasr": patch
"@matdata/yasqe": patch
---

A tab no longer gets stuck after an ASK query that answers false. `yasgui.min.js` loads on a page without a UTF-8 charset. TSV results keep numbers, booleans and blank nodes, and decode escapes; ASK queries ask for JSON when the results format is CSV or TSV; RDF 1.2 triple terms show as `<<( s p o )>>` instead of breaking the result view. Stop says "Query stopped" and keeps the previous result.
