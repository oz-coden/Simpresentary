import {
  type CompiledProject,
  createRuntime,
  fail,
  integer,
  type Log,
  parseJson,
  type Runtime,
  replay,
  replayLogLines,
  restore,
} from "@simpresentary/core";
import { ViewController } from "./controller.js";
import type { CaptureInput } from "./page.js";

// Always verify the complete end before observing a historical position.
function start(
  project: CompiledProject,
  input: CaptureInput,
): { runtime: Runtime; limitUs?: number } {
  const { snapshot, log, logLines, throughRoot } = input;
  if ([snapshot, log, logLines].filter((x) => x !== undefined).length > 1)
    fail("capture.ambiguous", "Select one origin");
  if ([snapshot, log, logLines].some((x) => x !== undefined && (!x || typeof x !== "object")))
    fail("capture.origin", "Invalid saved input");
  if (throughRoot !== undefined && input.operations?.length)
    fail("capture.position", "Cannot continue a historical log position");
  if (!log && !logLines) {
    if (throughRoot !== undefined) fail("capture.position", "Root position requires complete log");
    return {
      runtime: snapshot ? restore(project, snapshot) : createRuntime(project, { seed: input.seed }),
    };
  }
  const verified = log ? replay(project, log) : replayLogLines(project, logLines ?? []);
  if (throughRoot === undefined) return { runtime: verified };
  const header =
    log ?? (parseJson(logLines?.[0] ?? "", 64 * 1024 * 1024, 2000000, 128) as unknown as Log);
  const r = restore(project, header.initial);
  if (
    integer(throughRoot) < r.status().rootSeq ||
    throughRoot > verified.status().rootSeq ||
    input.timeUs > verified.status().sessionUs
  )
    fail("capture.position", "Outside log range");
  const chunks = log
    ? "operations" in log
      ? [log.operations]
      : log.chunks
    : (logLines?.slice(1, -1) ?? []);
  let limitUs = verified.status().sessionUs;
  outer: for (const raw of chunks) {
    const records =
      typeof raw === "string" ? (parseJson(raw) as unknown as Log["operations"]) : raw;
    for (const op of records) {
      const t = op.kind === "dispatch" ? op.input.timeUs : op.timeUs;
      if (op.kind === "dispatch" && op.input.rootSeq > throughRoot) {
        if (t < input.timeUs) fail("capture.position", "Missing earlier root");
        // The instant just before the next dispatch is still observable.
        limitUs = t;
        break outer;
      }
      if (t > input.timeUs) continue;
      const result =
        op.kind === "dispatch"
          ? r.dispatch(op.input)
          : op.kind === "advance"
            ? r.advanceTo(t)
            : r.replayBoundary(t, op.reservationUid);
      if (result.hash !== op.hash) fail("replay.diverged", "Log position diverged");
    }
  }
  if (r.status().rootSeq !== throughRoot)
    fail("capture.position", "Root not reached by selected time");
  return { runtime: r, limitUs };
}
export function runRoute(project: CompiledProject, input: CaptureInput) {
  const { runtime, limitUs } = start(project, input);
  const controller = new ViewController(project, runtime);
  const r = controller.runtime;
  const stamp = () => {
    const s = r.status();
    return {
      sessionUs: s.sessionUs,
      contentUs: s.contentUs,
      stateId: s.stateId,
      visitUid: s.visitUid,
      epoch: r.sessionInfo().epoch,
      rootSeq: s.rootSeq,
    };
  };
  const observations = [stamp()];
  // Count allocations too, including automatic transitions between visible roots.
  const initialVisit = input.maxVisits === undefined ? 0 : r.snapshot().state.allocator.visit;
  function checkVisits() {
    if (
      input.maxVisits !== undefined &&
      1 + r.snapshot().state.allocator.visit - initialVisit > input.maxVisits
    )
      fail("capture.visits", "Visit allocation budget exceeded");
  }
  for (const op of input.operations ?? []) {
    if ("advanceUs" in op) controller.advanceTo(integer(op.advanceUs));
    else controller.dispatch(op.event, op.visual);
    checkVisits();
    observations.push(stamp());
  }
  controller.advanceTo(integer(input.timeUs));
  checkVisits();
  const end = stamp();
  observations.push(end);
  const expected = input.expect ?? {};
  for (const [key, value] of Object.entries(expected)) {
    if (!Object.hasOwn(end, key) || end[key as keyof typeof end] !== value)
      fail(
        "capture.mismatch",
        "Expected " + key + "=" + value + ", observed " + String(end[key as keyof typeof end]),
        "/expect/" + key,
      );
  }
  const status = r.status();
  return {
    controller,
    limitUs,
    checkVisits,
    observations,
    epoch: end.epoch,
    rootSeq: end.rootSeq,
    status,
  };
}
