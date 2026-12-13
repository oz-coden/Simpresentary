import {
  effectiveImageId,
  frameSignature,
  resolveDisplay,
  traceFrame,
} from "@simpresentary/browser";
import {
  animationDelay,
  canonical,
  hash,
  initialTemporal,
  multiply,
  PROPERTY_DEFAULTS,
  PROPERTY_TYPES,
  ratCompare,
  rational,
  resolveFrame,
  rotation,
  samplePolyline,
  samplePosition,
  scaling,
  span,
  translation,
  validateContribution,
  validatePath,
  validateProperty,
  validateRate,
} from "@simpresentary/core";
import {
  bool,
  digest,
  id,
  mode,
  optional,
  positive,
  record,
  shape,
  str,
  uint,
  visit,
} from "./fields.mjs";
import { fixedKeys } from "./projection.mjs";

function check(ok) {
  if (!ok) throw Error("projection.invalid");
}
const finite = Number.isFinite;
const range = (min, max) => (x) => Number.isSafeInteger(x) && x >= min && x <= max;
const oneOf =
  (...values) =>
  (x) =>
    values.includes(x);
const unit = (x) => finite(x) && x >= 0 && x <= 1;
const size = (x) => finite(x) && x > 0 && x <= 100000;
const text = (max) => (x) => str(x) && [...x].length <= max;
const array =
  (f, min = 0, max = 10000) =>
  (xs) =>
    Array.isArray(xs) && xs.length >= min && xs.length <= max && xs.every(f);
const uid = (prefix) => (x) =>
  str(x) && x[0] === prefix && /^[1-9]\d*$/.test(x.slice(1)) && positive(Number(x.slice(1)));
const objectUid = uid("o"),
  animationUid = uid("a");
const kind = oneOf("group", "shape", "path", "image", "svg", "text", "camera");
const easing = (x) =>
  oneOf("linear", "hold", "ease-in", "ease-out", "ease-in-out")(x) || array(unit, 4, 4)(x);
const order = range(0, 100000);
const weight = range(100, 900);
const color = (x) => {
  validateProperty("color", x);
  return true;
};
const point = (p) => shape(p, { x: finite, y: finite });
const paint = (p) =>
  shape(
    p,
    {},
    {
      shape: oneOf("rect", "ellipse", "line", "arrow"),
      fill: color,
      stroke: color,
      path: (x) => {
        check(text(100000)(x));
        validatePath(x);
        return true;
      },
      points: array(point, 2),
      fit: oneOf("contain", "cover", "stretch"),
      clip: bool,
      fontId: id,
      fontWeight: weight,
      align: oneOf("left", "center", "right"),
      spans: array(
        (s) =>
          shape(
            s,
            { start: uint, end: uint },
            { color, weight, size: (x) => size(x) && x <= 10000 },
          ) && s.start < s.end,
        0,
        1000,
      ),
    },
  );
const objectDefinition = (o) =>
  shape(
    o,
    { id, kind },
    {
      parentId: id,
      space: oneOf("world", "screen"),
      order,
      assetId: id,
      paint,
      anchor: (a) => shape(a, { x: unit, y: unit }),
      referenceSize: (a) => shape(a, { width: size, height: size }),
      semantic: (a) => shape(a, { role: text(80), label: text(10000), order }),
      pathBinding: (a) => shape(a, { pathId: id, rotate: bool }),
    },
  );
const asset = (a) =>
  shape(
    a,
    {
      id,
      sha256: digest,
      bytes: range(1, 33554432),
      mime: oneOf(
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/svg+xml",
        "font/ttf",
        "font/otf",
        "font/woff2",
      ),
    },
    { fontFamily: (x) => str(x) && /^[A-Za-z0-9 _-]{1,80}$/.test(x) },
  ) &&
  (!a.mime.startsWith("font/") || !!a.fontFamily);
