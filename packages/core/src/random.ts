import { fail, identifier, integer } from "./value.js";
/** Adapted from Simpludify 805bfd1e653d375c257d85421366d36045a77cce
 * packages/core/src/foundation/random.ts: deriveStreamSeed / RandomStream.next.
 * Explicit seed, stable stream IDs, JSON state; no automaticSeed/manager lifecycle.
 * lcg32-fnv1a-utf16le-v1; same documented algorithm as Simpludify, explicit seed only. */
export function streamSeed(seed: number, name: string): number {
  integer(seed);
  if (seed > 0xffffffff) fail("random.seed", "Seed must be uint32");
  identifier(name);
  let h = 2166136261;
  const byte = (v: number) => {
    h = Math.imul(h ^ (v & 255), 16777619) >>> 0;
  };
  for (let s = 0; s < 32; s += 8) byte(seed >>> s);
  for (let i = 0; i < name.length; i++) {
    const x = name.charCodeAt(i);
    byte(x);
    byte(x >>> 8);
  }
  return h;
}
export function randomNext(state: number): number {
  integer(state);
  if (state > 0xffffffff) fail("random.state", "State must be uint32");
  return (Math.imul(1664525, state) + 1013904223) >>> 0;
}
