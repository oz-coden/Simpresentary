import assert from "node:assert/strict";
import { test } from "node:test";
import { validateSvg } from "../packages/browser/dist/index.js";
import * as C from "../packages/core/dist/index.js";
import { compileProject } from "../packages/project/dist/index.js";

const rect = "M60 30 L100 30 L100 60 L60 60 Z";
test("N-M01 moveto-only paths retain cumulative coordinate budgets", () => {
  C.pathBounds("m1000000000 0 ".repeat(1000));
  assert.throws(
    () => C.pathBounds("m1000000000 0 ".repeat(1001)),
    (e) => e.code === "path.budget",
  );
});
for (const path of [
  rect,
  "M0 0 " + rect,
  "M-1000 -1000 " + rect,
  "M-7 8 M900 900 " + rect,
  rect + " M-999 -999",
  "m60 30 40 0 0 30 -40 0z",
])
  test(`N-M01 drawable bounds and phantom hit: ${path}`, () => {
    assert.deepEqual(C.pathBounds(path), { x: 60, y: 30, width: 40, height: 30 });
    const p = compileProject({
      schemaVersion: 1,
      projectId: "bounds",
      entryStateId: "a",
      states: [{ id: "a" }],
      objects: [
        {
          id: "p",
          kind: "path",
          base: { width: 10, height: 10 },
          paint: { path, fill: "#ff0000" },
        },
      ],
    });
    const frame = C.resolveFrame(p, C.createRuntime(p, { seed: 17 }).evaluate());
    assert.equal(C.hitTest(frame, { x: 5, y: 5 }), null);
    assert.equal(C.hitTest(frame, { x: 80, y: 40 }), "p");
  });
for (const path of ["M0 0", "M10 10 M20 20", "M10 10Z", "M20 20 A10 10 0 0 1 20 20"])
  test(`N-M01 empty geometry stays distinct from zero-length segments: ${path}`, () => {
    assert.deepEqual(C.pathBounds(path), { x: 0, y: 0, width: 0, height: 0, empty: true });
    const p = compileProject({
      schemaVersion: 1,
      projectId: "empty",
      entryStateId: "a",
      states: [{ id: "a" }],
      objects: [{ id: "p", kind: "path", paint: { path }, base: { strokeWidth: 20 } }],
    });
    const frame = C.resolveFrame(p, C.createRuntime(p, { seed: 17 }).evaluate());
    assert.equal(C.geometryBounds(frame.nodes[0]).empty, true);
    assert.equal(C.hitTest(frame, { x: 0, y: 0 }), null);
  });
for (const path of [
  "M20 30 L20 30",
  "M20 30 Q20 30 20 30",
  "M20 30 C20 30 20 30 20 30",
  "M20 30 A0 0 0 0 1 20 31",
])
  test(`N-M01 explicit degenerate segment retains geometry: ${path}`, () =>
    assert.notEqual(C.pathBounds(path).empty, true));
for (const [path, expected] of [
  ["M-20 -10L-10 -20 M60 30L100 60", { x: -20, y: -20, width: 120, height: 80 }],
  ["M0 0 M10 10C20 40 30 -10 40 10", { x: 10, y: -10, width: 30, height: 50 }],
  ["M-999 -999 M0 0A10 10 0 0 1 20 0", { x: 0, y: -10, width: 20, height: 20 }],
])
  test(`N-M01 subpaths, control hull and corrected arc: ${path}`, () =>
    assert.deepEqual(C.pathBounds(path), expected));
const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40">${s}</svg>`;
const rectangle = '<rect width="40" height="40"/>';
const invalid = {
  paintType: '<defs><rect id="p" width="40" height="40"/></defs><rect fill="url(#p)"/>',
  clipType: '<defs><linearGradient id="p"/></defs><rect clip-path="url(#p)"/>',
  self: '<clipPath id="p" clip-path="url(#p)">' + rectangle + "</clipPath>",
  indirect:
    '<defs><clipPath id="a" clip-path="url(#b)"/><clipPath id="b" clip-path="url(#a)"/></defs>',
  containment: '<clipPath id="a"><g><rect clip-path="url(#a)"/></g></clipPath>',
  nestedReference:
    '<clipPath id="a" clip-path="url(#b)"><clipPath id="b"><rect clip-path="url(#a)"/></clipPath></clipPath>',
  missing: '<rect fill="url(#missing)"/>',
  duplicate: '<rect id="a"/><clipPath id="a"/>',
  unsupportedSource: '<defs><linearGradient id="a" fill="url(#b)"/><linearGradient id="b"/></defs>',
  external: '<rect fill="url(https://example.invalid/x)"/>',
  script: "<script/>",
  handler: '<rect onclick="x()"/>',
  foreign: "<foreignObject/>",
  css: "<style>rect{fill:red}</style>",
  nan: '<path d="M0 0 L NaN 10"/>',
};
for (const [id, fragment] of Object.entries(invalid))
  test(`N-M02 invalid SVG ${id}`, () => assert.throws(() => validateSvg(svg(fragment))));
for (const fragment of [
  '<rect fill="url(#p)"/><defs><linearGradient id="p"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs>',
  '<defs><radialGradient id="p"><stop offset="0" stop-color="red"/></radialGradient></defs><g fill="url(#p)"><rect/><circle r="5" stroke="url(#p)"/></g>',
  '<defs><clipPath id="p">' +
    rectangle +
    '</clipPath></defs><rect clip-path="url(#p)"/><g clip-path="url(#p)">' +
    rectangle +
    "</g>",
])
  test("N-M02 valid forward/shared typed reference " + fragment, () => validateSvg(svg(fragment)));
const chain = (n) =>
  "<defs>" +
  Array.from(
    { length: n },
    (_, i) =>
      `<clipPath id="c${i}"${i + 1 < n ? ` clip-path="url(#c${i + 1})"` : ""}>${rectangle}</clipPath>`,
  ).join("") +
  '</defs><rect clip-path="url(#c0)"/>';
test("N-M02 dependency depth boundary 64/65", () => {
  validateSvg(svg(chain(61)));
  assert.throws(
    () => validateSvg(svg(chain(62))),
    (e) => e.code === "svg.budget",
  );
});
// Each binary clip has cost c[0]=2, c[i]=1+2*(1+c[i-1]); no expansion is constructed.
function expansionAt(limit) {
  const costs = [2];
  let defs = '<clipPath id="c0">' + rectangle + "</clipPath>";
  for (let i = 1; i <= 12; i++) {
    costs.push(2 * costs[i - 1] + 3);
    defs += `<clipPath id="c${i}"><rect clip-path="url(#c${i - 1})"/><rect clip-path="url(#c${i - 1})"/></clipPath>`;
  }
  let left = limit - 2 - costs.reduce((a, b) => a + b, 0),
    uses = "";
  for (let i = 12; i >= 0; i--)
    while (left >= 1 + costs[i]) {
      uses += `<rect clip-path="url(#c${i})"/>`;
      left -= 1 + costs[i];
    }
  uses += rectangle.repeat(left);
  return svg("<defs>" + defs + "</defs>" + uses);
}
test("N-M02 conceptual expansion budget exactly 100000, then 100001", () => {
  validateSvg(expansionAt(100000));
  assert.throws(
    () => validateSvg(expansionAt(100001)),
    (e) => e.code === "svg.budget",
  );
});
test("N-M02 shared DAG grows exponentially in meaning but is checked without expansion", () =>
  assert.throws(
    () => validateSvg(expansionAt(200000)),
    (e) => e.code === "svg.budget",
  ));
