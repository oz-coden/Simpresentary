import type { Content } from "./model.js";

/** Copies validated private JSON without serializing it. Never use on external input. */
export function cloneOwned<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(cloneOwned) as T;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) out[key] = cloneOwned(item);
  return out as T;
}

/** Maps/arrays are transaction-owned; object, instance, reservation and stream records are immutable.
 * Writers must replace a record, never mutate a shared record or its children. */
export function contentCandidate(c: Content): Content {
  return {
    ...c,
    clock: { ...c.clock },
    variables: { ...c.variables },
    random: { ...c.random },
    objects: { ...c.objects },
    animations: { ...c.animations },
    terminal: { ...c.terminal },
    timers: [...c.timers],
    simulation: { ...c.simulation },
    gate: c.gate ? { ...c.gate, events: [...c.gate.events] } : null,
  };
}

/** IDs may equal harmless Object.prototype names; inherited entries are never runtime records. */
export function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
