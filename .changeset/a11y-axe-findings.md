---
"@matdata/yasgui": patch
"@matdata/yasqe": patch
---

Accessibility fixes, so axe-core reports nothing for WCAG 2.1 A and AA on the MatGUI page in either theme (#285):

- The rail of the side panel, which stays on screen while the panel is closed, is no longer hidden from screen readers.
- The query editor has a name, "SPARQL query".
- The list of tabs holds only tabs. The buttons around it (side panel, add tab, search, help, theme, settings) are outside it, so the arrow keys move between the tabs and Tab goes on to the add button. The tabs are now in `.tabsList > .yasgui-tabs`; `.tabsList` is still the whole bar.
- The search and Run buttons are named by the text they show.
- The search button, the shortcut on the Run button and, in the dark theme, the Run button have enough contrast.
