import { type Anchor, connectorPoints, groupAnchor } from "./connector.js";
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
// localUs is the time within one cycle, including the exact final endpoint.
export function trackValues(track: Track, localUs: number): Partial<Transform> {
  const { animation: a, from, duration } = track;
  const time = Math.max(0, Math.min(duration, localUs));
  const keys = a.keyframes ?? [];
  let lo = 0,
    hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((keys[mid]?.atMs ?? 0) * 1000 < time) lo = mid + 1;
    else hi = mid;
  }
  const prev = keys[lo - 1],
    next = keys[lo];
  const start = prev ? prev.atMs * 1000 : 0,
    end = next ? next.atMs * 1000 : duration;
  const t = ease(a.easing ?? "linear", end === start ? 1 : (time - start) / (end - start));
  const values: Partial<Transform> = {};
  for (const key of track.keys) {
    const first = prev?.to[key] ?? from[key],
      last = next?.to[key] ?? a.to?.[key];
    if (last !== undefined) values[key] = t === 1 ? last : finite(first + (last - first) * t);
  }
  if (a.path)
    Object.assign(
      values,
      samplePolyline(a.path, ease(a.easing ?? "linear", duration ? time / duration : 1)).position,
    );
  return values;
}

// Endpoints are sparse. Store at most one pose per changed target and step,
// without making a copy of all objects at every step boundary.
type Endpoints = Map<string, { step: number; pose: Transform }[]>;
function before(endpoints: Endpoints, target: string, step: number) {
  const entries = endpoints.get(target);
  if (!entries || step <= 1) return;
  let lo = 0,
    hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((entries[mid]?.step ?? Infinity) < step) lo = mid + 1;
    else hi = mid;
  }
  return entries[lo - 1]?.pose;
}

export function schedule(scene: Scene, viewport: Project["viewport"]) {
  return buildPlan(scene, viewport);
}

// A step owns its loops. Only finite, non-cloned endpoints become the next base.
function buildPlan(scene: Scene, viewport: Project["viewport"], endpoints?: Endpoints) {
  const poses = new Map<string, Transform>();
  poses.set("camera", { ...base, x: viewport.width / 2, y: viewport.height / 2, ...scene.camera });
  for (const o of scene.objects) {
    const pose = { ...base };
    for (const key of properties) pose[key] = o[key] ?? base[key];
    poses.set(o.id, pose);
  }
  const names = new Set<string>();
  for (const view of scene.views ?? []) {
    if (!view.name.trim() || names.has(view.name))
      fail("view.name", "Camera views need distinct names");
    names.add(view.name);
  }
  return scene.steps.map(({ animations }, index) => {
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
      let previous = 0;
      for (const frame of a.keyframes ?? []) {
        if (frame.atMs <= previous || frame.atMs >= a.durationMs)
          fail("keyframe.time", "Keys must be ordered strictly inside the animation");
        if (
          !keys.length ||
          Object.keys(frame.to).length !== keys.length ||
          keys.some((k) => frame.to[k] === undefined)
        )
          fail("keyframe.keys", "Every key must match the endpoint properties");
        previous = frame.atMs;
      }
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
        if (!a.cloneEveryMs) {
          const pose = { ...from, ...trackValues(track, duration) };
          poses.set(a.target, pose);
          if (endpoints) {
            const entries = endpoints.get(a.target) ?? [];
            const last = entries.at(-1);
            if (last?.step === index + 1) last.pose = pose;
            else entries.push({ step: index + 1, pose });
            endpoints.set(a.target, entries);
          }
        }
      }
    }
    const end = tracks.some((track) => track.end === Infinity) ? Infinity : finiteEnd;
    return { tracks, finiteEnd, end };
  });
}

type Timeline = ReturnType<typeof schedule>;
const timelines = new WeakMap<
  Scene,
  { width: number; height: number; plan: Timeline; endpoints: Endpoints }
>();
function timeline(d: Project, position: Position) {
  const scene = d.scenes[integer(position.scene)];
  if (!scene || integer(position.step) > scene.steps.length)
    fail("position.invalid", "Invalid scene or step");
  // The initial camera pose depends on the viewport, even for a shared scene.
  const { width, height } = d.viewport;
  let cached = timelines.get(scene);
  if (!cached || cached.width !== width || cached.height !== height) {
    const endpoints: Endpoints = new Map();
    cached = { width, height, plan: buildPlan(scene, d.viewport, endpoints), endpoints };
    timelines.set(scene, cached);
  }
  return { scene, plan: cached.plan, endpoints: cached.endpoints };
}

