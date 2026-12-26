import assert from "node:assert/strict";
import test from "node:test";
import { applyChange, difference } from "../packages/project/edits.mjs";

const wire = (x) => JSON.parse(JSON.stringify(x));
test("Studio deltas preserve untouched branches, array membership and Unicode text", () => {
  const text = "あ".repeat(300) + "🍎" + "右".repeat(300);
  const original = {
    scenes: [
      { id: "left", notes: text },
      { id: "right", objects: [1, 2] },
    ],
    commonNotes: "Q",
  };
  const edited = {
    scenes: [
      { id: "left", notes: text.replace("🍎", "🍏") },
      { id: "right", objects: [1, 2] },
    ],
  };
  const diff = wire(difference(original, edited));
  assert.deepEqual(diff, { scenes: { 0: { notes: [300, 2, "🍏"] } }, commonNotes: [] });
  const actual = applyChange(original, diff);
  assert.deepEqual(actual, edited);
  assert.equal(actual.scenes[1], original.scenes[1]);
  assert.equal(original.scenes[0].notes, text);
  assert.equal(difference(actual, edited), undefined);
  assert.equal(applyChange(actual, {}), actual);
  for (const after of [
    [edited.scenes[1], edited.scenes[0]],
    [edited.scenes[0], { id: "third" }, edited.scenes[1]],
    [edited.scenes[0]],
    [],
  ]) {
    assert.deepEqual(applyChange(original.scenes, wire(difference(original.scenes, after))), after);
    assert.deepEqual(applyChange(after, wire(difference(after, original.scenes))), original.scenes);
  }
});

test("Studio rejects malformed ranges and fields without modifying the source", () => {
  const base = Object.freeze({ items: Object.freeze([1]), text: "hello" });
  for (const delta of [
    { items: { 1: [1] } },
    { items: { 0: [] } },
    { items: [-1, 1, []] },
    { items: [0, 2, []] },
    { items: [0, 1, ""] },
    { text: [1, 1, []] },
    { text: [4, 2, ""] },
    { missing: [] },
    { constructor: [1] },
    JSON.parse('{"__proto__":[{}]}'),
    null,
    [],
  ])
    assert.throws(() => applyChange(base, delta), /editor.change/);
});
