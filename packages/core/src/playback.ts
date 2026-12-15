import { ease } from "./evaluation.js";
import {
  type Matrix,
  multiply,
  rotation,
  samplePolyline,
  scaling,
  translation,
} from "./geometry.js";
import type { Animation, Element, Project, Scene, Style, Transform } from "./model.js";
import { cloneSamples, type Position, sequence } from "./sequence.js";
import { fail, finite, integer } from "./value.js";

export interface Cursor extends Position {
  elapsedUs: number;
  ended: boolean;
}
export const initial = (): Cursor => ({ scene: 0, step: 0, elapsedUs: 0, ended: false });
const base: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
const properties = Object.keys(base) as (keyof Transform)[];
const limit = 256;
interface Track {
  animation: Animation;
  start: number;
  end: number;
  duration: number;
  from: Transform;
  keys: (keyof Transform)[];
  count: number | undefined;
}
function sample(track: Track, phase: number): Partial<Transform> {
  const { from, animation: a } = track;
  const t = ease(a.easing ?? "linear", phase);
  const values: Partial<Transform> = {};
  for (const key of track.keys) {
    const end = a.to?.[key];
    if (end !== undefined) values[key] = t === 1 ? end : finite(from[key] + (end - from[key]) * t);
  }
  if (a.path) Object.assign(values, samplePolyline(a.path, t).position);
  return values;
}

// A step owns its loops. Only finite, non-cloned endpoints become the next base.
export function schedule(scene: Scene, viewport: Project["viewport"]) {
  const poses = new Map<string, Transform>();
  poses.set("camera", { ...base, x: viewport.width / 2, y: viewport.height / 2, ...scene.camera });
  for (const o of scene.objects) {
    const pose = { ...base };
    for (const key of properties) pose[key] = o[key] ?? base[key];
    poses.set(o.id, pose);
  }
  return scene.steps.map(({ animations }) => {
    const tracks: Track[] = [];
    const busy = new Map<string, number>();
    let finiteEnd = 0,
      peak = 0;
    for (const a of animations) {
      const prev = tracks.at(-1);
      if ((prev === undefined) !== (a.start === "click"))
        fail("step.start", "Only the first animation starts on click");
      const start = (a.start === "with" ? prev?.start : a.start === "after" ? prev?.end : 0) ?? 0;
      if (!Number.isFinite(start)) fail("step.infinite", "Cannot wait for an endless animation");
      const at = integer(start + (a.delayMs ?? 0) * 1000);
      const duration = a.durationMs * 1000;
      const count = a.repeat === "forever" ? undefined : (a.repeat ?? 1);
      const interval = a.cloneEveryMs === undefined ? duration : a.cloneEveryMs * 1000;
      const end = count === undefined ? Infinity : integer(at + (count - 1) * interval + duration);
      if (!duration && (a.cloneEveryMs || count !== 1))
        fail("step.duration", "Repeat needs positive duration");
      const from = poses.get(a.target) ?? fail("step.target", `Unknown target ${a.target}`);
      const keys = properties.filter((k) => a.to?.[k] !== undefined);
      if (a.path) {
        if (keys.includes("x") || keys.includes("y"))
          fail("step.path", "Path already controls position");
        samplePolyline(a.path, 0);
        keys.push("x", "y");
      }
      if (!keys.length) fail("step.empty", "Specify to or path");
      if (a.target === "camera" && keys.some((k) => k === "rotation" || k === "opacity"))
        fail("step.camera", "Camera supports x, y and scale");
      if (a.cloneEveryMs) peak += Math.min(count ?? Infinity, Math.ceil(duration / interval));
      if (peak > limit) fail("clone.budget", "Step exceeds 256 simultaneous clones");
      for (const key of a.cloneEveryMs ? ["clone"] : keys) {
        const slot = `${a.target}.${key}`;
        if ((busy.get(slot) ?? 0) > at) fail("step.overlap", `Overlapping writes to ${slot}`);
        busy.set(slot, end);
      }
      const track = { animation: a, start: at, end, duration, from, keys, count };
      tracks.push(track);
      if (Number.isFinite(end)) {
        finiteEnd = Math.max(finiteEnd, end);
        if (!a.cloneEveryMs) poses.set(a.target, { ...from, ...sample(track, 1) });
      }
    }
    return { tracks, finiteEnd };
  });
}

