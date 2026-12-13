import type { Diagnostic, Rational, Scalar } from "./value.js";
export type ScalarType = "number" | "string" | "boolean";
export type Scope = "Session" | "State" | "Object" | "Manual";
export type TimePolicy = "continue" | "restore" | "restart";
export type Composition = "Replace" | "Add" | "Multiply";
export type Expr =
  | { literal: Scalar }
  | { variable: string }
  | { payload: string }
  | { clock: "session" | "content" | "state" };
export type Guard =
  | { op: "true" }
  | { op: "eq" | "lt" | "gt"; left: Expr; right: Expr }
  | { op: "and" | "or"; args: Guard[] }
  | { op: "not"; arg: Guard };
export interface Event {
  type: string;
  payload: Record<string, Scalar>;
}
export interface Owner {
  scope: Scope;
  uid: string;
}
export type Action =
  | { op: "set"; variable: string; value: Expr }
  | { op: "increment"; variable: string; by: number }
  | { op: "random"; variable: string; stream: string }
  | { op: "assert"; guard: Guard }
  | { op: "raise"; event: Event }
  | {
      op: "schedule";
      id: string;
      event: Event;
      delayUs: number;
      domain: "session" | "content";
      scope: Scope;
      objectId?: string;
    }
  | { op: "cancel"; id: string }
  | { op: "create"; id: string; templateId: string }
  | { op: "remove"; id: string }
  | { op: "set-object"; id: string; property: string; value: Expr }
  | { op: "notes"; id: string | null }
  | { op: "start"; id: string }
  | { op: "retarget"; id: string; sourceUid?: string; properties?: string[]; paused?: boolean }
  | { op: "release-slot"; uid: string; property: string }
  | {
      op: "control";
      uid: string;
      paused?: boolean;
      rate?: Rational;
      direction?: "normal" | "reverse";
    }
  | { op: "stop"; uid: string }
  | { op: "gate"; events: string[]; durationUs: number };
