import { fail } from "@simpresentary/core";
import { SaxesParser } from "saxes";

// Adapted from Scenistry 59c3d3c, src/model/svg.ts. No dynamic/remote SVG content.
const elements = new Set(
  "svg title desc g defs path rect circle ellipse line polyline polygon linearGradient radialGradient stop clipPath".split(
    " ",
  ),
);
const attributes = new Set(
  "xmlns id viewBox width height x y x1 y1 x2 y2 cx cy r rx ry fx fy fr d points fill fill-opacity fill-rule stroke stroke-opacity stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity transform clip-path clip-rule clipPathUnits gradientUnits gradientTransform offset stop-color stop-opacity spreadMethod preserveAspectRatio shape-rendering".split(
    " ",
  ),
);
export function validateSvg(text: string): void {
  if (text.length > 4 * 1024 * 1024) fail("svg.budget", "SVG source too large");
  const parser = new SaxesParser();
  const stack: string[] = [];
  let count = 0,
    depth = 0;
  const reject = (message: string): never => fail("svg.unsafe", message);
  parser.on("error", (e) => reject(e.message));
  parser.on("doctype", () => reject("DOCTYPE forbidden"));
  parser.on("processinginstruction", () => reject("Processing instructions forbidden"));
  parser.on("cdata", () => reject("CDATA forbidden"));
  parser.on("text", (v) => {
    if (v.trim() && !["title", "desc"].includes(stack.at(-1) ?? ""))
      reject("Only static geometry is supported");
  });
  parser.on("opentag", (tag) => {
    stack.push(tag.name);
    count++;
    depth++;
    if (count > 5000 || depth > 32) reject("SVG structural budget exceeded");
    if (!elements.has(tag.name) || (depth === 1 && tag.name !== "svg"))
      reject("Unsupported SVG element");
    for (const [key, value] of Object.entries(tag.attributes)) {
      if (!attributes.has(key)) reject("Unsupported SVG attribute");
      if (key === "xmlns") {
        if (depth !== 1 || value !== "http://www.w3.org/2000/svg") reject("Invalid namespace");
        continue;
      }
      if (
        value.includes("\\") ||
        (/url\s*\(/i.test(value) &&
          (!["fill", "stroke", "clip-path"].includes(key) ||
            !/^url\(#[A-Za-z_][\w.-]*\)$/.test(value)))
      )
        reject("External or encoded SVG references forbidden");
    }
    if (depth === 1 && tag.attributes.xmlns !== "http://www.w3.org/2000/svg")
      reject("SVG namespace required");
  });
  parser.on("closetag", () => {
    depth--;
    stack.pop();
  });
  parser.write(text).close();
}
