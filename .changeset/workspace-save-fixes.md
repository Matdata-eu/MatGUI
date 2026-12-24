---
"@matdata/yasgui": patch
"@matdata/yasqe": patch
---

Saving to query workspaces:

- SPARQL workspaces with a default graph: saving no longer fails with "Query not found". Updates now name the graph themselves (`INSERT DATA { GRAPH <g> { … } }`, `WITH <g>`) instead of sending `default-graph-uri`, which only applies to queries; before, the query landed in the store's own default graph (#301).
- Update requests send configured graphs as `using-graph-uri` and `using-named-graph-uri` (the parameter names had a trailing space).
- Git workspaces: saving a new query, renaming or moving no longer replaces an existing file without asking. Save asks for confirmation; rename and move refuse. Renaming a Git query no longer commits unsaved edits (#302). SPARQL workspaces also ask before saving over another query with the same name.
- The right-click menu of the query browser (History, Rename, Move, Delete, Copy URI) appears again in the side panel, and the preview of a hovered query no longer stays on screen after the list changes (#303).
