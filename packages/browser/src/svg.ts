import {
  fail,
  type Matrix,
  multiply,
  rotation,
  scaling,
  translation,
  validatePath,
} from "@simpresentary/core";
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
const scalarNumber = "[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?";
const scalar = new RegExp("^" + scalarNumber + "$");
function numeric(value: string, min = -1e9, max = 1e9): number {
  if (!scalar.test(value)) fail("svg.geometry", "Unsupported SVG number or unit");
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) fail("svg.geometry", "SVG number outside range");
  return n;
}
function numbers(value: string): number[] {
  const trimmed = value.trim();
  if (!trimmed || /^,|,$|,\s*,/.test(trimmed)) fail("svg.geometry", "Malformed numeric list");
  const parts = trimmed.split(/[\s,]+/);
  if (parts.length > 20000) fail("svg.budget", "SVG numeric list too large");
  return parts.map((v) => numeric(v));
}
function transform(value: string): void {
  const re = /\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^()]*)\)\s*/y;
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  let cursor = 0,
    count = 0;
  if (!value.trim()) fail("svg.geometry", "Empty transform");
  while (cursor < value.length) {
    re.lastIndex = cursor;
    const match = re.exec(value);
    if (!match || ++count > 64) fail("svg.geometry", "Unsupported or excessive transform");
    const args = numbers(match[2] as string),
      name = match[1];
    const lengths =
      name === "matrix"
        ? [6]
        : name === "rotate"
          ? [1, 3]
          : name === "translate" || name === "scale"
            ? [1, 2]
            : [1];
    if (!lengths.includes(args.length)) fail("svg.geometry", "Wrong transform arity");
    let next: Matrix;
    if (name === "matrix") next = args as Matrix;
    else if (name === "translate") next = translation(args[0] as number, args[1] ?? 0);
    else if (name === "scale") next = scaling(args[0] as number, args[1] ?? args[0]);
    else if (name === "rotate")
      next = multiply(
        translation(args[1] ?? 0, args[2] ?? 0),
        multiply(
          rotation((args[0] as number) % 360),
          translation(-(args[1] ?? 0), -(args[2] ?? 0)),
        ),
      );
    else {
      const tangent = Math.tan((((args[0] as number) % 360) * Math.PI) / 180);
      next = name === "skewX" ? [1, 0, tangent, 1, 0, 0] : [1, tangent, 0, 1, 0, 0];
    }
    matrix = multiply(matrix, next);
    if (matrix.some((n) => Math.abs(n) > 1e12))
      fail("svg.budget", "Composed transform exceeds coordinate budget");
    cursor = re.lastIndex;
    if (value[cursor] === ",") {
      cursor++;
      if (!value.slice(cursor).trim()) fail("svg.geometry", "Trailing transform separator");
    }
  }
}
const lengths = new Set(
  "width height x y x1 y1 x2 y2 cx cy r rx ry fx fy fr stroke-width stroke-dashoffset".split(" "),
);
const nonnegative = new Set("width height r rx ry fr stroke-width".split(" "));
const fractions = new Set("fill-opacity stroke-opacity opacity stop-opacity".split(" "));
const enums: Record<string, string[]> = {
  "fill-rule": ["nonzero", "evenodd"],
  "clip-rule": ["nonzero", "evenodd"],
  "stroke-linecap": ["butt", "round", "square"],
  "stroke-linejoin": ["miter", "round", "bevel"],
  clipPathUnits: ["userSpaceOnUse", "objectBoundingBox"],
  gradientUnits: ["userSpaceOnUse", "objectBoundingBox"],
  spreadMethod: ["pad", "reflect", "repeat"],
  "shape-rendering": ["auto", "optimizeSpeed", "crispEdges", "geometricPrecision"],
};
function paint(value: string): void {
  // This is a deliberately small static subset, not a browser CSS parser.
  if (
    !/^(?:none|transparent|black|white|red|green|blue|yellow|gray|grey|orange|purple|#[a-f0-9]{3,4}|#[a-f0-9]{6}|#[a-f0-9]{8}|url\(#[A-Za-z_][\w.-]*\))$/i.test(
      value,
    )
  )
    fail("svg.geometry", "Unsupported SVG paint");
}
function semanticAttribute(key: string, value: string): void {
  if (key === "d") {
    validatePath(value);
    return;
  }
  if (key === "points") {
    const list = numbers(value);
    if (list.length < 4 || list.length % 2) fail("svg.geometry", "Invalid points");
    return;
  }
  if (key === "viewBox") {
    const list = numbers(value);
    if (list.length !== 4 || (list[2] as number) < 1e-6 || (list[3] as number) < 1e-6)
      fail("svg.geometry", "Invalid viewBox");
    return;
  }
  if (key === "transform" || key === "gradientTransform") {
    transform(value);
    return;
  }
  if (lengths.has(key)) {
    numeric(value.endsWith("px") ? value.slice(0, -2) : value, nonnegative.has(key) ? 0 : -1e9);
    return;
  }
  if (fractions.has(key)) {
    numeric(value, 0, 1);
    return;
  }
  if (key === "offset") {
    numeric(value.endsWith("%") ? value.slice(0, -1) : value, 0, value.endsWith("%") ? 100 : 1);
    return;
  }
  if (key === "stroke-miterlimit") {
    numeric(value, 1, 1000);
    return;
  }
  if (key === "stroke-dasharray") {
    if (value === "none") return;
    const n = numbers(value);
    if (n.some((v) => v < 0) || n.every((v) => v === 0)) fail("svg.geometry", "Invalid dash array");
    return;
  }
  if (["fill", "stroke", "stop-color"].includes(key)) {
    paint(value);
    return;
  }
  if (key === "clip-path") {
    if (value !== "none" && !/^url\(#[A-Za-z_][\w.-]*\)$/.test(value))
      fail("svg.geometry", "Invalid clip reference");
    return;
  }
  if (key === "id") {
    if (!/^[A-Za-z_][\w.-]{0,79}$/.test(value)) fail("svg.geometry", "Invalid SVG ID");
    return;
  }
  if (key === "preserveAspectRatio") {
    if (!/^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?: (?:meet|slice))?)$/.test(value))
      fail("svg.geometry", "Unsupported aspect ratio");
    return;
  }
  if (!enums[key]?.includes(value)) fail("svg.geometry", "Unsupported SVG attribute value");
}

