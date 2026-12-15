import assert from "node:assert/strict";
import test from "node:test";
import { cloneSamples, sequence } from "@simpresentary/core";

test("Next and Back traverse initial views and empty scenes without extra clicks", () => {
  const { move } = sequence([{ steps: [1, 2] }, { steps: [] }, { steps: [1] }]);
  const route = [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [2, 0],
    [2, 1],
  ].map(([scene, step]) => ({ scene, step }));
  for (const [i, position] of route.entries()) {
    assert.deepEqual(move(position, "next"), route[i + 1] ?? null);
    assert.deepEqual(move(position, "back"), route[i - 1] ?? position);
  }
  assert.throws(() => move({ scene: 1, step: 1 }, "next"), RangeError);
  assert.throws(() => sequence([]), RangeError);
  assert.equal(sequence([{ steps: [] }]).move(route[0], "next"), null);
});
test("packet stream replaces the first packet at 2s and seeks without history", () => {
  const sample = (t) => cloneSamples(t, 2000000, 400000, 5);
  assert.deepEqual(sample(-1), []);
  assert.deepEqual(sample(0), [{ index: 0, localUs: 0 }]);
  assert.deepEqual(
    sample(2000000).map((x) => x.localUs),
    [1600000, 1200000, 800000, 400000, 0],
  );
  assert.equal(sample(1999999)[0].index, 0);
  assert.equal(sample(2000000)[0].index, 1);
  assert.equal(sample(4000000000000).at(-1).index, 10000000);
  assert.deepEqual(cloneSamples(6, 3, 3, 2, 2), []);
  assert.throws(() => cloneSamples(5, 10, 1, 5), RangeError);
  assert.throws(() => cloneSamples(0, 1, 0, 1), RangeError);
});
test("finite and continuous playback match direct enumeration, including gaps", () => {
  for (const count of [1, 4, undefined])
    for (const duration of [1, 3, 8])
      for (let t = 0; t < 50; t++) {
        const expected = [];
        for (let i = 0; i < (count ?? 50); i++) {
          const age = t - i * 3;
          if (age >= 0 && age < duration) expected.push({ index: i, localUs: age });
        }
        assert.deepEqual(cloneSamples(t, duration, 3, 10, count), expected);
      }
});
