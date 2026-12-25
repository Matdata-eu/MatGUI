---
"@matdata/yasr": patch
"@matdata/yasgui": patch
---

CONSTRUCT and DESCRIBE answers in Turtle, TriG, N-Triples or N-Quads with RDF 1.2 triple terms (`<<( s p o )>>`), reifiers (`<< s p o >>`) and base directions (`"x"@en--ltr`) are shown instead of failing with "Expected entity but got >>" (#306). yasr and yasgui now use N3.js 2.x, the version the table, graph and chart plugins already use. Language-tagged literals from these formats no longer carry an rdf:langString datatype, as in SPARQL JSON results.
