import { trackValues } from "@simpresentary/core";

// Editing rules operate on Studio's draft, never on DOM controls or the
// committed scene used to compute the current timeline.
export function modesFor(scene, id) {
  if (id === "camera") return ["camera"];
  const obj = scene.objects.find((o) => o.id === id);
  if (!obj) return [];
  if (obj.connection) return ["fade"];
  const modes = obj.template ? [] : ["move", "rotate", "zoom", "fade", "path"];
  const connected = scene.objects.some((o) => o.connection?.from === id || o.connection?.to === id);
  const animated = scene.steps.some((step) => step.animations.some((a) => a.target === id));
  if (!obj.parent && !connected && (obj.template || !animated)) modes.push("clone");
  return modes;
}

export function insertionPoint(tracks) {
  const last = tracks.at(-1);
  if (!last) return { start: "click", ms: 0 };
  return Number.isFinite(last.end)
    ? { start: "after", ms: last.end / 1000 }
    : { start: "with", ms: last.start / 1000 };
}

export function addMotion(scene, animations, id, mode, start, viewport) {
  if (!modesFor(scene, id).includes(mode)) throw Error("motion.target");
  const o = scene.objects.find((o) => o.id === id);
  if (mode === "clone") o.template = true;
  return animations.push({ target: id, start, ...preset(mode, o ?? scene.camera, viewport) }) - 1;
}

export function removeMotion(scene, animations, animation) {
  const index = animations.indexOf(animation);
  if (index < 0) throw Error("motion.missing");
  animations.splice(index, 1);
  if (animations.length) animations[0].start = "click";
  if (
    animation.cloneEveryMs &&
    !scene.steps.some((step) => step.animations.some((a) => a.target === animation.target))
  )
    delete scene.objects.find((o) => o.id === animation.target).template;
}

export function addWaypoint(animation, i) {
  const a = animation.path[i],
    b = animation.path[i + 1] ?? { x: a.x + 200, y: a.y };
  animation.path.splice(i + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
}

export function setMotionValue(animation, track, key, value, atMs) {
  const dest =
    atMs === undefined
      ? animation
      : (animation.keyframes?.find((k) => k.atMs === atMs) ?? insertKey(animation, track, atMs));
  dest.to[key] = value;
}

export function saveView(scene, track, name) {
  const { x, y, scale } = { ...track.from, ...track.animation.to };
  scene.views ??= [];
  scene.views.push({ name, x, y, scale });
}
export function applyView(animation, from, pose) {
  animation.to = { ...pose };
  for (const key of animation.keyframes ?? [])
    key.to = { x: from.x, y: from.y, scale: from.scale, ...key.to };
}
function preset(kind, o, viewport) {
  const x = o?.x ?? viewport.width / 2,
    y = o?.y ?? viewport.height / 2;
  if (kind === "clone" || kind === "path") {
    return {
      path: [
        { x, y },
        { x: x + 240, y },
      ],
      durationMs: 2000,
      ...(kind === "clone" ? { repeat: "forever", cloneEveryMs: 400 } : {}),
    };
  }
  const to = {
    move: { x: x + 200, y },
    rotate: { rotation: (o?.rotation ?? 0) + 360 },
    fade: { opacity: 0 },
    zoom: { scale: (o?.scale ?? 1) * 1.5 },
    camera: { x, y, scale: o?.scale ?? 1 },
  };
  return { to: to[kind], durationMs: 600 };
}
export function insertKey(a, tr, atMs) {
  const values = trackValues(tr, atMs * 1000);
  const key = { atMs, to: Object.fromEntries(Object.keys(a.to).map((k) => [k, values[k]])) };
  a.keyframes ??= [];
  a.keyframes.push(key);
  a.keyframes.sort((a, b) => a.atMs - b.atMs);
  return key;
}