interface SvgNode {
  name: string;
  children: number[];
  references: { attribute: string; target: string }[];
}
// Bound the conceptual dependency expansion without copying shared subtrees.
export const SVG_REFERENCE_LIMITS = { depth: 64, expandedNodes: 100000 } as const;
const referenceSources = new Set(
  "svg g defs clipPath path rect circle ellipse line polyline polygon".split(" "),
);
function validateReferences(nodes: SvgNode[], ids: Map<string, number>): void {
  const edges = nodes.map((node) => [
    ...node.children,
    ...node.references.map(({ attribute, target }) => {
      const index = ids.get(target);
      if (index === undefined) fail("svg.reference", "Missing local SVG reference");
      const kind = nodes[index]?.name;
      if (
        !referenceSources.has(node.name) ||
        (attribute === "clip-path"
          ? kind !== "clipPath"
          : attribute !== "fill" && attribute !== "stroke") ||
        (attribute !== "clip-path" && kind !== "linearGradient" && kind !== "radialGradient")
      )
        fail("svg.reference", "SVG reference source or target type differs from subset");
      return index;
    }),
  ]);
  const colors = new Uint8Array(nodes.length),
    costs = new Uint32Array(nodes.length),
    heights = new Uint32Array(nodes.length);
  for (let root = 0; root < nodes.length; root++) {
    if (colors[root]) continue;
    const pending = [{ index: root, next: 0 }];
    colors[root] = 1;
    while (pending.length) {
      const frame = pending[pending.length - 1] as { index: number; next: number },
        children = edges[frame.index] as number[];
      const child = children[frame.next++];
      if (child !== undefined) {
        if (colors[child] === 1) fail("svg.reference", "Cyclic SVG containment/reference");
        if (colors[child] === 0) {
          colors[child] = 1;
          pending.push({ index: child, next: 0 });
        }
        continue;
      }
      let cost = 1,
        height = 1;
      for (const target of children) {
        cost += costs[target] as number;
        height = Math.max(height, 1 + (heights[target] as number));
        if (cost > SVG_REFERENCE_LIMITS.expandedNodes || height > SVG_REFERENCE_LIMITS.depth)
          fail("svg.budget", "SVG dependency expansion exceeds subset budget");
      }
      costs[frame.index] = cost;
      heights[frame.index] = height;
      colors[frame.index] = 2;
      pending.pop();
    }
  }
}

export function validateSvg(text: string): void {
  if (text.length > 4 * 1024 * 1024) fail("svg.budget", "SVG source too large");
  const parser = new SaxesParser();
  const stack: string[] = [];
  const nodeStack: number[] = [];
  const nodes: SvgNode[] = [];
  const ids = new Map<string, number>();
  let attributeBytes = 0;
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
    const index = nodes.length,
      node: SvgNode = { name: tag.name, children: [], references: [] },
      parent = nodeStack.at(-1);
    if (parent !== undefined) nodes[parent]?.children.push(index);
    nodes.push(node);
    nodeStack.push(index);
    stack.push(tag.name);
    count++;
    depth++;
    if (count > 5000 || depth > 32) reject("SVG structural budget exceeded");
    if (!elements.has(tag.name) || (depth === 1 && tag.name !== "svg"))
      reject("Unsupported SVG element");
    for (const [key, value] of Object.entries(tag.attributes)) {
      if (!attributes.has(key)) reject("Unsupported SVG attribute");
      attributeBytes += value.length;
      if (attributeBytes > 2 * 1024 * 1024) reject("SVG attribute budget exceeded");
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
      semanticAttribute(key, value);
      if (key === "id") {
        if (ids.has(value)) reject("Duplicate SVG ID");
        ids.set(value, index);
      }
      const reference = /^url\(#([A-Za-z_][\w.-]*)\)$/.exec(value);
      if (reference) node.references.push({ attribute: key, target: reference[1] as string });
    }
    if (depth === 1 && tag.attributes.xmlns !== "http://www.w3.org/2000/svg")
      reject("SVG namespace required");
  });
  parser.on("closetag", () => {
    depth--;
    stack.pop();
    nodeStack.pop();
  });
  parser.write(text).close();
  validateReferences(nodes, ids);
}
