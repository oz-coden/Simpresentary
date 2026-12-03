import {
  animationDelay,
  controlTemporal,
  initialTemporal,
  restoreAnimation,
  temporalAt,
  visualRequest,
} from "./animation.js";
import { deliveryMatches } from "./delivery.js";
import type {
  Action,
  AnimationInstance,
  CompiledProject,
  Content,
  CoreProject,
  Event,
  Expr,
  Guard,
  HistoryFrame,
  Log,
  Owner,
  Reservation,
  Result,
  RootEvent,
  RuntimeState,
  Snapshot,
  StateDefinition,
  VisualSpec,
} from "./model.js";
import { PROPERTY_TYPES, validateProperty } from "./model.js";
import { randomNext, streamSeed } from "./random.js";
import { logicalHash, validateState } from "./snapshot.js";
import {
  add,
  canonical,
  copy,
  type Diagnostic,
  fail,
  finite,
  hash,
  identifier,
  integer,
  type Scalar,
} from "./value.js";
export class Runtime {
  private state: RuntimeState;
  private readonly compiled: CompiledProject;
  get project(): CompiledProject {
    return copy(this.compiled);
  }
  private initial: Snapshot;
  private operations: Log["operations"] = [];
  private busy = false;
  constructor(project: CompiledProject, options: { seed: number }, snapshot?: Snapshot) {
    this.compiled = copy(project);
    if (project.contractVersion !== 1 || project.hash !== hash(project.definition))
      fail("project.hash", "Invalid compiled project");
    const seed = integer(options.seed);
    if (seed > 0xffffffff) fail("random.seed", "Seed must be uint32");
    this.state = snapshot ? copy(snapshot.state) : this.empty(seed);
    if (snapshot) {
      if (
        Object.keys(snapshot).sort().join(",") !==
        "formatVersion,projectHash,runtimeVersion,state,stateHash"
      )
        fail("snapshot.shape", "Unexpected snapshot envelope");
      if (
        snapshot.formatVersion !== 1 ||
        snapshot.runtimeVersion !== 1 ||
        snapshot.projectHash !== project.hash ||
        snapshot.stateHash !== logicalHash(snapshot.state)
      )
        fail("snapshot.incompatible", "Snapshot version/project/hash mismatch");
      this.check();
    } else {
      const trace: string[] = [],
        diagnostics: Diagnostic[] = [];
      this.transaction((d) => {
        const pending = this.def.objects.filter((o) => o.initial);
        while (pending.length) {
          const index = pending.findIndex((o) => !o.parentId || d.content.objects[o.parentId]);
          if (index < 0) fail("reference.parent", "Initial graph has missing/cyclic parent");
          const o = pending.splice(index, 1)[0] as CoreProject["objects"][number];
          this.create(d, o.id, o.id);
        }
        const state = this.definition(d.content.stateId);
        this.notesDefault(d, state);
        this.drain(d, [], state.entry, trace, diagnostics);
        if (this.def.simulation) this.simulationTimer(d);
      });
    }
    this.initial = this.snapshot();
  }
  private get def(): CoreProject {
    return this.compiled.definition;
  }
  private empty(seed: number): RuntimeState {
    const variables = Object.fromEntries(this.def.variables.map((v) => [v.id, copy(v.initial)]));
    return {
      randomAlgorithm: "lcg32-fnv1a-utf16le-v1",
      t: 0,
      rootSeq: 0,
      commitSeq: 0,
      epoch: 0,
      seed,
      allocator: {
        object: 0,
        visit: 1,
        animation: 0,
        start: 0,
        reservation: 0,
        generation: 0,
        usedIds: {},
      },
      history: [],
      content: {
        clock: { anchorT: 0, anchorC: 0, paused: false },
        stateId: this.def.entryStateId,
        visitUid: "v1",
        enteredC: 0,
        variables,
        random: {},
        objects: {},
        animations: {},
        terminal: {},
        timers: [],
        noteId: null,
        gate: null,
        progressionHeld: false,
        deferred: null,
        simulation: { tick: 0, originC: 0 },
      },
    };
  }
  private definition(id: string): StateDefinition {
    const x = this.def.states.find((x) => x.id === id);
    if (!x) fail("reference.state", `Missing state ${id}`);
    return x;
  }
  private c(d = this.state, t = d.t): number {
    integer(t);
    if (t < d.content.clock.anchorT) fail("time.past", "Before clock anchor");
    return d.content.clock.paused
      ? d.content.clock.anchorC
      : add(d.content.clock.anchorC, t - d.content.clock.anchorT);
  }
  private next(d: RuntimeState, key: Exclude<keyof RuntimeState["allocator"], "usedIds">): number {
    d.allocator[key] = add(d.allocator[key], 1);
    return d.allocator[key];
  }
  private owner(d: RuntimeState, scope: Owner["scope"], objectId?: string): Owner {
    if (scope === "State") return { scope, uid: d.content.visitUid };
    if (scope === "Object") {
      const o = d.content.objects[objectId ?? ""];
      if (!o) fail("reference.object", "Missing owner object");
      return { scope, uid: o.uid };
    }
    return { scope, uid: "session" };
  }
  private alive(d: RuntimeState, o: Owner): boolean {
    return o.scope === "State"
      ? o.uid === d.content.visitUid
      : o.scope === "Object"
        ? Object.values(d.content.objects).some((x) => x.uid === o.uid)
        : o.uid === "session";
  }
  private transaction(run: (draft: RuntimeState) => void): void {
    if (this.busy) fail("runtime.reentrant", "Reentrant runtime call");
    this.busy = true;
    try {
      const d = copy(this.state);
      run(d);
      d.commitSeq = add(d.commitSeq, 1);
      this.check(d);
      this.state = d;
    } finally {
      this.busy = false;
    }
  }
  private check(d = this.state): void {
    validateState(this.compiled, d);
  }
  private expr(d: RuntimeState, e: Expr, payload: Record<string, Scalar>): Scalar {
    if ("literal" in e) return e.literal;
    if ("variable" in e) {
      if (!Object.hasOwn(d.content.variables, e.variable))
        fail("reference.variable", "Unknown variable");
      return d.content.variables[e.variable] as Scalar;
    }
    if ("payload" in e) {
      if (!Object.hasOwn(payload, e.payload)) fail("event.payload", "Missing payload field");
      return payload[e.payload] as Scalar;
    }
    return e.clock === "session"
      ? d.t
      : e.clock === "content"
        ? this.c(d)
        : this.c(d) - d.content.enteredC;
  }
  private guard(d: RuntimeState, g: Guard, payload: Record<string, Scalar>, depth = 0): boolean {
    if (depth > 64) fail("runtime.budget", "Guard recursion limit");
    switch (g.op) {
      case "true":
        return true;
      case "not":
        return !this.guard(d, g.arg, payload, depth + 1);
      case "and":
        return g.args.every((x) => this.guard(d, x, payload, depth + 1));
      case "or":
        return g.args.some((x) => this.guard(d, x, payload, depth + 1));
      default: {
        const a = this.expr(d, g.left, payload),
          b = this.expr(d, g.right, payload);
        if (g.op === "eq") return a === b;
        if (typeof a !== "number" || typeof b !== "number")
          fail("guard.type", "Numeric comparison required");
        return g.op === "lt" ? a < b : a > b;
      }
    }
  }
  private set(d: RuntimeState, id: string, value: Scalar): void {
    const v = this.def.variables.find((x) => x.id === id);
    if (!v) fail("reference.variable", "Unknown variable");
    if (typeof value !== v.type) fail("variable.type", `Wrong value for ${id}`);
    if (typeof value === "number") finite(value);
    d.content.variables[id] = value;
  }
  private create(d: RuntimeState, id: string, templateId: string): void {
    identifier(id);
    if (Object.hasOwn(d.allocator.usedIds, id))
      fail("object.reused", `Object ID already used: ${id}`);
    const def = this.def.objects.find((x) => x.id === id),
      template = this.def.objects.find((x) => x.id === templateId);
    if (!def || !template || def.kind !== template.kind)
      fail("reference.object", "Invalid object/template");
    if (def.parentId && !d.content.objects[def.parentId])
      fail("reference.parent", "Parent is not alive");
    const uid = `o${this.next(d, "object")}`;
    d.allocator.usedIds[id] = uid;
    d.content.objects[id] = {
      id,
      uid,
      kind: def.kind,
      parentId: def.parentId ?? null,
      base: copy(template.base),
    };
  }
  private remove(d: RuntimeState, id: string): void {
    if (!d.content.objects[id]) fail("reference.object", "Object is not alive");
    for (const child of Object.values(d.content.objects).filter((x) => x.parentId === id))
      this.remove(d, child.id);
    delete d.content.objects[id];
    this.cleanup(d);
  }
  private cleanup(d: RuntimeState): void {
    for (const group of [d.content.animations, d.content.terminal])
      for (const a of Object.values(group))
        if (d.content.objects[a.targetId]?.uid !== a.targetUid || !this.alive(d, a.owner))
          delete group[a.uid];
    d.content.timers = d.content.timers.filter(
      (t) =>
        this.alive(d, t.owner) &&
        (t.kind !== "animation" ||
          d.content.animations[t.animationUid ?? ""]?.generation === t.generation),
    );
  }
  private reserve(d: RuntimeState, r: Omit<Reservation, "uid" | "ordinal" | "epoch">): void {
    if (d.content.timers.some((x) => x.id === r.id))
      fail("timer.duplicate", "Timer ID is already pending");
    const uid = this.next(d, "reservation");
    d.content.timers.push({ ...r, uid, ordinal: uid, epoch: d.epoch });
  }
  private scheduleAnimation(d: RuntimeState, a: AnimationInstance): void {
    d.content.timers = d.content.timers.filter((x) => x.animationUid !== a.uid);
    const def = this.def.animations.find((x) => x.id === a.definitionId);
    if (!def) fail("reference.animation", "Missing definition");
    const t = temporalAt(a.temporal, def, this.c(d)),
      delay = animationDelay(t, def);
    if (delay === null) return;
    this.reserve(d, {
      id: `animation-${a.uid}`,
      domain: "content",
      dueUs: add(this.c(d), delay),
      owner: a.owner,
      kind: "animation",
      event: null,
      animationUid: a.uid,
      generation: a.generation,
    });
  }
  private start(d: RuntimeState, id: string): void {
    const def = this.def.animations.find((x) => x.id === id);
    if (!def) fail("reference.animation", "Missing animation");
    const object = d.content.objects[def.targetId];
    if (!object) fail("reference.object", "Animation target is not alive");
    const uid = `a${this.next(d, "animation")}`;
    const a: AnimationInstance = {
      uid,
      definitionId: id,
      definitionHash: hash(def),
      targetId: object.id,
      targetUid: object.uid,
      owner: this.owner(d, def.scope, object.id),
      startOrdinal: this.next(d, "start"),
      generation: this.next(d, "generation"),
      temporal: initialTemporal(def, this.c(d)),
      tracks: copy(def.tracks),
    };
    d.content.animations[uid] = a;
    this.scheduleAnimation(d, a);
  }
  private notesDefault(d: RuntimeState, state: StateDefinition): void {
    if (state.notesRef !== undefined) d.content.noteId = state.notesRef;
  }
  private eventValid(e: Event): void {
    if (
      !e ||
      typeof e.type !== "string" ||
      !e.payload ||
      Array.isArray(e.payload) ||
      typeof e.payload !== "object"
    )
      fail("event.payload", "Expected event object payload");
    const def = this.def.events.find((x) => x.id === e.type);
    if (!def) fail("event.type", `Unknown event ${e.type}`);
    if (Object.keys(e.payload).length !== Object.keys(def.fields).length)
      fail("event.payload", "Unexpected payload fields");
    for (const [k, t] of Object.entries(def.fields)) {
      if (typeof e.payload[k] !== t) fail("event.payload", `Wrong field ${k}`);
    }
    canonical(e.payload, 65536);
  }
  private drain(
    d: RuntimeState,
    events: Event[],
    initial: Action[],
    trace: string[],
    _diagnostics: Diagnostic[],
    automatic = false,
    recheck = false,
  ): void {
    const queue = copy(events);
    let actions = 0,
      count = 0;
    const run = (list: Action[], payload: Record<string, Scalar>) => {
      for (const a of list) {
        if (++actions > this.def.budget.actions) fail("runtime.budget", "Action budget exceeded");
        switch (a.op) {
          case "set":
            this.set(d, a.variable, this.expr(d, a.value, payload));
            break;
          case "increment": {
            const old = d.content.variables[a.variable];
            if (typeof old !== "number") fail("variable.type", "Increment requires number");
            this.set(d, a.variable, finite(old + a.by));
            break;
          }
          case "random": {
            const s = d.content.random[a.stream] ?? {
              state: streamSeed(d.seed, a.stream),
              calls: 0,
            };
            s.state = randomNext(s.state);
            s.calls = add(s.calls, 1);
            d.content.random[a.stream] = s;
            this.set(d, a.variable, s.state / 4294967296);
            break;
          }
          case "assert":
            if (!this.guard(d, a.guard, payload)) fail("action.assert", "Assertion failed");
            break;
          case "raise":
            this.eventValid(a.event);
            queue.push(copy(a.event));
            break;
          case "schedule": {
            integer(a.delayUs);
            this.eventValid(a.event);
            const owner = this.owner(d, a.scope, a.objectId);
            if (a.delayUs === 0) queue.push(copy(a.event));
            else
              this.reserve(d, {
                id: a.id,
                event: copy(a.event),
                domain: a.domain,
                dueUs: add(a.domain === "session" ? d.t : this.c(d), a.delayUs),
                owner,
                kind: "event",
                animationUid: null,
                generation: 0,
              });
            break;
          }
          case "cancel":
            d.content.timers = d.content.timers.filter((t) => t.id !== a.id);
            break;
          case "create":
            this.create(d, a.id, a.templateId);
            break;
          case "remove":
            this.remove(d, a.id);
            break;
          case "set-object": {
            const o = d.content.objects[a.id];
            if (!o) fail("reference.object", "Object not alive");
            const v = this.expr(d, a.value, payload);
            if (typeof v !== PROPERTY_TYPES[a.property])
              fail("property.type", "Incorrect base property type");
            try {
              validateProperty(a.property, v);
            } catch (error) {
              fail(
                error instanceof Error ? error.message : "property.invalid",
                "Invalid base property",
              );
            }
            if (a.property === "assetId" && !this.def.assets.some((asset) => asset.id === v))
              fail("reference.asset", "Unknown base asset");
            o.base[a.property] = v;
            break;
          }
          case "notes":
            if (a.id !== null && !this.def.notes.some((x) => x.id === a.id))
              fail("reference.notes", "Missing notes");
            d.content.noteId = a.id;
            break;
          case "start":
            this.start(d, a.id);
            break;
          case "control": {
            const x = d.content.animations[a.uid];
            if (!x) fail("reference.animation", "Missing instance");
            const def = this.def.animations.find(
              (t) => t.id === x.definitionId,
            ) as CoreProject["animations"][number];
            x.temporal = controlTemporal(x.temporal, def, this.c(d), a);
            x.generation = this.next(d, "generation");
            this.scheduleAnimation(d, x);
            break;
          }
          case "stop":
            if (!d.content.animations[a.uid]) fail("reference.animation", "Missing instance");
            delete d.content.animations[a.uid];
            delete d.content.terminal[a.uid];
            this.cleanup(d);
            break;
          case "gate": {
            integer(a.durationUs, 1);
            for (const e of a.events)
              if (["back", "pause-content", "resume-content", "emergency-stop"].includes(e))
                fail("gate.event", "Ungateable event");
            d.content.timers = d.content.timers.filter((x) => x.kind !== "gate");
            d.content.gate = { events: copy(a.events), dueT: add(d.t, a.durationUs) };
            this.reserve(d, {
              id: "gate",
              domain: "session",
              dueUs: add(d.t, a.durationUs),
              owner: this.owner(d, "State"),
              kind: "gate",
              event: null,
              animationUid: null,
              generation: 0,
            });
            break;
          }
          default:
            fail("action.type", "Unsupported action");
        }
      }
    };
    run(initial, {});
    while (queue.length) {
      if (++count > this.def.budget.events)
        fail("runtime.budget", "Internal event budget exceeded");
      const e = queue.shift() as Event;
      this.eventValid(e);
      trace.push(e.type);
      const state = this.definition(d.content.stateId);
      if (!(recheck && count === 1))
        for (const h of state.on) if (h.event === e.type) run(h.actions, e.payload);
      const edges = state.transitions
        .map((edge, index) => ({ edge, index }))
        .filter((x) => x.edge.event === e.type)
        .sort((a, b) => b.edge.priority - a.edge.priority || a.index - b.index);
      const edge = edges.find((x) => !x.edge.guard || this.guard(d, x.edge.guard, e.payload))?.edge;
      if (!edge) continue;
      if (automatic && d.content.progressionHeld && edge.target !== undefined) {
        d.content.deferred ??= copy(e);
        continue;
      }
      if (edge.target !== undefined) {
        const frame: HistoryFrame = { savedT: d.t, content: copy(d.content) };
        d.history.push(frame);
        if (d.history.length > this.def.budget.history) d.history.shift();
        run(state.exit, e.payload);
        for (const g of [d.content.animations, d.content.terminal])
          for (const x of Object.values(g)) if (x.owner.scope === "State") delete g[x.uid];
        d.content.timers = d.content.timers.filter((x) => x.owner.scope !== "State");
        d.content.gate = null;
        d.content.deferred = null;
        d.content.visitUid = `v${this.next(d, "visit")}`;
        run(edge.actions, e.payload);
        d.content.stateId = edge.target;
        d.content.enteredC = this.c(d);
        const next = this.definition(edge.target);
        this.notesDefault(d, next);
        run(next.entry, e.payload);
      } else run(edge.actions, e.payload);
      this.gc(d);
    }
  }
  private gc(d: RuntimeState): void {
    const needed = new Set(d.history.flatMap((f) => Object.keys(f.content.animations)));
    for (const x of Object.keys(d.content.terminal))
      if (!needed.has(x)) delete d.content.terminal[x];
  }
  private move(d: RuntimeState, t: number): void {
    integer(t);
    if (t < d.t) fail("time.past", "Session time must be monotonic");
    this.c(d, t);
    d.t = t;
  }
  private due(d: RuntimeState, r: Reservation): number | null {
    if (r.domain === "session") return r.dueUs;
    if (d.content.clock.paused) return null;
    const delta = r.dueUs - this.c(d);
    if (delta < 0) fail("snapshot.timer", "Overdue content timer");
    return add(d.t, delta);
  }
  private advanceInternal(t: number, limit = Number.POSITIVE_INFINITY): string[] {
    integer(t);
    if (t < this.state.t) fail("time.past", "Session time must be monotonic");
    const trace: string[] = [];
    let boundaries = 0;
    for (;;) {
      const due = this.state.content.timers
        .map((r) => ({ r, t: this.due(this.state, r) }))
        .filter((x): x is { r: Reservation; t: number } => x.t !== null && x.t <= t)
        .sort((a, b) => a.t - b.t || a.r.ordinal - b.r.ordinal)[0];
      if (!due || boundaries === limit) break;
      if (++boundaries > this.def.budget.boundaries)
        fail("runtime.budget", "Advance boundary budget exceeded");
      this.transaction((d) => {
        this.move(d, due.t);
        const r = d.content.timers.find((x) => x.uid === due.r.uid);
        if (!r) fail("timer.missing", "Missing timer");
        d.content.timers = d.content.timers.filter((x) => x.uid !== r.uid);
        if (r.epoch !== d.epoch || !this.alive(d, r.owner)) return;
        if (r.kind === "gate") {
          d.content.gate = null;
          return;
        }
        if (r.kind === "simulation") {
          d.content.simulation.tick = add(d.content.simulation.tick, 1);
          this.drain(d, [], this.def.simulation?.actions ?? [], trace, [], true);
          this.simulationTimer(d);
          return;
        }
        if (r.kind === "animation") {
          const a = d.content.animations[r.animationUid ?? ""];
          if (!a || !deliveryMatches(r, { epoch: d.epoch, generation: a.generation })) return;
          const def = this.def.animations.find(
            (x) => x.id === a.definitionId,
          ) as CoreProject["animations"][number];
          a.temporal = temporalAt(a.temporal, def, this.c(d));
          a.temporal.status = "completed";
          a.temporal.completed = true;
          const event: Event = {
            type: "animation.complete",
            payload: { uid: a.uid, definitionId: a.definitionId },
          };
          if (def.fill === "restore") {
            delete d.content.animations[a.uid];
            d.content.terminal[a.uid] = a;
          }
          this.drain(d, [event], [], trace, [], true);
          this.gc(d);
        } else if (r.event) this.drain(d, [r.event], [], trace, [], true);
      });
      this.operations.push({
        kind: "boundary",
        timeUs: due.t,
        reservationUid: due.r.uid,
        hash: this.stateHash(),
      });
    }
    if (this.state.t !== t) this.transaction((d) => this.move(d, t));
    return trace;
  }
  private simulationTimer(d: RuntimeState): void {
    if (!this.def.simulation) return;
    const due = add(
      d.content.simulation.originC,
      integer((d.content.simulation.tick + 1) * this.def.simulation.stepUs),
    );
    this.reserve(d, {
      id: "simulation",
      domain: "content",
      dueUs: due,
      owner: this.owner(d, "Session"),
      kind: "simulation",
      event: null,
      animationUid: null,
      generation: 0,
    });
  }
  private back(d: RuntimeState, spec: VisualSpec, diagnostics: Diagnostic[]): Result["visual"] {
    const frame = d.history.pop();
    if (!frame) fail("history.empty", "No prior visit");
    const now = this.c(d),
      k = copy(d.content);
    for (const group of [k.animations, k.terminal])
      for (const a of Object.values(group)) {
        const def = this.def.animations.find(
          (x) => x.id === a.definitionId,
        ) as CoreProject["animations"][number];
        a.temporal = temporalAt(a.temporal, def, now);
      }
    d.content = copy(frame.content);
    const c = this.c(d, frame.savedT);
    d.content.clock = { anchorT: d.t, anchorC: c, paused: d.content.clock.paused };
    d.epoch = add(d.epoch, 1);
    d.content.timers = d.content.timers.filter((x) => x.kind !== "animation");
    for (const r of d.content.timers) {
      if (r.domain === "session") r.dueUs = add(d.t, integer(r.dueUs - frame.savedT));
      r.epoch = d.epoch;
    }
    for (const a of Object.values(d.content.animations)) {
      const def = this.def.animations.find(
        (x) => x.id === a.definitionId,
      ) as CoreProject["animations"][number];
      a.temporal = temporalAt(a.temporal, def, c);
      const selected = restoreAnimation(a, k.animations[a.uid] ?? k.terminal[a.uid], def, c, {
        targetExists: d.content.objects[a.targetId]?.uid === a.targetUid,
        ownerExists: this.alive(d, a.owner),
        generation: this.next(d, "generation"),
      });
      if (!selected.instance) delete d.content.animations[a.uid];
      else {
        d.content.animations[a.uid] = selected.instance;
        if (selected.source === "saved-fallback")
          diagnostics.push({
            code: "animation.continue-fallback",
            path: a.uid,
            message: "Current instance unavailable; saved time restored",
          });
        this.scheduleAnimation(d, selected.instance);
      }
    }
    if (d.content.gate) d.content.gate.dueT = add(d.t, integer(d.content.gate.dueT - frame.savedT));
    if (this.def.simulation && !d.content.timers.some((t) => t.kind === "simulation"))
      this.simulationTimer(d);
    this.cleanup(d);
    this.gc(d);
    const request = visualRequest(
      spec,
      this.def.visuals,
      d.epoch,
      this.next(d, "generation"),
      new Set(Object.keys(d.content.objects)),
    );
    if (request.effectiveMode === "Instant" && spec.mode !== "Instant")
      diagnostics.push({
        code: "restore.visual-fallback",
        path: "/",
        message: "Visual trace/targets unavailable; Instant requested",
      });
    return request;
  }
  dispatch(input: RootEvent, visual: VisualSpec = { mode: "Instant" }): Result {
    const v = copy(visual);
    if (
      !v ||
      typeof v !== "object" ||
      Array.isArray(v) ||
      !["Instant", "Reverse", "Custom"].includes(v.mode) ||
      Object.keys(v).some((k) => !["mode", "templateId"].includes(k))
    )
      fail("visual.mode", "Invalid visual request");
    if (v.mode === "Custom" && typeof v.templateId !== "string")
      fail("visual.template", "Custom needs template");
    visual = v;
    const e = copy(input);
    if (!e || typeof e !== "object" || Array.isArray(e))
      fail("event.shape", "Expected root object");
    if (
      Object.keys(e).some(
        (k) =>
          !["type", "payload", "timeUs", "rootSeq", "expectedEpoch", "expectedVisit"].includes(k),
      )
    )
      fail("event.shape", "Unexpected root field");
    integer(e.timeUs);
    integer(e.rootSeq, 1);
    this.eventValid(e);
    if (e.rootSeq !== this.state.rootSeq + 1) fail("event.order", "Expected next root sequence");
    const before = this.stateHash();
    const trace = this.advanceInternal(e.timeUs);
    if (this.stateHash() !== before)
      this.operations.push({ kind: "advance", timeUs: this.state.t, hash: this.stateHash() });
    const diagnostics: Diagnostic[] = [];
    let request: Result["visual"] = null;
    this.transaction((d) => {
      if (
        (e.expectedEpoch !== undefined && e.expectedEpoch !== d.epoch) ||
        (e.expectedVisit !== undefined && e.expectedVisit !== d.content.visitUid)
      )
        fail("event.stale", "Stale epoch or visit");
      const bypass = ["back", "pause-content", "resume-content", "emergency-stop"].includes(e.type);
      if (!bypass && d.content.gate?.events.includes(e.type))
        fail("event.busy", "Navigation gated");
      d.rootSeq = e.rootSeq;
      if (e.type === "back") {
        request = this.back(d, visual, diagnostics);
        trace.push("back");
      } else if (
        e.type === "pause-content" ||
        e.type === "resume-content" ||
        e.type === "emergency-stop"
      ) {
        const c = this.c(d);
        d.content.clock = { anchorT: d.t, anchorC: c, paused: e.type !== "resume-content" };
        if (e.type === "emergency-stop") {
          d.content.progressionHeld = true;
          d.content.gate = null;
          d.content.timers = d.content.timers.filter((x) => x.kind !== "gate");
        }
      } else if (e.type === "hold-progression") {
        d.content.progressionHeld = e.payload.held as boolean;
        if (!d.content.progressionHeld && d.content.deferred) {
          const deferred = d.content.deferred;
          d.content.deferred = null;
          this.drain(d, [deferred], [], trace, diagnostics, false, true);
        }
      } else this.drain(d, [e], [], trace, diagnostics);
    });
    const result = { hash: this.stateHash(), trace, diagnostics, visual: request };
    this.operations.push({ kind: "dispatch", input: e, hash: result.hash });
    return result;
  }
  advanceTo(t: number): Result {
    const trace = this.advanceInternal(t);
    const result = { hash: this.stateHash(), trace, diagnostics: [], visual: null };
    this.operations.push({ kind: "advance", timeUs: t, hash: result.hash });
    return result;
  }
  evaluate(t = this.state.t): {
    sessionUs: number;
    contentUs: number;
    stateId: string;
    visitUid: string;
    noteId: string | null;
    objects: Content["objects"];
    animations: Content["animations"];
  } {
    integer(t);
    if (t > this.state.t)
      fail("time.future", "Advance a clone before observing an uncommitted time");
    if (t < this.state.content.clock.anchorT) fail("time.past", "Before retained clock segment");
    const c = this.c(this.state, t);
    const animations = copy(this.state.content.animations);
    for (const a of Object.values(animations)) {
      const def = this.def.animations.find(
        (x) => x.id === a.definitionId,
      ) as CoreProject["animations"][number];
      if (c >= a.temporal.anchorC) a.temporal = temporalAt(a.temporal, def, c);
      else fail("time.past", "Before retained animation segment");
    }
    return {
      sessionUs: t,
      contentUs: c,
      stateId: this.state.content.stateId,
      visitUid: this.state.content.visitUid,
      noteId: this.state.content.noteId,
      objects: copy(this.state.content.objects),
      animations,
    };
  }
  snapshot(): Snapshot {
    return {
      formatVersion: 1,
      runtimeVersion: 1,
      projectHash: this.compiled.hash,
      state: copy(this.state),
      stateHash: this.stateHash(),
    };
  }
  stateHash(): string {
    return logicalHash(this.state);
  }
  /** @internal One recorded successful boundary, including prefixes of failed advances. */
  replayBoundary(timeUs: number, reservationUid: number): Result {
    const first = this.state.content.timers
      .map((r) => ({ r, t: this.due(this.state, r) }))
      .filter((x) => x.t !== null)
      .sort((a, b) => (a.t as number) - (b.t as number) || a.r.ordinal - b.r.ordinal)[0];
    if (!first || first.t !== timeUs || first.r.uid !== reservationUid)
      fail("replay.boundary", "Boundary order differs");
    const trace = this.advanceInternal(timeUs, 1);
    return { hash: this.stateHash(), trace, diagnostics: [], visual: null };
  }
  exportLog(): Log {
    return {
      formatVersion: 1,
      runtimeVersion: 1,
      projectHash: this.compiled.hash,
      initial: copy(this.initial),
      operations: copy(this.operations),
    };
  }
}
export function createRuntime(project: CompiledProject, options: { seed: number }): Runtime {
  return new Runtime(project, options);
}
export function restore(project: CompiledProject, snapshot: Snapshot): Runtime {
  if (
    !snapshot ||
    typeof snapshot !== "object" ||
    !snapshot.state ||
    typeof snapshot.state !== "object"
  )
    fail("snapshot.shape", "Expected snapshot state");
  return new Runtime(project, { seed: snapshot.state.seed }, snapshot);
}
export function replay(project: CompiledProject, log: Log): Runtime {
  const data = copy(log);
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).sort().join(",") !==
      "formatVersion,initial,operations,projectHash,runtimeVersion" ||
    !Array.isArray(data.operations) ||
    data.operations.length > 1000000
  )
    fail("replay.shape", "Invalid log envelope or budget");
  for (const op of data.operations) {
    if (!op || typeof op !== "object") fail("replay.shape", "Expected log operation");
    const keys =
      op.kind === "advance"
        ? ["hash", "kind", "timeUs"]
        : op.kind === "boundary"
          ? ["hash", "kind", "reservationUid", "timeUs"]
          : op.kind === "dispatch"
            ? ["hash", "input", "kind"]
            : [];
    if (Object.keys(op).sort().join(",") !== keys.join(","))
      fail("replay.shape", "Invalid operation");
  }
  if (data.formatVersion !== 1 || data.runtimeVersion !== 1 || data.projectHash !== project.hash)
    fail("replay.incompatible", "Log version/project mismatch");
  const r = restore(project, data.initial);
  for (const op of data.operations) {
    const result =
      op.kind === "advance"
        ? r.advanceTo(op.timeUs)
        : op.kind === "boundary"
          ? r.replayBoundary(op.timeUs, op.reservationUid)
          : r.dispatch(op.input);
    if (result.hash !== op.hash) fail("replay.diverged", "Replay hash mismatch");
  }
  return r;
}
