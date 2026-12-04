import assert from "node:assert/strict";
import { test } from "node:test";
import { randomNext, streamSeed } from "../packages/core/dist/index.js";

test("A01 reused PRNG matches frozen vectors from Simpludify 805bfd1 original source", () => {
  const vectors = [
    {
      seed: 0,
      name: "packets",
      initial: 2648020654,
      next: [0.06761063379235566, 0.8262811936438084, 0.9399179329629987],
    },
    {
      seed: 42,
      name: "packets",
      initial: 1562949140,
      next: [0.9687525264453143, 0.03514935960993171, 0.22387269441969693],
    },
    {
      seed: 4294967295,
      name: "other",
      initial: 572505509,
      next: [0.13562504947185516, 0.5215401125606149, 0.7919279304333031],
    },
  ];
  for (const v of vectors) {
    let state = streamSeed(v.seed, v.name);
    assert.equal(state, v.initial);
    for (const n of v.next) {
      state = randomNext(state);
      assert.equal(state / 4294967296, n);
    }
  }
});
