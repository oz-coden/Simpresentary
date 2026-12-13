import { initialTemporal, span } from "./animation.js";
import type {
  AnimationDefinition,
  AnimationInstance,
  Composition,
  CoreProject,
  ScalarType,
  Temporal,
  Track,
} from "./model.js";
import { PROPERTY_TYPES, validateContribution, validateProperty } from "./model.js";
import { copy, fail, finite, integer, type Scalar } from "./value.js";

export type Easing =
  | "linear"
  | "hold"
  | "ease-in"
  | "ease-out"
  | "ease-in-out"
  | [number, number, number, number];
export function ease(type: Easing, t: number): number {
  finite(t);
  if (Array.isArray(type)) {
    if (type.length !== 4 || type.some((x) => !Number.isFinite(x) || x < 0 || x > 1))
      fail("animation.easing", "Bezier control points must lie in [0,1]");
  } else if (!["linear", "hold", "ease-in", "ease-out", "ease-in-out"].includes(type))
    fail("animation.easing", "Unknown easing");
  if (t <= 0 || t >= 1) return Math.min(1, Math.max(0, t));
  if (Array.isArray(type)) {
    const axis = (u: number, a: number, b: number) =>
      3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u * u * b + u ** 3;
    let lo = 0,
      hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (axis(mid, type[0], type[2]) < t) lo = mid;
      else hi = mid;
    }
    return axis((lo + hi) / 2, type[1], type[3]);
  }
  switch (type) {
    case "hold":
      return 0;
    case "ease-in":
      return t ** 3;
    case "ease-out":
      return 1 - (1 - t) ** 3;
    case "ease-in-out":
      return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    default:
      return t;
  }
}
export function colorChannels(value: string): [number, number, number, number] {
  const m = /^#([a-f0-9]{6})([a-f0-9]{2})?$/i.exec(value);
  if (!m) fail("color.invalid", "Use #RRGGBB or #RRGGBBAA sRGB colors");
  return [
    Number.parseInt((m[1] as string).slice(0, 2), 16),
    Number.parseInt((m[1] as string).slice(2, 4), 16),
    Number.parseInt((m[1] as string).slice(4, 6), 16),
    m[2] ? Number.parseInt(m[2], 16) : 255,
  ];
}
export function interpolate(property: string, a: Scalar, b: Scalar, t: number): Scalar {
  if (typeof a !== typeof b || typeof a !== PROPERTY_TYPES[property])
    fail("animation.keys", "Key value types differ");
  if (typeof a === "number" && typeof b === "number") return finite(a + (b - a) * t);
  if (property === "color" && typeof a === "string" && typeof b === "string") {
    const ca = colorChannels(a),
      cb = colorChannels(b);
    const channels = ca.map((x, i) =>
      Math.round(x + ((cb[i] as number) - x) * t)
        .toString(16)
        .padStart(2, "0"),
    );
    return "#" + channels.slice(0, ca[3] === 255 && cb[3] === 255 ? 3 : 4).join("");
  }
  return t < 1 ? a : b;
}
export function evaluateTrack(track: Track, offsetUs: number): Scalar {
  finite(offsetUs);
  const exact = track.keys.find((k) => k.offsetUs === offsetUs);
  if (exact) return exact.value;
  const right = track.keys.findIndex((k) => k.offsetUs > offsetUs);
  if (right === 0) return track.keys[0]?.value ?? null;
  if (right < 0) return track.keys.at(-1)?.value ?? null;
  const a = track.keys[right - 1] as Track["keys"][number],
    b = track.keys[right] as Track["keys"][number];
  return interpolate(
    track.property,
    a.value,
    b.value,
    ease(a.easing, (offsetUs - a.offsetUs) / (b.offsetUs - a.offsetUs)),
  );
}
/** Euclidean modulo over exact rational anchors, including the previous-cycle terminal rule. */
export function samplePosition(def: AnimationDefinition, t: Temporal): number {
  const d = BigInt(t.sample[1]),
    p = BigInt(def.durationUs + def.gapUs),
    q = BigInt(t.sample[0]);
  let k = q / (d * p);
  if (q < 0n && q % (d * p) !== 0n) k--;
  let r = q - k * d * p;
  const end = span(def),
    terminal = end !== null && BigInt(t.life[0]) >= BigInt(end) * BigInt(t.life[1]);
  if (terminal && r === 0n) {
    k--;
    r = BigInt(def.durationUs) * d;
  }
  const s = r > BigInt(def.durationUs) * d ? def.durationUs : Number(r) / Number(d);
  const reversed =
    ((t.direction === "reverse") !== t.rate[0] < 0) !== (def.alternate && k % 2n !== 0n);
  return reversed ? def.durationUs - s : s;
}
export interface Contribution {
  mode: Composition;
  value: Scalar;
  priority: number;
  startOrdinal: number;
  uid: string;
  trackIndex: number;
}
export function compareContribution(a: Contribution, b: Contribution): number {
  return (
    a.priority - b.priority ||
    a.startOrdinal - b.startOrdinal ||
    (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0) ||
    a.trackIndex - b.trackIndex
  );
}
export function compose(
  property: string,
  base: Scalar,
  contributions: readonly Contribution[],
): { value: Scalar; replaceValue: Scalar } {
  const type = PROPERTY_TYPES[property];
  if (!type) fail("property.type", "Unknown property");
  if (contributions.some((c) => c.mode !== "Replace" && type !== "number"))
    fail("composition.unsupported", "Add/Multiply require a numeric property");
  const ordered = [...contributions].sort(compareContribution);
  const replaceValue = ordered.filter((c) => c.mode === "Replace").at(-1)?.value ?? base;
  let value = replaceValue;
  for (const mode of ["Add", "Multiply"] as const)
    for (const c of ordered)
      if (c.mode === mode) {
        if (typeof value !== "number" || typeof c.value !== "number")
          fail("composition.unsupported", "Numeric contributions required");
        value = finite(mode === "Add" ? value + c.value : value * c.value);
      }
  if (typeof value === "number" && ["opacity", "pathProgress"].includes(property))
    value = Math.min(1, Math.max(0, value));
  try {
    validateProperty(property, value);
  } catch (e) {
    fail(
      e instanceof Error ? e.message : "property.constraint",
      "Composed property violates constraints",
    );
  }
  return { value, replaceValue };
}
export const PROPERTY_DEFAULTS: Readonly<Record<string, Scalar>> = {
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  scaleX: 1,
  scaleY: 1,
  rotationDeg: 0,
  opacity: 1,
  pathProgress: 0,
  zoom: 1,
  color: "#000000",
  text: "",
  visible: true,
  assetId: "",
  centerX: 0,
  centerY: 0,
  anchorX: 0.5,
  anchorY: 0.5,
  fontSize: 32,
  lineHeight: 1.5,
  strokeWidth: 0,
  radius: 0,
};
export function contributionsFor(
  def: CoreProject,
  instances: Record<string, AnimationInstance>,
  targetId: string,
  property: string,
): Contribution[] {
  const out: Contribution[] = [];
  for (const a of Object.values(instances))
    if (a.targetId === targetId) {
      const ad = def.animations.find((x) => x.id === a.definitionId);
      if (!ad) fail("reference.animation", "Unknown definition");
      for (const [i, t] of a.tracks.entries())
        if (t.property === property && !a.released?.includes(i))
          out.push({
            mode: t.composition,
            value: evaluateTrack(t, samplePosition(ad, a.temporal)),
            priority: t.priority,
            startOrdinal: a.startOrdinal,
            uid: a.uid,
            trackIndex: i,
          });
    }
  return out;
}
export function resolveProperties(
  def: CoreProject,
  objects: Record<string, { base: Record<string, Scalar> }>,
  instances: Record<string, AnimationInstance>,
): Record<string, Record<string, Scalar>> {
  const out: Record<string, Record<string, Scalar>> = {},
    definitions = new Map(def.objects.map((o) => [o.id, o])),
    animations = new Map(def.animations.map((a) => [a.id, a]));
  const groups = new Map<string, Map<string, Contribution[]>>();
  for (const a of Object.values(instances)) {
    const ad = animations.get(a.definitionId);
    if (!ad) fail("reference.animation", "Missing animation");
    const position = samplePosition(ad, a.temporal);
    let target = groups.get(a.targetId);
    if (!target) {
      target = new Map();
      groups.set(a.targetId, target);
    }
    for (const [i, t] of a.tracks.entries())
      if (!a.released?.includes(i)) {
        const list = target.get(t.property) ?? [];
        list.push({
          mode: t.composition,
          value: evaluateTrack(t, position),
          priority: t.priority,
          startOrdinal: a.startOrdinal,
          uid: a.uid,
          trackIndex: i,
        });
        target.set(t.property, list);
      }
  }
  for (const [id, o] of Object.entries(objects)) {
    const od = definitions.get(id);
    const props: Record<string, Scalar> = {
      ...PROPERTY_DEFAULTS,
      ...(od?.kind === "camera"
        ? { centerX: def.logicalViewport.width / 2, centerY: def.logicalViewport.height / 2 }
        : {}),
      ...o.base,
    };
    for (const [property, items] of groups.get(id) ?? [])
      props[property] = compose(property, props[property] ?? 0, items).value;
    out[id] = props;
  }
  return out;
}
export interface CapturedKey {
  trackIndex: number;
  offsetUs: number;
  value: Scalar;
}
export function capturedTracks(
  def: AnimationDefinition,
  captures: readonly CapturedKey[],
): Track[] {
  const tracks = copy(def.tracks),
    seen = new Set<number>();
  if (!Array.isArray(captures) || captures.length > def.tracks.length)
    fail("retarget.capture", "Expected captured key array");
  let previous = -1;
  const initialOffset = samplePosition(def, initialTemporal(def, 0));
  for (const c of captures) {
    if (
      !c ||
      typeof c !== "object" ||
      Array.isArray(c) ||
      Object.keys(c).sort().join(",") !== "offsetUs,trackIndex,value"
    )
      fail("retarget.capture", "Invalid captured key record");
    integer(c.trackIndex);
    integer(c.offsetUs);
    const t = tracks[c.trackIndex];
    if (
      !t ||
      seen.has(c.trackIndex) ||
      c.trackIndex <= previous ||
      c.offsetUs !== initialOffset ||
      c.offsetUs > def.durationUs ||
      typeof c.value !== PROPERTY_TYPES[t.property]
    )
      fail("retarget.capture", "Invalid captured key");
    seen.add(c.trackIndex);
    previous = c.trackIndex;
    try {
      validateContribution(t.property, t.composition, c.value);
    } catch {
      fail("retarget.capture", "Captured contribution violates property metadata");
    }
    const exact = t.keys.find((k) => k.offsetUs === c.offsetUs);
    if (exact) exact.value = c.value;
    else {
      const left = t.keys.filter((k) => k.offsetUs < c.offsetUs).at(-1);
      t.keys.push({ offsetUs: c.offsetUs, value: c.value, easing: left?.easing ?? "linear" });
      t.keys.sort((a, b) => a.offsetUs - b.offsetUs);
    }
  }
  return tracks;
}
export function propertyType(property: string): ScalarType | undefined {
  return PROPERTY_TYPES[property];
}
