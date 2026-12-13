import {
  animationDelay,
  BoundaryYield,
  type CompiledProject,
  canonical,
  copy,
  createRuntime,
  ease,
  integer,
  interpolate,
  type ResolvedFrame,
  type RootEvent,
  type Runtime,
  resolveFrame,
  temporalAt,
  type VisualSpec,
} from "@simpresentary/core";

interface Trace {
  visit: string;
  startT: number;
  durationUs: number;
  view: ReturnType<Runtime["evaluate"]>;
  eligible: boolean;
  reason: string;
}
interface Effect {
  id: number;
  startT: number;
  durationUs: number;
  mode: "Reverse" | "Custom";
  source: ResolvedFrame;
  targets: string[];
  trace?: Trace;
  cursorUs?: number;
  easing: import("@simpresentary/core").Easing;
}
export const frameSignature = (f: ResolvedFrame) =>
  canonical({
    nodes: f.nodes.map((n) => ({
      id: n.id,
      uid: n.uid,
      parent: n.parentId,
      space: n.space,
      properties: n.properties,
      visible: n.visible,
      opacity: n.opacity,
    })),
    camera: { ...f.camera, matrix: f.camera.matrix },
  });
export class ViewController {
  readonly runtime: Runtime;
  private traces = new Map<string, Trace>();
  private effect: Effect | null = null;
  private ordinal = 0;
  diagnostics: { code: string; reason: string }[] = [];
  constructor(
    readonly project: CompiledProject,
    runtime?: Runtime,
  ) {
    this.runtime = runtime ?? createRuntime(project, { seed: 1 });
  }
  private logical(): ResolvedFrame {
    return resolveFrame(this.project, this.runtime.evaluate());
  }
  advanceTo(t: number, budget?: number): void {
    const visit = this.runtime.evaluate().visitUid;
    try {
      this.runtime.advanceTo(t, budget);
    } finally {
      const current = this.runtime.evaluate();
      if (current.visitUid !== visit) this.cancel();
      if (this.effect?.targets.some((id) => !current.objects[id])) this.cancel();
    }
  }
  dispatch(event: RootEvent, visual: VisualSpec = { mode: "Instant" }) {
    if (!event.atCommitted) this.advanceTo(event.timeUs);
    const beforeView = this.runtime.evaluate(),
      source = this.frame(event.timeUs),
      hadEffect = Boolean(this.effect),
      beforeState = this.project.definition.states.find((s) => s.id === beforeView.stateId);
    const result = this.runtime.dispatch(event, visual),
      after = this.logical();
    this.diagnostics = result.diagnostics
      .filter((d) => d.code !== "restore.visual-fallback")
      .map((d) => ({ code: d.code, reason: d.message }));
    if (!["pause-content", "resume-content", "hold-progression"].includes(event.type))
      this.cancel();
    if (event.type === "back") {
      if (visual.mode === "Reverse") {
        const trace = this.traces.get(after.visitUid);
        let reason = hadEffect
          ? "interrupted-source"
          : !trace
            ? "missing-trace"
            : !trace.eligible
              ? trace.reason
              : "";
        const cursor = trace ? Math.min(trace.durationUs, event.timeUs - trace.startT) : 0;
        if (
          !reason &&
          trace &&
          (cursor <= 0 ||
            frameSignature(source) !== frameSignature(traceFrame(this.project, trace, cursor)) ||
            frameSignature(after) !== frameSignature(traceFrame(this.project, trace, 0)))
        )
          reason = "endpoint-mismatch";
        if (!reason && trace)
          this.effect = {
            id: ++this.ordinal,
            startT: event.timeUs,
            durationUs: cursor,
            mode: "Reverse",
            source,
            targets: after.nodes.map((n) => n.id),
            trace,
            cursorUs: cursor,
            easing: "linear",
          };
        else
          this.diagnostics.push({
            code: "restore.visual-fallback",
            reason: reason || "missing-trace",
          });
      } else if (visual.mode === "Custom") {
        const template = this.project.definition.visuals.find((v) => v.id === visual.templateId);
        if (
          template?.targets.every(
            (id) => after.nodes.some((n) => n.id === id) || after.camera.id === id,
          ) &&
          template.targets.every(
            (id) => source.nodes.some((n) => n.id === id) || source.camera.id === id,
          )
        )
          this.effect = {
            id: ++this.ordinal,
            startT: event.timeUs,
            durationUs: template.durationUs,
            mode: "Custom",
            source,
            targets: template.targets,
            easing: template.easing ?? "ease-in-out",
          };
        else
          this.diagnostics.push({ code: "restore.visual-fallback", reason: "target-unavailable" });
      }
    } else if (beforeView.visitUid !== after.visitUid) {
      const afterView = this.runtime.evaluate(),
        newState = this.project.definition.states.find((s) => s.id === afterView.stateId);
      const edges = beforeState?.transitions.filter((e) => e.event === event.type) ?? [],
        actions = [
          ...(beforeState?.exit ?? []),
          ...(beforeState?.on.filter((h) => h.event === event.type).flatMap((h) => h.actions) ??
            []),
          ...edges.flatMap((e) => e.actions),
          ...(newState?.entry ?? []),
        ];
      const defs = Object.values(afterView.animations).map((a) =>
        this.project.definition.animations.find((d) => d.id === a.definitionId),
      );
      const pure =
        actions.every((a) => a.op === "start") &&
        !this.project.definition.simulation &&
        !this.runtime.status().hasGeneralReservations &&
        !Object.keys(beforeView.animations).length &&
        defs.length > 0 &&
        defs.every(
          (d) =>
            d &&
            d.count === 1 &&
            d.fill === "hold" &&
            d.scope === "State" &&
            d.tracks.every(
              (t) => t.composition === "Replace" && typeof t.keys[0]?.value === "number",
            ),
        ) &&
        !newState?.on.some((h) => h.event === "animation.complete") &&
        !newState?.transitions.some((e) => e.event === "animation.complete");
      const durationUs = Math.max(
        0,
        ...Object.values(afterView.animations).map((a) => {
          const d = defs.find((d) => d?.id === a.definitionId);
          return d ? (animationDelay(a.temporal, d) ?? 0) : 0;
        }),
      );
      this.traces.set(beforeView.visitUid, {
        visit: beforeView.visitUid,
        startT: event.timeUs,
        durationUs,
        view: afterView,
        eligible: pure && !hadEffect && durationUs > 0 && durationUs <= 60000000,
        reason: "non-pure-or-unsupported-forward",
      });
      const retained = new Set(this.runtime.status().historyVisits);
      for (const id of this.traces.keys()) if (!retained.has(id)) this.traces.delete(id);
    }
    return {
      ...result,
      display: {
        effectiveMode: this.effect?.mode ?? "Instant",
        effect: this.effectMetadata(),
        diagnostics: [...this.diagnostics],
      },
    };
  }
  frame(t = this.runtime.status().sessionUs): ResolvedFrame {
    integer(t);
    const logical = this.logical(),
      effect = this.effect;
    if (!effect) return logical;
    return resolveDisplay(
      this.project,
      logical,
      effect,
      t,
      () => this.runtime.evaluate(),
      () => this.complete(effect.id),
    );
  }
  /** Detached display input. Exclude private selectors, state names and unrelated source nodes. */
  presentationEffect() {
    const e = this.effect;
    if (!e) return null;
    const { id, startT, durationUs, mode, targets, easing, cursorUs } = e;
    // Keep an independent witness from the actual pre-Back frame. Only
    // animated numeric channels need samples. Camera is already in source.
    const nodes = new Map(e.source.nodes.map((n) => [n.id, n]));
    const forward =
      e.trace &&
      Object.values(e.trace.view.animations).map((a) => {
        const node = nodes.get(a.targetId);
        return {
          uid: a.uid,
          definitionId: a.definitionId,
          startOrdinal: a.startOrdinal,
          values: node ? a.tracks.map((t) => node.properties[t.property]) : [],
        };
      });
    return copy({
      id,
      startT,
      durationUs,
      mode,
      targets,
      easing,
      source: {
        camera: e.source.camera,
        ...(forward ? { forward } : {}),
        nodes:
          mode === "Custom"
            ? e.source.nodes
                .filter((n) => targets.includes(n.id))
                .map(({ uid, properties }) => ({ uid, properties }))
            : [],
      },
      ...(e.trace
        ? {
            trace: {
              startT: e.trace.startT,
              durationUs: e.trace.durationUs,
              view: { ...e.trace.view, noteId: null, stateId: "" },
            },
          }
        : {}),
      ...(cursorUs === undefined ? {} : { cursorUs }),
    });
  }
  cancel() {
    this.effect = null;
  }
  complete(id: number): boolean {
    if (this.effect?.id !== id) return false;
    this.effect = null;
    return true;
  }
  effectMetadata(t = this.runtime.evaluate().sessionUs) {
    return this.effect
      ? {
          viewEffectId: this.effect.id,
          mode: this.effect.mode,
          sessionOffsetUs: Math.max(0, t - this.effect.startT),
          durationUs: this.effect.durationUs,
          traceSampleUs:
            this.effect.mode === "Reverse" && this.effect.trace
              ? this.effect.trace.view.contentUs +
                Math.max(0, (this.effect.cursorUs ?? 0) - Math.max(0, t - this.effect.startT))
              : null,
        }
      : null;
  }
  dispose() {
    this.cancel();
    this.traces.clear();
  }
  resourceCounts() {
    return { traces: this.traces.size, effects: this.effect ? 1 : 0 };
  }
}
export class CatchUpDriver {
  targetUs: number;
  backlog = false;
  stopped = false;
  lastDiagnostic: string | null = null;
  failure: { code: string; message: string } | null = null;
  lastCommand: {
    type: string;
    timeUs: number;
    status: "unaccepted" | "accepted" | "executed" | "failed";
  } | null = null;
  constructor(readonly controller: ViewController) {
    this.targetUs = controller.runtime.status().sessionUs;
  }
  status() {
    const logical = this.controller.runtime.status();
    return {
      pendingAtCommitted: logical.pendingAtCommitted,
      committedUs: logical.sessionUs,
      targetUs: this.targetUs,
      backlog: this.backlog,
      stopped: this.stopped,
      reason: this.lastDiagnostic,
      failure: this.failure,
      command: this.lastCommand,
    };
  }
  /** Cancels only uncommitted host intent. Logical reservations remain intact. */
  stop(reason = "host.stop", retainTarget = false) {
    this.stopped = true;
    if (!retainTarget) {
      this.targetUs = this.controller.runtime.status().sessionUs;
      this.backlog = false;
    }
    this.lastDiagnostic = reason;
    return this.status();
  }
  /** Explicit recovery/retry. A failed boundary will be attempted only after this call. */
  resume(retainTarget = false) {
    if (!retainTarget) this.targetUs = this.controller.runtime.status().sessionUs;
    this.stopped = false;
    this.failure = null;
    this.lastDiagnostic = null;
    this.backlog = this.targetUs > this.controller.runtime.status().sessionUs;
    return this.status();
  }
  advanceTo(targetUs: number) {
    integer(targetUs);
    if (this.stopped) return this.status();
    this.targetUs = Math.max(this.targetUs, targetUs);
    try {
      this.controller.advanceTo(this.targetUs, 32);
      this.backlog = false;
      this.lastDiagnostic = null;
    } catch (e) {
      if (e instanceof BoundaryYield) {
        this.backlog = true;
        this.lastDiagnostic = "runtime.catch-up";
      } else {
        this.failure = {
          code: e && typeof e === "object" && "code" in e ? String(e.code) : "runtime.failure",
          message: e instanceof Error ? e.message : String(e),
        };
        this.backlog = true;
        this.stop(this.failure.code, true);
        throw e;
      }
    }
    return this.status();
  }
  dispatch(event: RootEvent, visual?: VisualSpec) {
    const rescue = ["back", "pause-content", "emergency-stop"].includes(event.type);
    const committed = this.controller.runtime.status().sessionUs;
    this.lastCommand = { type: event.type, timeUs: event.timeUs, status: "unaccepted" };
    if ((!rescue && (this.backlog || this.failure)) || (rescue && event.timeUs !== committed))
      throw Object.assign(
        new Error("Command was not accepted or queued; use committed T for rescue controls"),
        {
          code: "runtime.catch-up",
        },
      );
    if (rescue) this.stop("control." + event.type);
    this.lastCommand.status = "accepted";
    try {
      const result = this.controller.dispatch(
        rescue ? { ...event, atCommitted: true } : event,
        visual,
      );
      this.lastCommand.status = "executed";
      return result;
    } catch (error) {
      this.lastCommand.status = "failed";
      throw error;
    }
  }
}

