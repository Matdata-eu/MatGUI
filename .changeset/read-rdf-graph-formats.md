---
"@matdata/yasr": minor
"@matdata/yasgui": minor
---

Show CONSTRUCT / DESCRIBE results that arrive as RDF/XML, JSON-LD or RDF/JSON. They used to fail (RDF/XML was read as SPARQL XML results) or show nothing; now they are read into triples, so the Table and Graph views and the RDF download formats work for them too. Small built-in readers keep the bundle size down (about 10 KB); JSON-LD with a remote context is refused with a clear message. The graph format setting now offers JSON-LD, and its "JSON" option is renamed to "RDF/JSON", which is what it requests.
