import {
  type Action,
  type AnimationDefinition,
  type CoreProject,
  integer,
  type ObjectDefinition,
  type Scalar,
  type StateDefinition,
  type Track,
  type Transition,
} from "@simpresentary/core";
import { compileProject, type ProjectDocument } from "@simpresentary/project";

export const us = (value: number) => integer(value);
export const ms = (value: number) => us(integer(value) * 1000);
export const key = (
  offsetUs: number,
  value: Scalar,
  easing: Track["keys"][number]["easing"] = "linear",
) => ({ offsetUs: us(offsetUs), value, easing });
export const track = (property: string, ...keys: Track["keys"]): Track => ({
  property,
  keys,
  priority: 0,
  composition: "Replace",
});
export const animate = (
  id: string,
  targetId: string,
  durationUs: number,
  tracks: Track[],
  options: Partial<Omit<AnimationDefinition, "id" | "targetId" | "durationUs" | "tracks">> = {},
): AnimationDefinition => ({
  id,
  targetId,
  durationUs: us(durationUs),
  tracks,
  gapUs: 0,
  count: 1,
  phaseUs: 0,
  rate: [1, 1],
  direction: "normal",
  alternate: false,
  fill: "hold",
  scope: "State",
  ...options,
});
export const motion = (
  id: string,
  target: string,
  property: string,
  from: number,
  to: number,
  durationUs: number,
) =>
  animate(id, target, durationUs, [
    track(property, key(0, from, "ease-in-out"), key(durationUs, to)),
  ]);
export const change = (id: string, property: string, literal: Scalar): Action => ({
  op: "set-object",
  id,
  property,
  value: { literal },
});
export const play = (id: string): Action => ({ op: "start", id });
export const transition = (
  id: string,
  target: string,
  event = "next",
  actions: Action[] = [],
  guard?: Transition["guard"],
): Transition => ({ id, target, event, actions, priority: 0, ...(guard ? { guard } : {}) });
export const state = (
  id: string,
  transitions: Transition[] = [],
  entry: Action[] = [],
  notesRef: string | null = null,
): StateDefinition => ({ id, transitions, entry, notesRef, exit: [], on: [] });
export const note = (id: string, script: string, instructions = "") => ({
  id,
  script,
  instructions,
  supplement: "",
});
export const node = (
  id: string,
  kind: ObjectDefinition["kind"],
  base: ObjectDefinition["base"] = {},
  extra: Partial<Omit<ObjectDefinition, "id" | "kind" | "base">> = {},
): ObjectDefinition => ({ id, kind, initial: true, base, ...extra });
export const rect = (
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
  order = 1,
) => node(id, "shape", { x, y, width, height, color }, { order });
export const text = (
  id: string,
  label: string,
  x: number,
  y: number,
  width: number,
  fontSize: number,
  color = "#162848",
  fontId = "jp",
) =>
  node(
    id,
    "text",
    { text: label, x, y, width, height: Math.ceil(fontSize * 1.55), fontSize, color },
    { paint: { fontId }, order: 10 },
  );
export const path = (id: string, d: string, color: string, strokeWidth = 3) =>
  node(id, "path", { color, strokeWidth }, { paint: { path: d } });
export const group = (id: string, x = 0, y = 0) => node(id, "group", { x, y });
export const image = (
  id: string,
  assetId: string,
  base: ObjectDefinition["base"],
  kind: "image" | "svg" = "image",
) => node(id, kind, base, { assetId });
export const camera = (centerX: number, centerY: number, zoom = 1) =>
  node("camera", "camera", { centerX, centerY, zoom });
export const screen = (o: ObjectDefinition): ObjectDefinition => ({ ...o, space: "screen" });
export const presets = {
  intro: "intro(prefix, title, width, height, background): screen title and paper",
  arrow: "arrow(id, x, y, width, color): horizontal world arrow",
  reveal: "reveal(id, target, durationUs): opacity 0 to 1",
  focus: "focus(id, fromX, toX, durationUs): pan camera",
  flow: "flow(id, target, fromX, toX, durationUs): repeating session motion",
};
export function intro(
  prefix: string,
  title: string,
  width: number,
  height: number,
  background = "#f6f4ed",
) {
  const size = Math.min(height / 9, (width * 0.84) / Math.max(1, [...title].length));
  return [
    screen(rect(prefix + "-paper", 0, 0, width, height, background, 0)),
    screen(text(prefix + "-title", title, width * 0.08, height * 0.41, width * 0.85, size)),
  ];
}
export const arrow = (id: string, x: number, y: number, width: number, color: string) =>
  node(
    id,
    "shape",
    { x, y, width, height: 16, color, strokeWidth: 3 },
    { paint: { shape: "arrow" }, order: 2 },
  );
export const reveal = (id: string, target: string, durationUs: number) =>
  motion(id, target, "opacity", 0, 1, durationUs);
export const focus = (id: string, fromX: number, toX: number, durationUs: number) =>
  motion(id, "camera", "centerX", fromX, toX, durationUs);
export function flow(id: string, target: string, from: number, to: number, durationUs: number) {
  return animate(id, target, durationUs, [track("x", key(0, from), key(durationUs, to))], {
    scope: "Session",
    count: null,
    historyTimePolicy: "continue",
  });
}
const digest = "a1e64c62e07d5554a98ce2ad2ec9ec1bd09c0f37ab8acc476981f8eae94e84fa";
export const japanese: CoreProject["assets"][number] = {
  id: "jp",
  path: "assets/" + digest + ".otf",
  bytes: 101336,
  sha256: digest,
  fontFamily: "Queue Sans",
  mime: "font/otf",
  license: "SIL OFL 1.1; see FONT-LICENSE.txt",
};
export function project(document: ProjectDocument) {
  compileProject(document);
  return document;
}
export function minimal({
  id = "talk",
  title = "発表タイトル",
  width = 1280,
  height = 720,
  entry = "start",
  background = "#f6f4ed",
  script = "はじめに",
} = {}) {
  return project({
    schemaVersion: 1,
    projectId: id,
    logicalViewport: { width, height },
    entryStateId: entry,
    objects: intro("intro", title, width, height, background),
    states: [state(entry, [], [], "intro")],
    notes: [note("intro", script)],
    assets: [japanese],
  });
}