export function traceFrame(
  project: CompiledProject,
  trace: Pick<Trace, "startT" | "durationUs" | "view">,
  offset: number,
): ResolvedFrame {
  const view = copy(trace.view),
    c = trace.view.contentUs + Math.max(0, Math.min(trace.durationUs, offset));
  view.contentUs = c;
  view.sessionUs = trace.startT + offset;
  for (const a of Object.values(view.animations)) {
    const ad = project.definition.animations.find((d) => d.id === a.definitionId);
    if (ad) a.temporal = temporalAt(a.temporal, ad, c);
  }
  return resolveFrame(project, view);
}

/** Shared by live, headless and read-only Session views. Prediction never mutates a controller. */
export function resolveDisplay(
  project: CompiledProject,
  logical: ResolvedFrame,
  effect: Effect | NonNullable<ReturnType<ViewController["presentationEffect"]>>,
  t: number,
  getView: () => ReturnType<Runtime["evaluate"]>,
  cancel: () => void,
) {
  const elapsed = Math.max(0, t - effect.startT);
  if (elapsed >= effect.durationUs) {
    cancel();
    return logical;
  }
  if (effect.mode === "Reverse" && effect.trace)
    return traceFrame(project, effect.trace, (effect.cursorUs ?? 0) - elapsed);
  const progress = ease(effect.easing, elapsed / effect.durationUs),
    view = getView();
  for (const node of logical.nodes) {
    const o = view.objects[node.id];
    if (o) o.base = { ...node.properties };
  }
  if (logical.camera.id && view.objects[logical.camera.id]) {
    const o = view.objects[logical.camera.id];
    if (o)
      o.base = {
        ...o.base,
        centerX: logical.camera.centerX,
        centerY: logical.camera.centerY,
        zoom: logical.camera.zoom,
        rotationDeg: logical.camera.rotationDeg,
      };
  }
  for (const node of logical.nodes)
    if (effect.targets.includes(node.id)) {
      const from = effect.source.nodes.find((n) => n.uid === node.uid);
      const o = view.objects[node.id];
      if (!from || !o) {
        cancel();
        return logical;
      }
      const p = { ...node.properties };
      for (const key of Object.keys(p)) {
        const a = from.properties[key],
          b = p[key];
        if (a !== undefined && b !== undefined && typeof a === typeof b)
          p[key] = interpolate(key, a, b, progress);
      }
      o.base = p;
    }
  // Display-only values are resolved through the same graph/camera evaluator; no private state is touched.
  if (logical.camera.id && effect.targets.includes(logical.camera.id)) {
    const o = view.objects[logical.camera.id];
    if (o)
      for (const key of ["centerX", "centerY", "zoom", "rotationDeg"] as const)
        o.base[key] =
          effect.source.camera[key] + (logical.camera[key] - effect.source.camera[key]) * progress;
  }
  view.animations = {};
  return resolveFrame(project, view);
}
