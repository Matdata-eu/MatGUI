---
"@matdata/yasr": patch
"@matdata/yasgui": patch
---

Result view fixes from the user test (#297, #320, #321):

- An update answered without content says "Update done in … s", and a web page where SPARQL results were expected says "This address returned a web page, not SPARQL results. Check the endpoint URL.", instead of "Could not render results".
- When the selected view can't show a result, yasr falls back to the best view that can (Table after Chart, Graph after Geo for a CONSTRUCT result): Table and Graph declare their priority on the class, which yasr now reads. The notice says "<view> can't show this result, so it is shown in <view>" and follows the theme.
- Views that can't show the result have `aria-disabled="true"`, a title that says so, and a click no longer switches to them.
- Fullscreen results fill the window exactly; they were as high as the window plus the top bar.
- CSV downloads start with a UTF-8 byte order mark, and download file names carry the date.
- The describe panel shows doubles and floats in plain notation (50.970903, not 5.0970903E1).
- `npm run dev` creates `packages/yasgui/src/version.ts` first, so it works on a fresh clone.
