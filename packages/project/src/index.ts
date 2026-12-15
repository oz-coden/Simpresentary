import {
  type Action,
  BUILTIN_EVENT_IDS,
  type CompiledProject,
  type CoreProject,
  canonical,
  colorChannels,
  copy,
  DEFAULT_BUDGET,
  type Event,
  type Expr,
  ease,
  eventIdentifier,
  fail,
  finiteSpan,
  type Guard,
  hash,
  identifier,
  integer,
  internalEvent,
  type Json,
  PROPERTY_TYPES,
  parseJson,
  rational,
  type ScalarType,
  utf8,
  validateProperty,
} from "@simpresentary/core";
import { Ajv } from "ajv";
import { validatePath } from "./path.js";
import { type ActionInput, type ProjectDocument, projectSchema } from "./schema.js";

export * from "./schema.js";

// Compile-time alignment: the schema's action union must satisfy the Core action contract.
const actionAlignment = (value: ActionInput): Action => value;
void actionAlignment;
const ajv = new Ajv({ allErrors: true, strict: true, validateFormats: false });
const valid = ajv.compile<ProjectDocument>(projectSchema);
const collections = [
  "variables",
  "events",
  "objects",
  "states",
  "animations",
  "notes",
  "assets",
  "visuals",
] as const;
function shape(input: unknown): ProjectDocument {
  const cloned = copy(input);
  canonical(cloned, 16 * 1024 * 1024);
  if (!valid(cloned)) {
    const e = valid.errors?.[0];
    return fail(
      `schema.${e?.keyword ?? "invalid"}`,
      e?.message ?? "Invalid project",
      e?.instancePath ?? "/",
    );
  }
  return cloned;
}
export function safeRelativePath(path: string): string {
  if (
    !/^[A-Za-z0-9_./-]+$/.test(path) ||
    path.includes("\\") ||
    path.startsWith("/") ||
    path.split("/").some((x) => x === "" || x === "." || x === "..")
  )
    fail("path.invalid", "Only normalized root-relative paths allowed");
  return path;
}
/** Capability-based resolver: filesystem sandboxing remains the caller's IO boundary. */
export async function loadProject(
  input: string | unknown,
  readText: (path: string) => Promise<string>,
): Promise<CompiledProject> {
  const raw = shape(typeof input === "string" ? parseJson(input) : input);
  let bytes = utf8(canonical(raw)).length;
  const seen = new Set<string>();
  const expanded: Record<string, unknown> = { ...raw };
  for (const key of collections) {
    const c = raw[key];
    if (c && !Array.isArray(c)) {
      const items: unknown[] = [];
      for (const file of c.files) {
        safeRelativePath(file);
        if (seen.has(file)) fail("path.duplicate", "Repeated entity file");
        if (!file.endsWith(".json")) fail("path.invalid", "Expected a JSON collection");
        if (seen.size >= 256) fail("project.budget", "Too many collection files");
        seen.add(file);
        const text = await readText(file);
        bytes += utf8(text).length;
        if (bytes > 16 * 1024 * 1024) fail("project.budget", "Entity source limit");
        const entity = parseJson(text);
        items.push(...(Array.isArray(entity) ? entity : [entity]));
      }
      expanded[key] = items;
    }
  }
  return compileProject(expanded);
}
export function compileProject(input: unknown): CompiledProject {
  const raw = shape(input);
  for (const key of collections)
    if (raw[key] && !Array.isArray(raw[key]))
      fail("project.unresolved", "Resolve split project through loadProject");
  const list = <T>(v: unknown): T[] => (v === undefined ? [] : (copy(v) as T[]));
  // The validated collections are inline here; normalize optional fields before entering Core.
  const inline = raw as ProjectDocument & {
    states: Extract<ProjectDocument["states"], unknown[]>;
    objects: Extract<NonNullable<ProjectDocument["objects"]>, unknown[]>;
    animations: Extract<NonNullable<ProjectDocument["animations"]>, unknown[]>;
    notes: Extract<NonNullable<ProjectDocument["notes"]>, unknown[]>;
  };
  const builtin: CoreProject["events"] = [
    { id: "next", fields: {} },
    { id: "back", fields: {} },
    { id: "pause-content", fields: {} },
    { id: "resume-content", fields: {} },
    { id: "emergency-stop", fields: {} },
    { id: "hold-progression", fields: { held: "boolean" } },
    { id: "animation.complete", fields: { uid: "string", definitionId: "string" } },
  ];
  const events = list<CoreProject["events"][number]>(raw.events);
  for (const e of builtin) {
    const existing = events.find((x) => x.id === e.id);
    if (existing && canonical(existing) !== canonical(e))
      fail("event.reserved", "Built-in event schema cannot change");
    if (!existing) events.push(e);
  }
  const def: CoreProject = {
    schemaVersion: 1,
    projectId: raw.projectId,
    entryStateId: raw.entryStateId,
    logicalViewport: raw.logicalViewport ?? { width: 1920, height: 1080 },
    variables: list(raw.variables),
    events,
    objects: (inline.objects ?? []).map((o) => ({
      ...o,
      base: o.base ?? {},
      initial: o.initial ?? true,
    })),
    states: inline.states.map((s) => ({
      ...s,
      entry: s.entry ?? [],
      exit: s.exit ?? [],
      on: s.on ?? [],
      transitions: (s.transitions ?? []).map((t) => ({
        ...t,
        priority: t.priority ?? 0,
        actions: t.actions ?? [],
      })),
    })),
    animations: (inline.animations ?? []).map((a) => ({
      ...a,
      gapUs: a.gapUs ?? 0,
      count: a.count ?? null,
      phaseUs: a.phaseUs ?? 0,
      rate: rational(...(a.rate ?? [1, 1])),
      direction: a.direction ?? "normal",
      alternate: a.alternate ?? false,
      fill: a.fill ?? "hold",
      scope: a.scope ?? "State",
      tracks: a.tracks.map((t) => ({
        ...t,
        composition: t.composition ?? "Replace",
        priority: t.priority ?? 0,
        keys: t.keys.map((k) => ({ ...k, easing: k.easing ?? "linear" })),
      })),
    })),
    notes: (inline.notes ?? []).map((n) => ({
      ...n,
      supplement: n.supplement ?? "",
      instructions: n.instructions ?? "",
    })),
    assets: list(raw.assets),
    visuals: list(raw.visuals),
    simulation: raw.simulation ?? null,
    budget: { ...DEFAULT_BUDGET, ...raw.budget },
  };
  if (raw.sequence) {
    for (const [i, id] of raw.sequence.entries()) {
      const s = def.states.find((x) => x.id === id);
      if (!s) fail("reference.state", "Unknown sequence state");
      const target = raw.sequence[i + 1];
      if (target) {
        if (s.transitions.some((x) => x.event === "next"))
          fail("sequence.conflict", "Explicit next conflicts with sequence");
        s.transitions.push({
          id: `sequence-${i}`,
          event: "next",
          priority: 0,
          target,
          actions: [],
        });
      }
    }
  }
  validateSemantics(def);
  for (const key of collections) def[key].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { contractVersion: 1, hash: hash(def), definition: def };
}
function validateSemantics(d: CoreProject): void {
  for (const key of collections) {
    const ids = new Set<string>();
    for (const v of d[key]) {
      if (key === "events") eventIdentifier(v.id);
      else identifier(v.id);
      if (ids.has(v.id)) fail("identifier.duplicate", `Duplicate ${key} ID ${v.id}`);
      ids.add(v.id);
    }
  }
  const objects = new Map(d.objects.map((x) => [x.id, x]));
  const vars = new Map(d.variables.map((x) => [x.id, x]));
  const events = new Map(d.events.map((x) => [x.id, x]));
  const ref = (ok: unknown, label: string) => {
    if (!ok) fail("reference.missing", `Missing ${label}`);
  };
  ref(
    d.states.some((x) => x.id === d.entryStateId),
    "entry state",
  );
  for (const v of d.variables)
    if (typeof v.initial !== v.type) fail("variable.type", "Initial value type mismatch");
  const type = (e: Expr, eventType: string | null): ScalarType | "null" => {
    if ("literal" in e) return e.literal === null ? "null" : (typeof e.literal as ScalarType);
    if ("clock" in e) return "number";
    if ("variable" in e) {
      const v = vars.get(e.variable);
      ref(v, "variable");
      return v?.type as ScalarType;
    }
    const t = eventType ? events.get(eventType)?.fields[e.payload] : undefined;
    ref(t, "payload field");
    return t as ScalarType;
  };
  const guard = (g: Guard, e: string | null, depth = 0): void => {
    if (depth > 64) fail("guard.budget", "Guard too deep");
    switch (g.op) {
      case "true":
        return;
      case "not":
        guard(g.arg, e, depth + 1);
        return;
      case "and":
      case "or":
        for (const x of g.args) guard(x, e, depth + 1);
        return;
      default: {
        const a = type(g.left, e),
          b = type(g.right, e);
        if (a !== b || (g.op !== "eq" && a !== "number"))
          fail("guard.type", "Incompatible operands");
      }
    }
  };
  const event = (e: Event) => {
    const x = events.get(e.type);
    ref(x, "event");
    if (Object.keys(x?.fields ?? {}).length !== Object.keys(e.payload).length)
      fail("event.payload", "Payload fields differ");
    for (const [k, t] of Object.entries(x?.fields ?? {}))
      if (typeof e.payload[k] !== t) fail("event.payload", "Wrong payload type");
  };
  const actions = (list: Action[], eventType: string | null) => {
    for (const a of list) {
      switch (a.op) {
        case "set":
          ref(vars.has(a.variable), "variable");
          if (
            "variable" in a.value &&
            vars.get(a.value.variable)?.access === "presenter" &&
            vars.get(a.variable)?.access !== "presenter"
          )
            fail("access.variable", "Private variable assigned to public variable");
          if (type(a.value, eventType) !== vars.get(a.variable)?.type)
            fail("variable.type", "Assignment type mismatch");
          break;
        case "increment":
        case "random":
          ref(vars.has(a.variable), "variable");
          if (vars.get(a.variable)?.type !== "number")
            fail("variable.type", "Numeric variable required");
          if (a.op === "random") identifier(a.stream);
          break;
        case "assert":
          guard(a.guard, eventType);
          break;
        case "raise":
        case "schedule":
          internalEvent(a.event.type);
          event(a.event);
          if (a.op === "schedule") {
            identifier(a.id);
            if (a.scope === "Object") ref(a.objectId && objects.has(a.objectId), "timer owner");
          }
          break;
        case "create":
          if (
            (objects.get(a.id)?.access === "presenter") !==
            (objects.get(a.templateId)?.access === "presenter")
          )
            fail("access.template", "Template access differs");
          ref(objects.has(a.id) && objects.has(a.templateId), "object template");
          if (objects.get(a.id)?.kind !== objects.get(a.templateId)?.kind)
            fail("object.kind", "Template kind mismatch");
          break;
        case "remove":
          ref(objects.has(a.id), "object");
          break;
        case "set-object":
          if (objects.get(a.id)?.access !== "presenter") {
            const expr = a.value;
            if (
              "variable" in expr &&
              d.variables.some((v) => v.id === expr.variable && v.access === "presenter")
            )
              fail("access.variable", "Private variable in public property");
            if (
              a.property === "assetId" &&
              "literal" in expr &&
              d.assets.some((x) => x.id === expr.literal && x.access === "presenter")
            )
              fail("access.asset", "Public content references private asset");
          }
          ref(objects.has(a.id), "object");
          if (type(a.value, eventType) !== PROPERTY_TYPES[a.property])
            fail("property.type", "Base property type mismatch");
          if ("literal" in a.value) {
            try {
              validateProperty(a.property, a.value.literal);
            } catch (error) {
              fail(
                error instanceof Error ? error.message : "property.constraint",
                "Invalid constant base property",
              );
            }
            if (a.property === "assetId") {
              const literal = a.value.literal;
              ref(
                d.assets.some((x) => x.id === literal),
                "base asset",
              );
            }
          }
          break;
        case "notes":
          if (a.id !== null)
            ref(
              d.notes.some((x) => x.id === a.id),
              "notes",
            );
          break;
        case "retarget":
          if (
            a.properties?.some(
              (p) => !d.animations.find((x) => x.id === a.id)?.tracks.some((t) => t.property === p),
            )
          )
            fail("retarget.track", "Retarget property missing from definition");
          ref(
            d.animations.some((x) => x.id === a.id),
            "animation",
          );
          break;
        case "start":
          ref(
            d.animations.some((x) => x.id === a.id),
            "animation",
          );
          break;
        case "control":
          if (a.rate) rational(...a.rate);
          break;
        case "gate":
          for (const e of a.events) {
            ref(events.has(e), "gate event");
            if (["back", "pause-content", "resume-content", "emergency-stop"].includes(e))
              fail("gate.event", "Cannot gate emergency controls");
          }
          break;
        case "cancel":
        case "stop":
        case "release-slot":
          break;
      }
    }
  };
  for (const o of d.objects) {
    if (o.access === "presenter") {
      if (o.kind === "camera") fail("access.camera", "The presentation camera is public");
      continue;
    }
    for (const refId of [o.assetId, o.base.assetId, o.paint?.fontId]) {
      if (d.assets.some((a) => a.id === refId && a.access === "presenter"))
        fail("access.asset", "Public content references private asset");
    }
    for (const id of [o.parentId, o.pathBinding?.pathId]) {
      if (id && objects.get(id)?.access === "presenter")
        fail("access.graph", "Public content depends on private graph");
    }
  }
  for (const o of d.objects) {
    for (const [k, v] of Object.entries(o.base)) {
      if (k === "assetId")
        ref(
          d.assets.some((asset) => asset.id === v),
          "base asset",
        );
      if (k === "color" && typeof v === "string") colorChannels(v);
      if (typeof v !== PROPERTY_TYPES[k]) fail("property.type", `Invalid base property ${k}`);
      try {
        validateProperty(k, v);
      } catch {
        fail("property.constraint", `Invalid base ${k}`);
      }
    }
    if (o.assetId)
      ref(
        d.assets.some((x) => x.id === o.assetId),
        "asset",
      );
    for (const color of [
      o.paint?.fill,
      o.paint?.stroke,
      ...(o.paint?.spans?.map((x) => x.color) ?? []),
    ])
      if (color !== undefined) colorChannels(color);
    if (o.kind === "camera" && (o.parentId || o.space === "screen"))
      fail("camera.graph", "Camera must be an unparented world target");
    if (o.paint?.fontId)
      ref(
        d.assets.some((a) => a.id === o.paint?.fontId && a.mime.startsWith("font/")),
        "font",
      );
    if (o.pathBinding) ref(objects.get(o.pathBinding.pathId)?.paint?.points, "polyline binding");
    for (const span of o.paint?.spans ?? [])
      if (span.end <= span.start) fail("text.span", "Span must be a nonempty UTF-16 range");
    if (o.paint?.path !== undefined) validatePath(o.paint.path);
    let p = o.parentId;
    const seen = new Set([o.id]);
    let depth = 0;
    if (p && o.space !== undefined) fail("graph.space", "Only roots may set space");
    while (p) {
      if (++depth > 32 || seen.has(p)) fail("graph.cycle", "Cyclic/deep parent graph");
      seen.add(p);
      const x = objects.get(p);
      ref(x?.kind === "group", "parent group");
      if (o.initial && !x?.initial) fail("graph.initial", "Initial child needs initial parent");
      p = x?.parentId;
    }
  }
  if (d.objects.filter((o) => o.kind === "camera" && o.initial).length > 1)
    fail("camera.multiple", "Use one active camera");
  for (const a of d.animations) {
    ref(objects.has(a.targetId), "animation target");
    integer(a.durationUs + a.gapUs, 1);
    if (a.count !== null) finiteSpan(a.durationUs, a.gapUs, a.count);
    const seen = new Set<string>();
    for (const track of a.tracks) {
      if (seen.has(track.property)) fail("animation.track", "Duplicate property");
      seen.add(track.property);
      const t = PROPERTY_TYPES[track.property];
      ref(t, "animation property");
      if (track.composition !== "Replace" && t !== "number")
        fail("composition.unsupported", "Add/Multiply require supported numeric property");
      let last = -1;
      for (const key of track.keys) {
        ease(key.easing, 0);
        if (
          track.composition === "Replace" &&
          !["opacity", "pathProgress"].includes(track.property)
        ) {
          try {
            validateProperty(track.property, key.value);
          } catch (error) {
            fail(
              error instanceof Error ? error.message : "property.constraint",
              "Invalid key value",
            );
          }
        }
        if (track.property === "color" && typeof key.value === "string") colorChannels(key.value);
        if (key.offsetUs <= last || key.offsetUs > a.durationUs || typeof key.value !== t)
          fail("animation.keys", "Invalid keys");
        last = key.offsetUs;
      }
      if (track.keys[0]?.offsetUs !== 0 || last !== a.durationUs)
        fail("animation.keys", "Keys must cover [0,duration]");
    }
    if (
      objects.get(a.targetId)?.access !== "presenter" &&
      a.tracks.some(
        (t) =>
          t.property === "assetId" &&
          t.keys.some((k) => !d.assets.some((x) => x.id === k.value && x.access !== "presenter")),
      )
    )
      fail("access.asset", "Private or unknown asset in public track");
  }
  for (const s of d.states) {
    if (s.notesRef !== undefined && s.notesRef !== null)
      ref(
        d.notes.some((x) => x.id === s.notesRef),
        "notes",
      );
    actions(s.entry, null);
    actions(s.exit, null);
    for (const h of s.on) {
      ref(events.has(h.event), "handler event");
      actions(h.actions, h.event);
    }
    const edges = new Set<string>();
    for (const t of s.transitions) {
      if (edges.has(t.id)) fail("identifier.duplicate", "Duplicate edge ID");
      edges.add(t.id);
      ref(events.has(t.event), "transition event");
      if (t.target) {
        ref(
          d.states.some((x) => x.id === t.target),
          "state",
        );
        if (t.target === s.id && !t.reenter)
          fail("state.reenter", "Self transition needs reenter:true");
      }
      if (t.guard) guard(t.guard, t.event);
      actions(t.actions, t.event);
    }
  }
  for (const a of d.assets) {
    safeRelativePath(a.path);
    if (a.path.split("/")[1]?.split(".")[0] !== a.sha256)
      fail("asset.hash", "Asset filename/hash differ");
  }
  for (const v of d.visuals) for (const id of v.targets) ref(objects.has(id), "visual target");
  if (d.simulation) {
    actions(d.simulation.actions, null);
    for (const a of d.simulation.actions)
      if (
        a.op === "set-object" &&
        d.animations.some(
          (x) => x.targetId === a.id && x.tracks.some((t) => t.property === a.property),
        )
      )
        fail("simulation.writer", "Simulation and animation cannot write the same property");
  }
}
export interface PatchOperation {
  collection: (typeof collections)[number];
  id: string;
  op: "set" | "add" | "remove";
  value?: unknown;
}
export function applyPatch(
  project: CompiledProject,
  patch: { baseHash: string; operations: PatchOperation[] },
  options: { dryRun?: boolean } = {},
): {
  project: CompiledProject;
  changes: { collection: string; id: string; op: string }[];
  dryRun: boolean;
} {
  const checked = copy(patch);
  if (
    !checked ||
    Object.keys(checked).sort().join(",") !== "baseHash,operations" ||
    !Array.isArray(checked.operations)
  )
    fail("patch.shape", "Invalid Patch envelope");
  for (const op of checked.operations) {
    if (
      !op ||
      Object.keys(op).some((k) => !["collection", "id", "op", "value"].includes(k)) ||
      (op.op === "remove" && Object.hasOwn(op, "value"))
    )
      fail("patch.shape", "Invalid Patch operation");
  }
  patch = checked;
  if (patch.baseHash !== project.hash) fail("patch.conflict", "baseHash differs");
  if (patch.operations.length > 500) fail("patch.budget", "Too many operations");
  const raw = copy(project.definition) as unknown as Record<string, unknown>;
  delete raw.budget; // Budget is restored below; do not silently drop user limits.
  raw.budget = copy(project.definition.budget);
  for (const op of patch.operations) {
    if (!collections.includes(op.collection)) fail("patch.collection", "Unknown collection");
    if (op.collection === "events") eventIdentifier(op.id);
    else identifier(op.id);
    const values = raw[op.collection] as { id: string }[];
    const index = values.findIndex((x) => x.id === op.id);
    if (op.collection === "events" && BUILTIN_EVENT_IDS.includes(op.id) && op.op !== "set")
      fail("event.reserved", "Built-in event cannot be added or removed");
    if (op.op === "remove") {
      if (index < 0) fail("patch.missing", "Missing target");
      values.splice(index, 1);
    } else if (op.op === "set" || op.op === "add") {
      if (op.op === "add" ? index >= 0 : index < 0) fail("patch.target", "Wrong target existence");
      const value = copy(op.value) as { id: string };
      if (value.id !== op.id) fail("patch.id", "Stable ID must be maintained");
      if (index < 0) values.push(value);
      else values[index] = value;
    } else fail("patch.operation", "Unknown patch operation");
  }
  // Core normalization uses null for absence of simulation; the authoring schema omits it.
  if (raw.simulation === null) delete raw.simulation;
  const next = compileProject(raw);
  return {
    project: next,
    changes: patch.operations.map(({ collection, id, op }) => ({ collection, id, op })),
    dryRun: options.dryRun ?? false,
  };
}
export function migration(
  input: unknown,
  from: number,
  to: number,
): { document: ProjectDocument; changes: string[] } {
  if (from !== 1 || to !== 1)
    fail("migration.unsupported", "Only explicit v1 -> v1 identity migration exists");
  return { document: shape(input), changes: [] };
}
export function parseProject(text: string): CompiledProject {
  return compileProject(parseJson(text));
}
export function projectJson(project: CompiledProject): Json {
  const d = copy(project.definition) as unknown as Record<string, Json>;
  if (d.simulation === null) delete d.simulation;
  return parseJson(canonical(d), 16 * 1024 * 1024);
}
