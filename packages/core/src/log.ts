import type { Log } from "./model.js";
import { canonical, copy, fail, utf8 } from "./value.js";
export type LogOperation = Log["operations"][number];
export const LOG_CHUNK_BYTES = 1024 * 1024;
export const LOG_CHUNK_RECORDS = 4096;
/** Completed chunks are immutable strings. No whole-log JSON roundtrip is required. */
export class OperationLog {
  private chunks: string[] = [];
  private pending: LogOperation[] = [];
  private sizes: number[] = [];
  private bytes = 2;
  constructor(private lastHash: string) {}
  append(op: LogOperation): void {
    if (op.kind === "advance" && op.hash === this.lastHash) return;
    const text = canonical(op),
      size = utf8(text).length;
    if (size + 2 > LOG_CHUNK_BYTES)
      fail("replay.budget", "Single operation exceeds log chunk budget");
    const last = this.pending[this.pending.length - 1];
    if (op.kind === "advance" && last?.kind === "advance") {
      this.pending.pop();
      this.bytes -= (this.sizes.pop() ?? 0) + 1;
    }
    if (
      this.pending.length &&
      (this.bytes + size + 1 > LOG_CHUNK_BYTES || this.pending.length >= LOG_CHUNK_RECORDS)
    ) {
      this.chunks.push(canonical(this.pending, LOG_CHUNK_BYTES));
      this.pending = [];
      this.sizes = [];
      this.bytes = 2;
    }
    this.pending.push(op);
    this.sizes.push(size);
    this.bytes += size + 1;
    this.lastHash = op.hash;
  }
  flat(): LogOperation[] | null {
    return this.chunks.length ? null : copy(this.pending);
  }
  encoded(): string[] {
    return [
      ...this.chunks,
      ...(this.pending.length ? [canonical(this.pending, LOG_CHUNK_BYTES)] : []),
    ];
  }
}
export function validateOperation(op: LogOperation): void {
  if (!op || typeof op !== "object" || Array.isArray(op))
    fail("replay.shape", "Expected log operation");
  const keys =
    op.kind === "advance"
      ? ["hash", "kind", "timeUs"]
      : op.kind === "boundary"
        ? ["hash", "kind", "reservationUid", "timeUs"]
        : op.kind === "dispatch"
          ? ["hash", "input", "kind"]
          : [];
  if (Object.keys(op).sort().join(",") !== keys.join(","))
    fail("replay.shape", "Invalid operation");
}