type Timeline = ReturnType<typeof schedule>;
const timelines = new WeakMap<Scene, Timeline>();
function timeline(d: Project, position: Position) {
  const scene = d.scenes[integer(position.scene)];
  if (!scene || integer(position.step) > scene.steps.length)
    fail("position.invalid", "Invalid scene or step");
  let plan = timelines.get(scene);
  if (!plan) {
    plan = schedule(scene, d.viewport);
    timelines.set(scene, plan);
  }
  return { scene, plan };
}
export function move(d: Project, current: Cursor, action: "next" | "back"): Cursor {
  const dest = sequence(d.scenes).move(current, action);
  if (!dest) {
    const { plan } = timeline(d, current);
    return {
      ...current,
      ended: true,
      elapsedUs: Math.max(current.elapsedUs, plan[current.step - 1]?.finiteEnd ?? 0),
    };
  }
  if (dest.scene === current.scene && dest.step === current.step) return current;
  const { plan } = timeline(d, dest);
  return {
    ...dest,
    elapsedUs: action === "back" ? (plan[dest.step - 1]?.finiteEnd ?? 0) : 0,
    ended: false,
  };
}
export interface NodeSample {
  object: Element;
  paint: Style;
  screen: Matrix;
  opacity: number;
  clone: number | undefined;
}
export function frameAt(d: Project, pos: Position, elapsedUs: number) {
  integer(elapsedUs);
  const { scene, plan } = timeline(d, pos);
  const changes = new Map<string, Partial<Transform>>();
  const clones = new Map<string, { index: number; pose: Partial<Transform> }[]>();
  for (let i = 0; i < pos.step; i++) {
    const active = i === pos.step - 1;
    for (const tr of plan[i]?.tracks ?? []) {
      const { animation: a, count, duration, start, end } = tr;
      const time = active ? elapsedUs - start : end - start;
      if (time < 0 || (!active && count === undefined)) continue;
      if (a.cloneEveryMs) {
        if (active && time < end - start)
          clones.set(
            a.target,
            cloneSamples(time, duration, a.cloneEveryMs * 1000, limit, count).map(
              ({ index, localUs }) => ({ index, pose: sample(tr, localUs / duration) }),
            ),
          );
        continue;
      }
      const phase = !active || elapsedUs >= end ? 1 : (time % duration) / duration;
      changes.set(a.target, { ...changes.get(a.target), ...sample(tr, phase) });
    }
  }
  const { width, height } = d.viewport;
  const camera = {
    ...base,
    x: width / 2,
    y: height / 2,
    ...scene.camera,
    ...changes.get("camera"),
  };
  const world = multiply(
    translation(width / 2, height / 2),
    multiply(scaling(camera.scale), translation(-camera.x, -camera.y)),
  );
  const styles = new Map(d.styles.map((s) => [s.id, s]));
  const nodes: NodeSample[] = [];
  function draw(objects: Element[], fixed: boolean) {
    const children = new Map<string, Element[]>();
    for (const o of objects) {
      const key = o.parent ?? "";
      const list = children.get(key) ?? [];
      list.push(o);
      children.set(key, list);
    }
    function visit(
      o: Element,
      parent: Matrix,
      alpha: number,
      clone?: number,
      pose?: Partial<Transform>,
    ) {
      if (o.template && !pose) {
        for (const c of clones.get(o.id) ?? []) visit(o, parent, alpha, c.index, c.pose);
        return;
      }
      const p = { ...base, ...o, ...(fixed ? {} : changes.get(o.id)), ...pose };
      const opacity = alpha * p.opacity;
      if (!opacity) return;
      const screen = multiply(
        parent,
        multiply(translation(p.x, p.y), multiply(rotation(p.rotation), scaling(p.scale))),
      );
      if (o.kind === "group") {
        for (const child of children.get(o.id) ?? []) visit(child, screen, opacity, clone);
      } else
        nodes.push({
          object: o,
          paint: { ...styles.get(o.style ?? ""), ...o },
          screen,
          opacity,
          clone,
        });
    }
    for (const o of children.get("") ?? [])
      visit(o, fixed || o.space === "screen" ? scaling(1) : world, 1);
  }
  const overrides = new Map(scene.layers?.map((x) => [x.id, x.visible]));
  const layers = d.layers.filter((l) => overrides.get(l.id) ?? l.visible ?? true);
  for (const l of layers) if (l.placement === "back") draw(l.objects, true);
  draw(scene.objects, false);
  for (const l of layers) if (l.placement === "front") draw(l.objects, true);
  return { width, height, background: scene.background ?? "#ffffff", camera, nodes };
}
export type Frame = ReturnType<typeof frameAt>;