const property = (p) => id(p) && Object.hasOwn(PROPERTY_TYPES, p);
const slot = {
  property,
  composition: oneOf("Replace", "Add", "Multiply"),
  priority: range(-100000, 100000),
};
function animationDefinition(a) {
  if (
    !shape(a, {
      id,
      targetId: id,
      durationUs: positive,
      gapUs: uint,
      count: optional(range(1, 1000000)),
      alternate: bool,
      fill: oneOf("hold", "restore"),
      phaseUs: Number.isSafeInteger,
      rate: pair,
      direction: oneOf("normal", "reverse"),
      stateScope: bool,
      captureUs: uint,
      fixedKeys: digest,
      slots: array(
        (s) =>
          shape(s, { ...slot, captureEasing: optional(easing), initialHash: optional(digest) }) &&
          (s.initialHash === null) === (s.captureEasing === null) &&
          (s.composition === "Replace" || PROPERTY_TYPES[s.property] === "number"),
        1,
        100,
      ),
    })
  )
    return false;
  span(a);
  return (
    positive(a.durationUs + a.gapUs) &&
    a.captureUs <= a.durationUs &&
    a.captureUs === samplePosition(a, initialTemporal(a, 0)) &&
    new Set(a.slots.map((t) => t.property)).size === a.slots.length &&
    ((a.captureUs !== 0 && a.captureUs !== a.durationUs) ||
      a.slots.every((s) => s.captureEasing !== null))
  );
}
function index(rows) {
  const map = new Map(rows.map((row) => [row.id, row]));
  check(map.size === rows.length);
  return map;
}
function parents(o, get) {
  if (o.kind === "camera") check(!o.parentId && o.space !== "screen");
  if (o.parentId) check(o.space === undefined);
  // A cycle necessarily exceeds the same depth bound as Project v1.
  for (let depth = 0; o.parentId; depth++) {
    o = get(o.parentId);
    check(depth < 32 && o?.kind === "group");
  }
}
function assetRef(key, idx) {
  check(id(key) && (!idx || idx.assets.get(key)?.mime.startsWith("image/")));
}
function freeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
}
// Only a freshly decoded, identity-checked welcome reaches this boundary. No
// index is addressable by a peer-supplied digest or retained across reconnects.
const scenes = new WeakMap();
export function registerScene(scene) {
  const dimension = range(1, 16384);
  check(
    shape(scene, {
      objects: array(objectDefinition),
      animations: array(animationDefinition),
      assets: array(asset),
      logicalViewport: (v) => shape(v, { width: dimension, height: dimension }),
    }),
  );
  const idx = {
    objects: index(scene.objects),
    animations: index(scene.animations),
    assets: index(scene.assets),
    definition: scene,
  };
  check(scene.assets.reduce((n, a) => n + a.bytes, 0) <= 256 * 1024 * 1024);
  const routes = new Set();
  for (const o of scene.objects) {
    parents(o, (key) => idx.objects.get(key));
    if (o.assetId) assetRef(o.assetId, idx);
    if (o.paint?.fontId) check(idx.assets.get(o.paint.fontId)?.mime.startsWith("font/"));
    if (o.pathBinding && !routes.has(o.pathBinding.pathId)) {
      const points = idx.objects.get(o.pathBinding.pathId)?.paint?.points;
      check(points);
      samplePolyline(points, 0);
      routes.add(o.pathBinding.pathId);
    }
  }
  for (const a of scene.animations) check(idx.objects.has(a.targetId));
  freeze(scene);
  scenes.set(scene, idx);
  return true;
}

