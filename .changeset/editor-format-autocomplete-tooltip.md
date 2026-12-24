---
"@matdata/yasqe": patch
---

Editor fixes from the user test:

- "Format the query" before a run keeps the cursor and selection where they were, changes nothing when the query is already formatted, and only formats a query you edited since it was opened, so running a saved query no longer marks it as changed. A query the formatter can't read is left as it is on run instead of falling back to the legacy formatter, and no formatter leaves the whole query selected anymore (#293).
- Autocomplete suggests variables right after a bracket (`FILTER(?st`, `{?st`, `VALUES (?st`), classes after `rdf:type`, `rdfs:domain` and `rdfs:range`, and properties on an empty property position with Ctrl+Space. A missing PREFIX is also added after `;` `,` `[` `^` `!` `=` and other punctuation (#304).
- The syntax error tooltip disappears when the error is fixed, no longer piles up, and sits below the line instead of covering it (#305).