export interface Transition {
  id: string;
  event: string;
  guard?: Guard;
  priority: number;
  target?: string;
  reenter?: boolean;
  actions: Action[];
}
export interface StateDefinition {
  id: string;
  notesRef?: string | null;
  entry: Action[];
  exit: Action[];
  on: { event: string; actions: Action[] }[];
  transitions: Transition[];
}
export interface ObjectDefinition {
  access?: "public" | "presenter";
  id: string;
  kind: "group" | "shape" | "text" | "path" | "image" | "svg" | "camera";
  base: Record<string, Scalar>;
  initial: boolean;
  parentId?: string;
  space?: "world" | "screen";
  assetId?: string;
  order?: number;
  anchor?: { x: number; y: number };
  referenceSize?: { width: number; height: number };
  semantic?: { role: string; label: string; order: number };
  paint?: {
    shape?: "rect" | "ellipse" | "line" | "arrow";
    fill?: string;
    stroke?: string;
    path?: string;
    points?: { x: number; y: number }[];
    fit?: "contain" | "cover" | "stretch";
    clip?: boolean;
    fontId?: string;
    fontWeight?: number;
    align?: "left" | "center" | "right";
    spans?: { start: number; end: number; color?: string; weight?: number; size?: number }[];
  };
  pathBinding?: { pathId: string; rotate: boolean };
}
export interface Track {
  property: string;
  composition: Composition;
  priority: number;
  keys: { offsetUs: number; value: Scalar; easing: import("./evaluation.js").Easing }[];
}
export interface AnimationDefinition {
  id: string;
  targetId: string;
  durationUs: number;
  gapUs: number;
  count: number | null;
  phaseUs: number;
  rate: Rational;
  direction: "normal" | "reverse";
  alternate: boolean;
  fill: "hold" | "restore";
  scope: Scope;
  historyTimePolicy?: TimePolicy;
  tracks: Track[];
}
export interface Budget {
  events: number;
  actions: number;
  timers: number;
  objects: number;
  animations: number;
  history: number;
  historyBytes: number;
  boundaries: number;
}
export interface CoreProject {
  schemaVersion: 1;
  projectId: string;
  entryStateId: string;
  logicalViewport: { width: number; height: number };
  variables: { access?: "public" | "presenter"; id: string; type: ScalarType; initial: Scalar }[];
  events: { id: string; fields: Record<string, ScalarType> }[];
  objects: ObjectDefinition[];
  states: StateDefinition[];
  animations: AnimationDefinition[];
  notes: { id: string; script: string; supplement: string; instructions: string }[];
  assets: {
    access?: "public" | "presenter";
    id: string;
    path: string;
    sha256: string;
    bytes: number;
    mime: string;
    fontFamily?: string;
    license?: string;
  }[];
  visuals: {
    id: string;
    durationUs: number;
    targets: string[];
    easing?: import("./evaluation.js").Easing;
  }[];
  simulation: null | { stepUs: number; actions: Action[] };
  budget: Budget;
}
export interface CompiledProject {
  contractVersion: 1;
  hash: string;
  definition: CoreProject;
}
export interface ObjectState {
  id: string;
  uid: string;
  kind: ObjectDefinition["kind"];
  parentId: string | null;
  base: Record<string, Scalar>;
}
export interface Temporal {
  anchorC: number;
  life: Rational;
  sample: Rational;
  rate: Rational;
  direction: "normal" | "reverse";
  paused: boolean;
  status: "active" | "completed";
  completed: boolean;
}
export interface AnimationInstance {
  uid: string;
  definitionId: string;
  definitionHash: string;
  targetId: string;
  targetUid: string;
  owner: Owner;
  startOrdinal: number;
  generation: number;
  temporal: Temporal;
  tracks: Track[];
  captures?: import("./evaluation.js").CapturedKey[];
  released?: number[];
}
export interface Reservation {
  id: string;
  uid: number;
  ordinal: number;
  epoch: number;
  domain: "session" | "content";
  dueUs: number;
  owner: Owner;
  kind: "event" | "animation" | "simulation" | "gate";
  event: Event | null;
  animationUid: string | null;
  generation: number;
}
/** A delivered automatic event, retained only inside this visit for guard re-evaluation. */
export type DeferredSource =
  | { kind: "event" }
  | {
      kind: "animation";
      generation: number;
      targetUid: string;
      owner: Owner;
      startOrdinal: number;
    };