// An endless loop extends playback, but Back settles only the finite tracks.
export function stepTiming(d: Project, position: Position) {
  const step = timeline(d, position).plan[position.step - 1];
  return { end: step?.end ?? 0, finiteEnd: step?.finiteEnd ?? 0 };
}
export function move(d: Project, current: Cursor, action: "next" | "back"): Cursor {
  const dest = sequence(d.scenes).move(current, action);
  if (!dest) {
    return {
      ...current,
      ended: true,
      elapsedUs: Math.max(current.elapsedUs, stepTiming(d, current).finiteEnd),
    };
  }
  if (dest.scene === current.scene && dest.step === current.step) return current;
  return {
    ...dest,
    elapsedUs: action === "back" ? stepTiming(d, dest).finiteEnd : 0,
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
  const { scene, plan, endpoints } = timeline(d, pos);
  const changes = new Map<string, Partial<Transform>>();
  const clones = new Map<string, { index: number; pose: Partial<Transform> }[]>();
  for (const tr of plan[pos.step - 1]?.tracks ?? []) {
    const { animation: a, count, duration, start, end } = tr;
    const time = elapsedUs - start;
    if (time < 0) continue;
    if (a.cloneEveryMs) {
      if (elapsedUs < end)
        clones.set(
          a.target,
          cloneSamples(time, duration, a.cloneEveryMs * 1000, limit, count).map(
            ({ index, localUs }) => ({ index, pose: trackValues(tr, localUs) }),
          ),
        );
      continue;
    }
    const localUs = elapsedUs >= end ? duration : time % duration;
    changes.set(a.target, { ...changes.get(a.target), ...trackValues(tr, localUs) });
  }
  const { width, height } = d.viewport;
  const camera = {
    ...base,
    x: width / 2,
    y: height / 2,
    ...scene.camera,
    ...before(endpoints, "camera", pos.step),
    ...changes.get("camera"),
  };
  const world = multiply(
    translation(width / 2, height / 2),
    multiply(scaling(camera.scale), translation(-camera.x, -camera.y)),
  );
  const styles = new Map(d.styles.map((s) => [s.id, s]));
  const nodes: NodeSample[] = [];
  function draw(objects: Element[], fixed: boolean) {
    const connected = objects.some((o) => o.connection);
    const anchors = new Map<string, Anchor>(),
      links: number[] = [];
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
      const p = {
        ...base,
        ...o,
        ...(!fixed && before(endpoints, o.id, pos.step)),
        ...(!fixed && changes.get(o.id)),
        ...pose,
      };
      const opacity = alpha * p.opacity;
      if (!opacity) return;
      const screen = multiply(
        parent,
        multiply(translation(p.x, p.y), multiply(rotation(p.rotation), scaling(p.scale))),
      );
      if (o.connection) links.push(nodes.length);
      else if (connected && clone === undefined && o.kind !== "group")
        anchors.set(o.id, { object: o, screen });
      if (o.kind === "group") {
        const members = children.get(o.id) ?? [];
        for (const child of members) visit(child, screen, opacity, clone);
        if (connected && clone === undefined) groupAnchor(o, screen, members, anchors);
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
    for (let i = links.length - 1; i >= 0; i--) {
      const index = links[i]!,
        n = nodes[index]!;
      const points = connectorPoints(n.object.connection!, anchors, n.screen);
      if (points) n.object = { ...n.object, points };
      else nodes.splice(index, 1);
    }
  }
  const overrides = new Map(scene.layers?.map((x) => [x.id, x.visible]));
  const layers = d.layers.filter((l) => overrides.get(l.id) ?? l.visible ?? true);
  for (const l of layers) if (l.placement === "back") draw(l.objects, true);
  draw(scene.objects, false);
  for (const l of layers) if (l.placement === "front") draw(l.objects, true);
  return { width, height, background: scene.background ?? "#ffffff", camera, nodes };
}
export type Frame = ReturnType<typeof frameAt>;

// A single sample is sufficient once all tracks in this step have finished.
export function hasMotion(d: Project, position: Position, elapsedUs: number): boolean {
  return stepTiming(d, position).end > elapsedUs;
}