function properties(p, idx, resolved = false) {
  check(record(p));
  if (resolved) check(Object.keys(PROPERTY_DEFAULTS).every((key) => Object.hasOwn(p, key)));
  for (const [k, v] of Object.entries(p)) {
    check(property(k));
    validateProperty(k, v);
    if (k === "assetId" && !(resolved && v === "")) assetRef(v, idx);
  }
}
const pair = (x) => array(Number.isSafeInteger, 2, 2)(x) && x[1] > 0;
function temporal(t, c, def) {
  check(
    shape(t, {
      anchorC: uint,
      life: pair,
      sample: pair,
      rate: pair,
      direction: oneOf("normal", "reverse"),
      paused: bool,
      status: oneOf("active", "completed"),
      completed: bool,
    }),
  );
  check(t.anchorC === c && t.life[0] >= 0 && t.completed === (t.status === "completed"));
  validateRate(t.rate);
  for (const r of [t.life, t.sample]) {
    const [n, d] = rational(...r);
    check(r[0] === n && r[1] === d);
  }
  if (!def) return;
  const end = span(def);
  // An evaluated active instance may be at its endpoint while completion is pending.
  if (end !== null) check(ratCompare(t.life, [end, 1]) <= 0);
  if (t.completed) check(end !== null && def.fill === "hold" && ratCompare(t.life, [end, 1]) === 0);
}
const keyframe = (k) => shape(k, { offsetUs: uint, value: () => true, easing });
function tracks(a, def, idx) {
  const names = new Set();
  const slots = new Set(a.captureSlots);
  const ordered = (xs) => xs.every((x, i) => x < a.tracks.length && (!i || x > xs[i - 1]));
  if (a.released) check(a.released.length < a.tracks.length && ordered(a.released));
  // Retarget releases all unselected slots. Selected ones may themselves
  // have been released later, without discarding the original capture.
  if (a.captureSlots)
    check(
      ordered(a.captureSlots) &&
        a.released &&
        a.tracks.every((_, i) => slots.has(i) || a.released.includes(i)),
    );
  if (def) check(a.tracks.length === def.slots.length);
  let duration = def?.durationUs;
  for (const [i, t] of a.tracks.entries()) {
    check(shape(t, { ...slot, keys: array(keyframe, 2, 10001) }) && !names.has(t.property));
    names.add(t.property);
    const binding = def?.slots[i];
    if (binding)
      check(
        t.property === binding.property &&
          t.composition === binding.composition &&
          t.priority === binding.priority,
      );
    let last = -1,
      previous,
      captured = false;
    for (const k of t.keys) {
      check(k.offsetUs > last);
      validateContribution(t.property, t.composition, k.value);
      const initial = binding && k.offsetUs === def.captureUs;
      if (
        t.property === "assetId" &&
        !(initial && slots.has(i) && k.value === PROPERTY_DEFAULTS.assetId)
      )
        assetRef(k.value, idx);
      if (initial) {
        if (!slots.has(i)) check(binding.initialHash === hash(k.value));
        captured = true;
        check(JSON.stringify(k.easing) === JSON.stringify(binding.captureEasing ?? previous));
      }
      previous = k.easing;
      last = k.offsetUs;
    }
    duration ??= last;
    check(t.keys[0].offsetUs === 0 && last === duration);
    if (binding) {
      if (binding.captureEasing !== null || slots.has(i)) check(captured);
      if (!captured || binding.captureEasing !== null) check(t.keys.length <= 10000);
    }
  }
  if (def) check(fixedKeys(a.tracks, def.captureUs) === def.fixedKeys);
}
// A predicted display sample may reveal a different set of images than the
// publication. Both checks use the actual resolved nodes, including ancestors.
export function checkFrameImages(frame, requireImage) {
  for (const n of frame.nodes)
    if ((n.kind === "image" || n.kind === "svg") && n.visible && n.opacity !== 0)
      requireImage(effectiveImageId(n));
}
function drawable(frame, idx) {
  checkFrameImages(frame, (key) => assetRef(key, idx));
  return frame;
}
function view(v, idx) {
  check(
    shape(v, {
      sessionUs: uint,
      contentUs: uint,
      visitUid: visit,
      objects: record,
      animations: record,
    }) && v.contentUs <= v.sessionUs,
  );
  const objects = Object.entries(v.objects),
    uids = new Map(),
    ordinals = new Set();
  check(objects.length <= 10000);
  let cameras = 0;
  for (const [k, o] of objects) {
    check(
      shape(o, { id, uid: objectUid, kind, parentId: optional(id), base: record }) &&
        k === o.id &&
        !uids.has(o.uid),
    );
    if (idx) {
      const def = idx.objects.get(k);
      check(def?.kind === o.kind && (def.parentId ?? null) === o.parentId);
    }
    uids.set(o.uid, k);
    if (o.kind === "camera") check(++cameras === 1);
    properties(o.base, idx);
  }
  for (const [, o] of objects)
    parents(o, (key) => (Object.hasOwn(v.objects, key) ? v.objects[key] : null));
  for (const [k, a] of Object.entries(v.animations)) {
    check(
      shape(
        a,
        {
          uid: animationUid,
          targetId: id,
          definitionId: id,
          startOrdinal: positive,
          temporal: record,
          tracks: array(record, 1, 100),
        },
        { released: array(uint, 0, 100), captureSlots: array(uint, 1, 100) },
      ) &&
        a.uid === k &&
        Object.hasOwn(v.objects, a.targetId) &&
        !ordinals.has(a.startOrdinal),
    );
    ordinals.add(a.startOrdinal);
    const def = idx?.animations.get(a.definitionId);
    if (idx) check(def?.targetId === a.targetId);
    temporal(a.temporal, v.contentUs, def);
    tracks(a, def, idx);
  }
  // Exercise the same composition and finite geometry constraints before ACK.
  return { uids, frame: idx && drawable(resolveFrame(idx, v), idx) };
}