export interface DeferredEvent extends Event {
  visitUid: string;
  source: DeferredSource;
}
export interface Content {
  clock: { anchorT: number; anchorC: number; paused: boolean };
  stateId: string;
  visitUid: string;
  enteredC: number;
  variables: Record<string, Scalar>;
  random: Record<string, { state: number; calls: number }>;
  objects: Record<string, ObjectState>;
  animations: Record<string, AnimationInstance>;
  terminal: Record<string, AnimationInstance>;
  timers: Reservation[];
  noteId: string | null;
  gate: { events: string[]; dueT: number } | null;
  progressionHeld: boolean;
  deferred: DeferredEvent | null;
  simulation: { tick: number; originC: number };
}
export interface HistoryFrame {
  savedT: number;
  content: Content;
}
export interface RuntimeState {
  randomAlgorithm: "lcg32-fnv1a-utf16le-v1";
  t: number;
  rootSeq: number;
  commitSeq: number;
  epoch: number;
  seed: number;
  allocator: {
    object: number;
    visit: number;
    animation: number;
    start: number;
    reservation: number;
    generation: number;
    usedIds: Record<string, string>;
  };
  content: Content;
  history: HistoryFrame[];
}
export const SNAPSHOT_FORMAT_VERSION = 3 as const;
export const LOG_FORMAT_VERSION = 3 as const;
export interface Snapshot {
  formatVersion: typeof SNAPSHOT_FORMAT_VERSION;
  runtimeVersion: 1;
  projectHash: string;
  state: RuntimeState;
  stateHash: string;
}
export interface RootEvent extends Event {
  timeUs: number;
  rootSeq: number;
  expectedEpoch?: number;
  expectedVisit?: string;
  /** Rescue control serialized at the committed prefix, before pending same-time boundaries. */
  atCommitted?: true;
}
export interface VisualSpec {
  mode: "Instant" | "Reverse" | "Custom";
  templateId?: string;
}
export interface VisualRequest {
  mode: VisualSpec["mode"];
  effectiveMode: "Instant" | "Custom";
  token: { epoch: number; generation: number };
  durationUs: number;
  templateId: string | null;
  cancelPrevious: boolean;
}
export interface Result {
  hash: string;
  trace: string[];
  diagnostics: Diagnostic[];
  visual: VisualRequest | null;
}
export interface LogEnd {
  kind: "end";
  chunkCount: number;
  recordCount: number;
  timeUs: number;
  rootSeq: number;
  hash: string;
}
export interface Log {
  formatVersion: typeof LOG_FORMAT_VERSION;
  runtimeVersion: 1;
  projectHash: string;
  initial: Snapshot;
  end: LogEnd;
  operations: (
    | { kind: "boundary"; timeUs: number; reservationUid: number; hash: string }
    | { kind: "advance"; timeUs: number; hash: string }
    | { kind: "dispatch"; input: RootEvent; hash: string }
  )[];
}
export const DEFAULT_BUDGET: Budget = {
  events: 10000,
  actions: 10000,
  timers: 10000,
  objects: 10000,
  animations: 10000,
  history: 100,
  historyBytes: 64 * 1024 * 1024,
  boundaries: 100000,
};
export const PROPERTY_TYPES: Readonly<Record<string, ScalarType>> = {
  x: "number",
  y: "number",
  centerX: "number",
  centerY: "number",
  width: "number",
  height: "number",
  scaleX: "number",
  scaleY: "number",
  rotationDeg: "number",
  opacity: "number",
  pathProgress: "number",
  zoom: "number",
  color: "string",
  text: "string",
  visible: "boolean",
  assetId: "string",
  anchorX: "number",
  anchorY: "number",
  fontSize: "number",
  lineHeight: "number",
  strokeWidth: "number",
  radius: "number",
};
export function defaultTimePolicy(scope: Scope): TimePolicy {
  return scope === "Session" ? "continue" : "restore";
}

export function validateProperty(property: string, value: unknown): void {
  if (typeof value !== PROPERTY_TYPES[property]) throw new Error("property.type");
  if (
    property === "color" &&
    (typeof value !== "string" || !/^#(?:[a-f0-9]{6}|[a-f0-9]{8})$/i.test(value))
  )
    throw new Error("color.invalid");
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("number.nonfinite");
    if (
      (["width", "height", "zoom", "fontSize", "lineHeight"].includes(property) && value <= 0) ||
      (["strokeWidth", "radius"].includes(property) && value < 0) ||
      (["anchorX", "anchorY"].includes(property) && (value < 0 || value > 1)) ||
      (property === "zoom" && (value < 0.01 || value > 100)) ||
      (["opacity", "pathProgress"].includes(property) && (value < 0 || value > 1)) ||
      (["x", "y", "centerX", "centerY"].includes(property) && Math.abs(value) > 100000)
    )
      throw new Error("property.constraint");
  }
}

/** Bounded canonical JSON operation chunks; header retains the complete starting checkpoint. */
export interface SegmentedLog {
  formatVersion: typeof LOG_FORMAT_VERSION;
  runtimeVersion: 1;
  projectHash: string;
  initial: Snapshot;
  chunks: string[];
  end: LogEnd;
}

/** Key/capture contributions precede the final property constraint. */
export function validateContribution(
  property: string,
  composition: Composition,
  value: unknown,
): void {
  const type = PROPERTY_TYPES[property];
  if (!type || typeof value !== type) throw new Error("property.type");
  if (
    !["Replace", "Add", "Multiply"].includes(composition) ||
    (composition !== "Replace" && type !== "number")
  )
    throw new Error("composition.unsupported");
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error("number.nonfinite");
  if (composition === "Replace" && !["opacity", "pathProgress"].includes(property))
    validateProperty(property, value);
}
