import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutText } from "../packages/browser/dist/text.js";

const resources = {
  fonts: new Map([
    [
      "f",
      { family: "fixed", glyphs: new Set([..."構造時間（）あいう"].map((x) => x.codePointAt(0))) },
    ],
  ]),
};
const ctx = { font: "", measureText: () => ({ width: 10 }) };
function layout(text, paint = {}) {
  return layoutText(
    ctx,
    {
      id: "t",
      properties: { text, width: 40, height: 1000, fontSize: 10, lineHeight: 2, color: "#000000" },
      definition: { paint: { fontId: "f", ...paint } },
    },
    resources,
  );
}
for (const newline of ["\n", "\r\n", "\r"])
  test(`L01 numeric layout ${JSON.stringify(newline)} preserves original UTF-16 span indices`, () => {
    const text = `構造${newline}${newline}時間${newline}`,
      start = 2 + 2 * newline.length;
    const result = layout(text, {
      spans: [
        { start: 2, end: 3, color: "#ff0000" },
        { start, end: start + 2, color: "#0000ff", size: 20 },
      ],
    });
    assert.equal(result.lines.length, 4);
    assert.deepEqual(
      result.lines.map((l) => l.width),
      [20, 0, 20, 0],
    );
    assert.deepEqual(
      result.lines.map((l) => l.height),
      [20, 20, 40, 20],
    );
    assert.equal(result.height, 100);
    assert.equal(result.lines[2].runs[0].index, start);
    assert.equal(result.lines[2].runs[0].color, "#0000ff");
    assert.equal(result.lines[2].runs[1].index, start + 1);
  });
test("L01 Japanese wrapping/kinsoku retains closing punctuation with previous line", () => {
  const a = layout("構造時間）あいう");
  assert.equal(a.lines[0].runs.map((x) => x.text).join(""), "構造時間）");
  assert.equal(a.lines[0].width, 50);
  assert.equal(a.lines[1].runs.map((x) => x.text).join(""), "あいう");
});
