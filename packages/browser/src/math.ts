import katex from "katex";
// Only copy mathematical elements. The source and the KaTeX annotation never become HTML.
export function formula(source: string) {
  if (!source || source.length > 2048) return;
  try {
    const out = katex.renderToString(source, {
      output: "mathml",
      trust: false,
      strict: "error",
      maxExpand: 200,
      maxSize: 10,
    });
    const xml = new DOMParser().parseFromString(out, "application/xml");
    const root = xml.querySelector("math");
    if (!root) return;
    root.querySelector("annotation")?.remove();
    const ns = "http://www.w3.org/1998/Math/MathML";
    for (const e of [root, ...Array.from(root.querySelectorAll("*"))]) {
      if (e.namespaceURI !== ns || !/^m[a-z]+$|^semantics$/.test(e.localName)) return;
      for (const attr of Array.from(e.attributes))
        if (
          !/^(xmlns|mathvariant|displaystyle|stretchy|linethickness|scriptlevel|columnalign|rowspacing|columnspacing|accent|fence|lspace|rspace|width|height|depth)$/.test(
            attr.name,
          )
        )
          e.removeAttribute(attr.name);
    }
    return document.importNode(root, true);
  } catch {
    return;
  }
}
