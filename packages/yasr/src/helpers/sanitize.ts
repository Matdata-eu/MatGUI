import DOMPurify from "dompurify";
// Outside a browser (e.g. a server-side render importing the package) DOMPurify has no DOM and no addHook;
// sanitizing is only needed once the results are drawn in a browser
if (typeof DOMPurify.addHook === "function") {
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node instanceof HTMLAnchorElement) {
      node.target = "_blank";
      node.rel = "noopener noreferrer";
    }
  });
}

//Casting to simple function. That way, any lib that depends on us
//wont have to require installing dompurify types
export default ((val: string | Node) => DOMPurify.sanitize(val)) as (val: string | Node) => string;
