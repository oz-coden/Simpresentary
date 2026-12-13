import {
  type CompiledProject,
  fail,
  identifier,
  integer,
  type Json,
  type Log,
  parseJson,
  type SegmentedLog,
  type Snapshot,
} from "@simpresentary/core";
import type { CaptureInput } from "../../browser/src/page.js";
import { inputFile } from "./author.js";
import { bytesHash } from "./io.js";
import { decodeJsonText } from "./json.js";
import { component } from "./windows.js";
export const limits = {
  operations: 256,
  paths: 64,
  captures: 64,
  timeUs: 86400000000,
  observations: 258,
  visits: 256,
  plans: 512,
};
function record(x: unknown, keys: string[]) {
  if (
    !x ||
    typeof x !== "object" ||
    Array.isArray(x) ||
    Object.keys(x).some((k) => !keys.includes(k))
  )
    fail("plan.shape", "Expected fields: " + keys.join(", "));
}
export function operations(value: unknown): NonNullable<CaptureInput["operations"]> {
  if (!Array.isArray(value) || value.length > limits.operations)
    fail("capture.operations", "Provide at most 256 timed operations");
  for (const op of value) {
    record(op, ["advanceUs", "event", "visual"]);
    if ("advanceUs" in op) {
      record(op, ["advanceUs"]);
      integer(op.advanceUs);
      continue;
    }
    if (!op.event) fail("capture.operation", "Expected a timed event");
    if ("visual" in op) {
      record(op.visual, ["mode", "templateId"]);
      if (
        !["Instant", "Reverse", "Custom"].includes(op.visual.mode) ||
        op.event.type !== "back" ||
        "templateId" in op.visual !== (op.visual.mode === "Custom")
      )
        fail("capture.visual", "Specify a Back mode and templateId only for Custom");
    }
  }
  return value;
}
export async function origin(values: { snapshot?: string; log?: string; seed?: string }) {
  if ([values.snapshot, values.log, values.seed].filter((v) => v !== undefined).length > 1)
    fail("capture.ambiguous", "Choose one of seed, Snapshot or complete Log");
  const path = values.snapshot ?? values.log;
  if (path === undefined) return { seed: integer(Number(values.seed ?? 1)) };
  const bytes = await inputFile(path),
    text = decodeJsonText(bytes),
    originHash = bytesHash(bytes);
  const common = { originHash, seed: 1 };
  if (values.snapshot !== undefined)
    return {
      ...common,
      snapshot: parseJson(text, 64 * 1024 * 1024, 2000000, 128) as unknown as Snapshot,
    };
  if (path.endsWith(".jsonl")) return { ...common, logLines: text.replace(/\n$/, "").split("\n") };
  return {
    ...common,
    log: parseJson(text, 128 * 1024 * 1024, 4000000, 128) as unknown as Log | SegmentedLog,
  };
}
export interface Sample {
  id: string;
  timeUs: number;
  pathId?: string;
  steps?: number;
  throughRoot?: number;
  expect?: CaptureInput["expect"];
  logicalOnly?: boolean;
  maxVisits?: number;
}
export interface Plan {
  version: 1;
  projectHash?: string;
  paths?: Record<string, NonNullable<CaptureInput["operations"]>>;
  captures: Sample[];
}
export function plan(
  project: CompiledProject,
  raw: Json | Plan,
  base: CaptureInput,
  limit = limits.captures,
) {
  record(raw, ["version", "projectHash", "paths", "captures"]);
  const p = raw as Plan;
  if (
    p.version !== 1 ||
    !Array.isArray(p.captures) ||
    !p.captures.length ||
    p.captures.length > limits.plans ||
    integer(limit, 1) > limits.captures
  )
    fail("plan.budget", "Require version 1, 1..512 samples and a 1..64 capture budget");
  if (p.projectHash !== undefined && p.projectHash !== project.hash)
    fail("plan.project", "Project hash differs");
  const paths = p.paths === undefined ? {} : p.paths;
  if (
    !paths ||
    typeof paths !== "object" ||
    Array.isArray(paths) ||
    Object.keys(paths).length > limits.paths
  )
    fail("plan.paths", "Provide up to 64 paths");
  for (const [key, list] of Object.entries(paths)) {
    identifier(key);
    operations(list);
  }
  const seen = new Set<string>();
  const list = p.captures.map((c) => {
    record(c, [
      "id",
      "timeUs",
      "pathId",
      "steps",
      "throughRoot",
      "expect",
      "logicalOnly",
      "maxVisits",
    ]);
    const id = component(identifier(c.id));
    if (seen.has(id.toLowerCase())) fail("plan.duplicate", "Duplicate capture ID: " + id);
    seen.add(id.toLowerCase());
    if (c.logicalOnly !== undefined && typeof c.logicalOnly !== "boolean")
      fail("plan.logical", "Use true or false");
    if (c.expect !== undefined)
      record(c.expect, ["stateId", "visitUid", "sessionUs", "contentUs", "epoch", "rootSeq"]);
    if (integer(c.timeUs) > limits.timeUs) fail("plan.time", "24 hour plan limit");
    if (c.pathId !== undefined && !Object.hasOwn(paths, identifier(c.pathId)))
      fail("plan.path", "Unknown path");
    if (c.throughRoot !== undefined && (c.pathId !== undefined || (!base.log && !base.logLines)))
      fail("capture.position", "Select a complete Log position without a continuation");
    const ops = c.pathId ? (paths[c.pathId] ?? []) : [];
    const steps = integer(c.steps === undefined ? ops.length : c.steps);
    if (steps > ops.length) fail("plan.steps", "Path prefix exceeds operation count");
    const maxVisits = integer(c.maxVisits === undefined ? limits.visits : c.maxVisits, 1);
    if (maxVisits > limits.visits) fail("plan.visits", "Maximum 256 visits per sample");
    const input: CaptureInput = {
      maxVisits,
      ...base,
      timeUs: c.timeUs,
      operations: ops.slice(0, steps),
      review: true,
      logicalOnly: c.logicalOnly ?? false,
      ...(c.expect ? { expect: c.expect } : {}),
      ...(c.throughRoot !== undefined ? { throughRoot: integer(c.throughRoot) } : {}),
    };
    return { id, pathId: c.pathId, steps, input };
  });
  const selected = list.slice(0, limit);
  const used = new Set<string>();
  for (const { pathId } of selected) if (pathId !== undefined) used.add(pathId);
  return {
    items: selected.map((item) => ({ ...item, pathId: item.pathId ?? "origin" })),
    omitted: list.slice(limit).map((c) => c.id),
    unusedPaths: Object.keys(paths).filter((id) => !used.has(id)),
  };
}
// Finite static DFS. This never executes guards or invents payloads.
export function candidates(project: CompiledProject, depth = 6, budget = 64) {
  if (integer(depth, 1) > 32 || integer(budget, 1) > 256)
    fail("inspect.budget", "Max depth 32, max paths 256");
  const states = new Map(project.definition.states.map((s) => [s.id, s]));
  const paths: { states: string[]; transitions: string[]; guarded: boolean; stop: string }[] = [];
  let truncated = false;
  function visit(ids: string[], edges: string[], guarded: boolean) {
    const ts = states.get(ids.at(-1) ?? "")?.transitions ?? [];
    const stop = ids.slice(0, -1).includes(ids.at(-1) ?? "")
      ? "loop"
      : !ts.length
        ? "leaf"
        : edges.length >= depth
          ? "depth"
          : "";
    if (stop) {
      paths.push({ states: ids, transitions: edges, guarded, stop });
      return;
    }
    for (const t of ts) {
      if (paths.length >= budget) {
        truncated = true;
        return;
      }
      visit([...ids, t.target ?? ids.at(-1) ?? ""], [...edges, t.id], guarded || !!t.guard);
    }
  }
  visit([project.definition.entryStateId], [], false);
  return {
    kind: "static candidates",
    depth,
    budget,
    paths,
    truncated,
    uninspected: [
      "guard feasibility",
      "automatic scheduling",
      "Back histories",
      "loop iterations",
      "runtime reachability",
      ...(truncated ? ["remaining paths"] : []),
    ],
  };
}
