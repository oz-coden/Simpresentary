import type {
  AnimationDefinition,
  AnimationInstance,
  Scope,
  Temporal,
  TimePolicy,
  VisualRequest,
  VisualSpec,
} from "./model.js";
import { defaultTimePolicy } from "./model.js";
import {
  add,
  completionDelay,
  copy,
  fail,
  integer,
  type Rational,
  ratAdd,
  ratCompare,
  rational,
  ratMultiply,
  signed,
} from "./value.js";
export function validateRate(rate: Rational): void {
  signed(rate[0]);
  integer(rate[1], 1);
}
export function span(def: AnimationDefinition): number | null {
  return def.count === null
    ? null
    : integer(def.count * (def.durationUs + def.gapUs) - def.gapUs, 1);
}
export function temporalAt(source: Temporal, def: AnimationDefinition, c: number): Temporal {
  integer(c);
  integer(source.anchorC);
  if (c < source.anchorC) fail("time.past", "Before animation anchor");
  const t = copy(source);
  t.anchorC = c;
  if (source.paused || source.status === "completed" || source.rate[0] === 0) return t;
  let delta = ratMultiply([c - source.anchorC, 1], [Math.abs(source.rate[0]), source.rate[1]]);
  const end = span(def);
  if (end !== null) {
    const left = ratAdd([end, 1], [-source.life[0], source.life[1]]);
    if (ratCompare(delta, left) > 0) delta = left;
  }
  t.life = ratAdd(t.life, delta);
  t.sample = ratAdd(t.sample, delta);
  return t;
}
export function animationDelay(t: Temporal, def: AnimationDefinition): number | null {
  const end = span(def);
  if (end === null || t.status === "completed") return null;
  return completionDelay(ratAdd([end, 1], [-t.life[0], t.life[1]]), t.rate, t.paused);
}
export function initialTemporal(def: AnimationDefinition, c: number, paused = false): Temporal {
  return {
    anchorC: c,
    life: [0, 1],
    sample: [def.phaseUs, 1],
    rate: copy(def.rate),
    direction: def.direction,
    paused,
    status: "active",
    completed: false,
  };
}
/** Selects temporal information only. Membership and ownership belong to the saved binding. */
export function restoreAnimation(
  saved: AnimationInstance | null,
  current: AnimationInstance | undefined,
  def: AnimationDefinition,
  c: number,
  options: { targetExists: boolean; ownerExists: boolean; generation: number },
): {
  instance: AnimationInstance | null;
  source: "drop" | "current" | "saved" | "saved-fallback" | "restart";
} {
  if (!saved || !options.targetExists || !options.ownerExists)
    return { instance: null, source: "drop" };
  const same = current?.uid === saved.uid;
  if (
    same &&
    (current.definitionHash !== saved.definitionHash ||
      current.targetUid !== saved.targetUid ||
      current.owner.uid !== saved.owner.uid ||
      current.owner.scope !== saved.owner.scope)
  )
    fail("snapshot.identity", "Animation identity/binding mismatch");
  const policy = def.historyTimePolicy ?? defaultTimePolicy(def.scope);
  const instance = copy(saved);
  instance.generation = integer(options.generation, 1);
  let source: "current" | "saved" | "saved-fallback" | "restart";
  if (policy === "continue" && same) {
    instance.temporal = copy(current.temporal);
    instance.temporal.anchorC = c;
    source = "current";
  } else if (policy === "restart") {
    instance.temporal = initialTemporal(def, c, saved.temporal.paused);
    source = "restart";
  } else {
    instance.temporal.anchorC = c;
    source = policy === "continue" ? "saved-fallback" : "saved";
  }
  return { instance, source };
}
export function controlTemporal(
  t: Temporal,
  def: AnimationDefinition,
  c: number,
  control: { paused?: boolean; rate?: Rational; direction?: "normal" | "reverse" },
): Temporal {
  const out = temporalAt(t, def, c);
  if (out.status === "completed") fail("animation.completed", "Cannot control completed instance");
  const rate = control.rate ?? out.rate;
  validateRate(rate);
  const direction = control.direction ?? out.direction;
  const flip = (rate[0] < 0 !== out.rate[0] < 0) !== (direction !== out.direction);
  if (flip) {
    const p = BigInt(add(def.durationUs, def.gapUs));
    const n = BigInt(out.sample[0]),
      d = BigInt(out.sample[1]);
    let k = n / (d * p);
    if (n < 0n && n % (d * p) !== 0n) k--;
    const r = n - k * p * d;
    const s = r > BigInt(def.durationUs) * d ? BigInt(def.durationUs) * d : r;
    out.sample = rational(k * p * d + BigInt(def.durationUs) * d - s, d);
  }
  out.rate = copy(rate);
  out.direction = direction;
  if (control.paused !== undefined) out.paused = control.paused;
  return out;
}
export function visualRequest(
  spec: VisualSpec,
  templates: { id: string; durationUs: number; targets: string[] }[],
  epoch: number,
  generation: number,
  aliveTargets?: ReadonlySet<string>,
): VisualRequest {
  const token = { epoch, generation };
  if (spec.mode === "Instant" || spec.mode === "Reverse")
    return {
      mode: spec.mode,
      effectiveMode: "Instant",
      token,
      durationUs: 0,
      templateId: null,
      cancelPrevious: true,
    };
  const template = templates.find((x) => x.id === spec.templateId);
  if (!template) fail("visual.template", "Unknown Custom template");
  integer(template.durationUs, 1);
  return {
    mode: "Custom",
    effectiveMode:
      aliveTargets && template.targets.some((id) => !aliveTargets.has(id)) ? "Instant" : "Custom",
    token,
    durationUs: template.durationUs,
    templateId: template.id,
    cancelPrevious: true,
  };
}
export function validPolicy(policy: unknown): policy is TimePolicy {
  return policy === "continue" || policy === "restore" || policy === "restart";
}
export function validScope(scope: unknown): scope is Scope {
  return ["Session", "State", "Object", "Manual"].includes(String(scope));
}