// A pure forward edge only starts State animations. Compare against both
// independent endpoints, even when no animated channels are public.
function endpoints(e, restored, initial, idx) {
  const trace = e.trace,
    v = trace.view;
  check(frameSignature(restored) === frameSignature(initial));
  for (const a of Object.values(v.animations)) {
    const def = idx.animations.get(a.definitionId);
    check(
      def.stateScope &&
        def.count === 1 &&
        def.fill === "hold" &&
        !a.released &&
        !a.captureSlots &&
        a.tracks.every((t) => t.composition === "Replace" && typeof t.keys[0].value === "number") &&
        canonical(a.temporal) === canonical(initialTemporal(def, v.contentUs)) &&
        (animationDelay(a.temporal, def) ?? 0) <= trace.durationUs,
    );
  }
  const end = drawable(traceFrame(idx, trace, e.cursorUs), idx);
  const nodes = new Map(end.nodes.map((n) => [n.id, n]));
  for (const key of ["id", "zoom", "rotationDeg", "centerX", "centerY"])
    check(end.camera[key] === e.source.camera[key]);
  for (const entry of e.source.forward) {
    const a = v.animations[entry.uid],
      node = nodes.get(a.targetId);
    if (!node) check(a.targetId === end.camera.id && entry.values.length === 0);
    else
      check(
        entry.values.length === a.tracks.length &&
          a.tracks.every((t, i) => entry.values[i] === node.properties[t.property]),
      );
  }
}
function effect(e, s, { uids, frame }, idx) {
  check(
    shape(
      e,
      {
        id: positive,
        startT: uint,
        durationUs: range(1, 60000000),
        mode,
        targets: array(id),
        easing,
        source: (y) =>
          shape(
            y,
            {
              camera: record,
              nodes: array((n) => shape(n, { uid: objectUid, properties: record })),
            },
            {
              forward: array((a) =>
                shape(a, {
                  uid: animationUid,
                  definitionId: id,
                  startOrdinal: positive,
                  values: array(finite, 0, 100),
                }),
              ),
            },
          ),
      },
      {
        cursorUs: positive,
        trace: (y) => shape(y, { startT: uint, durationUs: range(1, 60000000), view: record }),
      },
    ),
  );
  const elapsed = s.t - e.startT,
    targets = new Set(e.targets);
  check(elapsed >= 0 && elapsed < e.durationUs && targets.size === e.targets.length);
  for (const key of targets) check(Object.hasOwn(s.view.objects, key));
  const camera = e.source.camera;
  check(
    shape(camera, {
      id: optional(id),
      centerX: finite,
      centerY: finite,
      zoom: finite,
      rotationDeg: finite,
      matrix: array(finite, 6, 6),
    }),
  );
  for (const name of ["zoom", "centerX", "centerY"]) validateProperty(name, camera[name]);
  if (idx) {
    if (camera.id !== null) check(idx.objects.get(camera.id)?.kind === "camera");
    const { width, height } = idx.definition.logicalViewport;
    const matrix = multiply(
      multiply(
        multiply(translation(width / 2, height / 2), scaling(camera.zoom)),
        rotation(-camera.rotationDeg),
      ),
      translation(-camera.centerX, -camera.centerY),
    );
    // Node and the displaying browser can use different trigonometric implementations.
    check(
      camera.matrix.every(
        (x, i) => Math.abs(x - matrix[i]) <= 1e-7 * Math.max(1, Math.abs(matrix[i])),
      ),
    );
  }
  if (e.mode === "Reverse") {
    const trace = e.trace;
    check(
      e.cursorUs === e.durationUs &&
        trace &&
        trace.durationUs >= e.cursorUs &&
        e.startT - trace.startT >= e.cursorUs &&
        trace.view.sessionUs === trace.startT &&
        e.easing === "linear" &&
        e.source.nodes.length === 0,
    );
    const initial = view(trace.view, idx);
    check(
      e.cursorUs === Math.min(trace.durationUs, e.startT - trace.startT) &&
        uint(trace.view.contentUs + e.cursorUs) &&
        trace.view.visitUid !== s.view.visitUid &&
        initial.uids.size === uids.size &&
        !Object.keys(s.view.animations).length,
    );
    // The controller targets exactly the restored public frame nodes.
    // Cameras participate in the object/endpoint checks, never in targets.
    for (const o of Object.values(s.view.objects)) {
      const start = trace.view.objects[o.id];
      check(
        initial.uids.get(o.uid) === o.id &&
          start.kind === o.kind &&
          start.parentId === o.parentId &&
          canonical(start.base) === canonical(o.base),
      );
      if (o.kind !== "camera") check(targets.delete(o.id));
    }
    check(!targets.size && e.source.forward);
    const remaining = new Set(Object.keys(trace.view.animations));
    for (const entry of e.source.forward) {
      const a = trace.view.animations[entry.uid];
      check(
        remaining.delete(entry.uid) &&
          entry.definitionId === a.definitionId &&
          entry.startOrdinal === a.startOrdinal,
      );
    }
    check(!remaining.size);
    const offsetUs = e.cursorUs - elapsed;
    if (idx) {
      endpoints(e, frame, initial.frame, idx);
      // At elapsed zero, endpoints already checked this exact sample.
      if (elapsed > 0) drawable(traceFrame(idx, trace, offsetUs), idx);
    }
    return trace.view.contentUs + offsetUs;
  }
  check(!e.trace && !e.cursorUs && !e.source.forward);
  for (const n of e.source.nodes) {
    check(targets.delete(uids.get(n.uid)));
    properties(n.properties, idx, true);
  }
  if (camera.id !== null && camera.id === frame?.camera.id) targets.delete(camera.id);
  if (!idx && camera.id !== null) targets.delete(camera.id);
  if (idx)
    drawable(
      resolveDisplay(
        idx,
        frame,
        e,
        s.t,
        () => structuredClone(s.view),
        () => check(false),
      ),
      idx,
    );
  check(!targets.size);
  return null;
}
export function validateDisplay(s, scene) {
  const idx = scenes.get(scene);
  // Stateless protocol tests may inspect local fields without a welcome.
  // The browser always supplies its connection's frozen welcome definition.
  if (scene !== undefined) check(idx);
  const logical = view(s.view, idx);
  const sample = s.effect && effect(s.effect, s, logical, idx);
  if (Object.hasOwn(s, "visual")) {
    const x = s.visual,
      e = s.effect;
    check(
      e
        ? x &&
            x.mode === e.mode &&
            x.viewEffectId === e.id &&
            x.durationUs === e.durationUs &&
            x.sessionOffsetUs === s.t - e.startT &&
            x.traceSampleUs === sample
        : x === null,
    );
  }
}
