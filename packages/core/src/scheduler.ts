import type { Reservation, RuntimeState } from "./model.js";
import { fail } from "./value.js";

function before(a: Reservation, b: Reservation): boolean {
  return a.dueUs < b.dueUs || (a.dueUs === b.dueUs && a.ordinal < b.ordinal);
}
class Heap {
  private values: Reservation[] = [];
  get size(): number {
    return this.values.length;
  }
  peek(): Reservation | undefined {
    return this.values[0];
  }
  push(value: Reservation): void {
    let i = this.values.length;
    this.values.push(value);
    while (i > 0) {
      const p = (i - 1) >> 1,
        parent = this.values[p] as Reservation;
      if (!before(value, parent)) break;
      this.values[i] = parent;
      i = p;
    }
    this.values[i] = value;
  }
  pop(): Reservation | undefined {
    const first = this.values[0],
      last = this.values.pop();
    if (!last || !this.values.length) return first;
    let i = 0;
    while (i * 2 + 1 < this.values.length) {
      let child = i * 2 + 1;
      if (
        child + 1 < this.values.length &&
        before(this.values[child + 1] as Reservation, this.values[child] as Reservation)
      )
        child++;
      const next = this.values[child] as Reservation;
      if (!before(next, last)) break;
      this.values[i] = next;
      i = child;
    }
    this.values[i] = last;
    return first;
  }
}
/** Derived index only. Rebuilt after restore/Back; never serialized or used as authority. */
export class Scheduler {
  private live = new Map<number, Reservation>();
  private session = new Heap();
  private content = new Heap();
  constructor(timers: Reservation[]) {
    for (const timer of timers) this.add(timer);
  }
  add(timer: Reservation): void {
    this.live.set(timer.uid, timer);
    (timer.domain === "session" ? this.session : this.content).push(timer);
  }
  remove(uid: number): void {
    this.live.delete(uid);
  }
  private head(heap: Heap): Reservation | undefined {
    while (heap.peek() && this.live.get((heap.peek() as Reservation).uid) !== heap.peek())
      heap.pop();
    return heap.peek();
  }
  compact(): void {
    if (this.session.size + this.content.size <= this.live.size * 2 + 64) return;
    this.session = new Heap();
    this.content = new Heap();
    for (const timer of this.live.values())
      (timer.domain === "session" ? this.session : this.content).push(timer);
  }
  next(state: RuntimeState): { r: Reservation; t: bigint } | undefined {
    this.compact();
    const s = this.head(this.session),
      c = state.content.clock.paused ? undefined : this.head(this.content);
    const at = (r: Reservation): bigint => {
      if (r.domain === "session") return BigInt(r.dueUs);
      const clock = state.content.clock;
      const t = BigInt(clock.anchorT) + BigInt(r.dueUs) - BigInt(clock.anchorC);
      if (t < BigInt(state.t)) fail("snapshot.timer", "Overdue content timer");
      return t;
    };
    if (!s) return c ? { r: c, t: at(c) } : undefined;
    if (!c) return { r: s, t: at(s) };
    const st = at(s),
      ct = at(c);
    return st < ct || (st === ct && s.ordinal < c.ordinal) ? { r: s, t: st } : { r: c, t: ct };
  }
}
