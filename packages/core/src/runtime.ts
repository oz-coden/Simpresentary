import {
  animationDelay,
  controlTemporal,
  initialTemporal,
  restoreAnimation,
  temporalAt,
  visualRequest,
} from "./animation.js";
import { deliveryMatches } from "./delivery.js";
import {
  capturedTracks,
  compose,
  contributionsFor,
  PROPERTY_DEFAULTS,
  resolveProperties,
  samplePosition,
} from "./evaluation.js";
import { cloneOwned, contentCandidate, own } from "./internal.js";
import {
  LOG_CHUNK_BYTES,
  LOG_CHUNK_RECORDS,
  type LogOperation,
  OperationLog,
  validateEnd,
  validateOperation,
} from "./log.js";
import type {
  Action,
  AnimationInstance,
  CompiledProject,
  Content,
  CoreProject,
  DeferredSource,
  Event,
  Expr,
  Guard,
  HistoryFrame,
  Log,
  LogEnd,
  Owner,
  Reservation,
  Result,
  RootEvent,
  RuntimeState,
  SegmentedLog,
  Snapshot,
  StateDefinition,
  VisualSpec,
} from "./model.js";
import {
  LOG_FORMAT_VERSION,
  PROPERTY_TYPES,
  SNAPSHOT_FORMAT_VERSION,
  validateProperty,
} from "./model.js";
import { randomNext, streamSeed } from "./random.js";
import { Scheduler } from "./scheduler.js";
import { logicalHash, type ValidationCache, validateState, validationCache } from "./snapshot.js";
import {
  add,
  BoundaryYield,
  canonical,
  copy,
  type Diagnostic,
  deferredEventClass,
  fail,
  finite,
  hash,
  identifier,
  integer,
  internalEvent,
  parseJson,
  type Scalar,
} from "./value.js";
export class Runtime {
  private state: RuntimeState;
  private readonly compiled: CompiledProject;
  get project(): CompiledProject {
    return copy(this.compiled);
  }
  private initial: Snapshot;
  private log: OperationLog;
  private busy = false;
  private scheduler: Scheduler | null = null;
  private timerJournal: { removed: number[]; added: Reservation[] } | null = null;
  private validation: ValidationCache;
  private currentHash: string | null = null;
  private readonly statesById: Map<string, StateDefinition>;
  private readonly eventsById: Map<string, CoreProject["events"][number]>;
  private readonly variablesById: Map<string, CoreProject["variables"][number]>;
  constructor(project: CompiledProject, options: { seed: number }, snapshot?: Snapshot) {
    this.compiled = copy(project);
    project = this.compiled;
    if (snapshot !== undefined) {
      snapshot = copy(snapshot);
      if (
        !snapshot ||
        typeof snapshot !== "object" ||
        Array.isArray(snapshot) ||
        !snapshot.state ||
        typeof snapshot.state !== "object"
      )
        fail("snapshot.shape", "Expected snapshot state");
    }
    if (project.contractVersion !== 1 || project.hash !== hash(project.definition))
      fail("project.hash", "Invalid compiled project");
    this.validation = validationCache(this.compiled);
    this.statesById = new Map(this.def.states.map((x) => [x.id, x]));
    this.eventsById = new Map(this.def.events.map((x) => [x.id, x]));
    this.variablesById = new Map(this.def.variables.map((x) => [x.id, x]));
    const seed = integer(snapshot ? snapshot.state.seed : options.seed);
    if (seed > 0xffffffff) fail("random.seed", "Seed must be uint32");
    this.state = snapshot ? snapshot.state : this.empty(seed);
    if (snapshot) {
      if (
        Object.keys(snapshot).sort().join(",") !==
        "formatVersion,projectHash,runtimeVersion,state,stateHash"
      )
        fail("snapshot.shape", "Unexpected snapshot envelope");
      if (
        snapshot.formatVersion !== SNAPSHOT_FORMAT_VERSION ||
        snapshot.runtimeVersion !== 1 ||
        snapshot.projectHash !== project.hash ||
        snapshot.stateHash !== logicalHash(snapshot.state)
      )
        fail("snapshot.incompatible", "Snapshot version/project/hash mismatch");
      validateState(this.compiled, this.state);
      for (const frame of this.state.history) this.validation.frames.add(frame);
    } else {
      const trace: string[] = [],
        diagnostics: Diagnostic[] = [];
      this.transaction((d) => {
        const pending = this.def.objects.filter((o) => o.initial);
        while (pending.length) {
          const index = pending.findIndex((o) => !o.parentId || own(d.content.objects, o.parentId));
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
    this.initial = {
      formatVersion: SNAPSHOT_FORMAT_VERSION,
      runtimeVersion: 1,
      projectHash: this.compiled.hash,
      state: this.state,
      stateHash: this.stateHash(),
    };
    this.log = new OperationLog(this.stateHash());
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
    const x = this.statesById.get(id);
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
      const o = own(d.content.objects, objectId ?? "");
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
    this.timerJournal = { removed: [], added: [] };
    try {
      // Current content is private and validated. History frames are immutable after commit.
      const d: RuntimeState = {
        ...this.state,
        allocator: { ...this.state.allocator },
        content: contentCandidate(this.state.content),
        history: [...this.state.history],
      };
      run(d);
      d.commitSeq = add(d.commitSeq, 1);
      this.check(d);
      const digest = hash({ ...d, commitSeq: 0 }, this.validation.canonical);
      for (const frame of d.history) this.validation.frames.add(frame);
      if (this.scheduler) {
        if (d.epoch !== this.state.epoch) this.scheduler = null;
        else {
          for (const uid of this.timerJournal.removed) this.scheduler.remove(uid);
          for (const timer of this.timerJournal.added)
            if (d.content.timers.some((t) => t.uid === timer.uid)) this.scheduler.add(timer);
        }
      }
      this.state = d;
      this.currentHash = digest;
    } finally {
      this.timerJournal = null;
      this.busy = false;
    }
  }
  private check(d = this.state): void {
    validateState(this.compiled, d, this.validation);
    const instances = copy(d.content.animations);
    for (const a of Object.values(instances)) {
      const ad = this.validation.animations.get(a.definitionId);
      if (ad) a.temporal = temporalAt(a.temporal, ad, this.c(d));
    }
    if (Object.keys(instances).length) resolveProperties(this.def, d.content.objects, instances);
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
    const v = this.variablesById.get(id);
    if (!v) fail("reference.variable", "Unknown variable");
    if (typeof value !== v.type) fail("variable.type", `Wrong value for ${id}`);
    if (typeof value === "number") finite(value);
    d.content.variables[id] = value;
  }
  private create(d: RuntimeState, id: string, templateId: string): void {
    identifier(id);
    if (Object.hasOwn(d.allocator.usedIds, id))
      fail("object.reused", `Object ID already used: ${id}`);
    const def = this.validation.objects.get(id),
      template = this.validation.objects.get(templateId);
    if (!def || !template || def.kind !== template.kind)
      fail("reference.object", "Invalid object/template");
    if (def.parentId && !own(d.content.objects, def.parentId))
      fail("reference.parent", "Parent is not alive");
    if (def.kind === "camera" && Object.values(d.content.objects).some((o) => o.kind === "camera"))
      fail("camera.multiple", "Only one camera may be alive");
    const uid = `o${this.next(d, "object")}`;
    d.allocator.usedIds = { ...d.allocator.usedIds, [id]: uid };
    d.content.objects[id] = {
      id,
      uid,
      kind: def.kind,
      parentId: def.parentId ?? null,
      base: template.base,
    };
  }
  private remove(d: RuntimeState, id: string): void {
    if (!own(d.content.objects, id)) fail("reference.object", "Object is not alive");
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
    this.removeTimers(
      d,
      (t) =>
        !this.alive(d, t.owner) ||
        (t.kind === "animation" &&
          d.content.animations[t.animationUid ?? ""]?.generation !== t.generation),
    );
  }
  private removeTimers(d: RuntimeState, remove: (timer: Reservation) => boolean): void {
    d.content.timers = d.content.timers.filter((timer) => {
      if (!remove(timer)) return true;
      this.timerJournal?.removed.push(timer.uid);
      return false;
    });
  }
  private reserve(d: RuntimeState, r: Omit<Reservation, "uid" | "ordinal" | "epoch">): void {
    if (d.content.timers.some((x) => x.id === r.id))
      fail("timer.duplicate", "Timer ID is already pending");
    const uid = this.next(d, "reservation");
    const timer = { ...r, uid, ordinal: uid, epoch: d.epoch };
    d.content.timers.push(timer);
    this.timerJournal?.added.push(timer);
  }
  private scheduleAnimation(d: RuntimeState, a: AnimationInstance): void {
    this.removeTimers(d, (x) => x.animationUid === a.uid);
    const def = this.validation.animations.get(a.definitionId);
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
    const def = this.validation.animations.get(id);
    if (!def) fail("reference.animation", "Missing animation");
    const object = own(d.content.objects, def.targetId);
    if (!object) fail("reference.object", "Animation target is not alive");
    const uid = `a${this.next(d, "animation")}`;
    const a: AnimationInstance = {
      uid,
      definitionId: id,
      definitionHash: this.validation.hashes.get(id) as string,
      targetId: object.id,
      targetUid: object.uid,
      owner: this.owner(d, def.scope, object.id),
      startOrdinal: this.next(d, "start"),
      generation: this.next(d, "generation"),
      temporal: initialTemporal(def, this.c(d)),
      tracks: def.tracks,
    };
    d.content.animations[uid] = a;
    this.scheduleAnimation(d, a);
  }
  private releaseTracks(d: RuntimeState, prior: AnimationInstance, indexes: number[]): void {
    const released = [...new Set([...(prior.released ?? []), ...indexes])].sort((a, b) => a - b);
    if (released.length === prior.tracks.length) {
      delete d.content.animations[prior.uid];
      delete d.content.terminal[prior.uid];
      this.removeTimers(d, (t) => t.animationUid === prior.uid);
    } else {
      const next = { ...prior, released };
      if (d.content.animations[prior.uid]) d.content.animations[prior.uid] = next;
      else d.content.terminal[prior.uid] = next;
    }
  }
  private retarget(d: RuntimeState, action: Extract<Action, { op: "retarget" }>): void {
    const def = this.validation.animations.get(action.id);
    if (!def) fail("reference.animation", "Missing Retarget definition");
    const current = copy(d.content.animations);
    for (const a of Object.values(current)) {
      const ad = this.validation.animations.get(a.definitionId);
      if (ad) a.temporal = temporalAt(a.temporal, ad, this.c(d));
    }
    const source = action.sourceUid ? current[action.sourceUid] : undefined;
    if (action.sourceUid && !source) fail("reference.animation", "Retarget source is not live");
    if (source && source.targetId !== def.targetId)
      fail("retarget.binding", "Retarget source belongs to another target");
    const props = action.properties ?? def.tracks.map((t) => t.property),
      captures = [];
    const offset = samplePosition(def, initialTemporal(def, this.c(d)));
    for (const [trackIndex, t] of def.tracks.entries())
      if (props.includes(t.property)) {
        const contributions = contributionsFor(this.def, current, def.targetId, t.property);
        if (
          source &&
          t.composition !== "Replace" &&
          !contributions.some((c) => c.uid === source.uid && c.mode === t.composition)
        )
          fail("retarget.slot", "Explicit source has no live slot for this property/mode");
        const camera = this.def.objects.find((o) => o.id === def.targetId)?.kind === "camera";
        const fallback =
          camera && t.property === "centerX"
            ? this.def.logicalViewport.width / 2
            : camera && t.property === "centerY"
              ? this.def.logicalViewport.height / 2
              : PROPERTY_DEFAULTS[t.property];
        const base = d.content.objects[def.targetId]?.base[t.property] ?? fallback ?? 0;
        const value =
          t.composition === "Replace"
            ? compose(t.property, base, contributions).replaceValue
            : (contributions.find((c) => c.uid === action.sourceUid && c.mode === t.composition)
                ?.value ?? (t.composition === "Add" ? 0 : 1));
        captures.push({ trackIndex, offsetUs: offset, value });
      }
    if (captures.length !== props.length)
      fail("retarget.track", "Unknown or duplicate Retarget property");
    for (const prior of Object.values(d.content.animations))
      if (prior.targetId === def.targetId) {
        const indexes = prior.tracks
          .map((t, i) =>
            props.includes(t.property) &&
            def.tracks.some(
              (nt) => nt.property === t.property && nt.composition === t.composition,
            ) &&
            (t.composition === "Replace" || prior.uid === action.sourceUid)
              ? i
              : -1,
          )
          .filter((i) => i >= 0);
        if (indexes.length) this.releaseTracks(d, prior, indexes);
      }
    this.start(d, action.id);
    const uid = `a${d.allocator.animation}`,
      next = d.content.animations[uid];
    if (!next) fail("reference.animation", "Missing new Retarget instance");
    next.captures = captures;
    next.tracks = capturedTracks(def, captures);
    next.released = def.tracks
      .map((t, i) => (props.includes(t.property) ? -1 : i))
      .filter((i) => i >= 0);
    if (action.paused !== undefined || source?.temporal.paused)
      next.temporal.paused = action.paused ?? true;
    this.scheduleAnimation(d, next);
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
    const def = this.eventsById.get(e.type);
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
    completionSource?: DeferredSource,
  ): void {
    type Delivery = { event: Event; reservation?: Reservation; cancelled?: boolean };
    const queue: Delivery[] = cloneOwned(events).map((event) => ({ event }));
    const pending = new Map<string, Delivery>();
    const validDelivery = (delivery: Delivery): boolean =>
      !delivery.cancelled &&
      (!delivery.reservation ||
        (delivery.reservation.epoch === d.epoch && this.alive(d, delivery.reservation.owner)));
    let cursor = 0;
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
            const s = {
              ...(own(d.content.random, a.stream) ?? {
                state: streamSeed(d.seed, a.stream),
                calls: 0,
              }),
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
            internalEvent(a.event.type);
            this.eventValid(a.event);
            queue.push({ event: cloneOwned(a.event) });
            break;
          case "schedule": {
            identifier(a.id);
            integer(a.delayUs);
            internalEvent(a.event.type);
            this.eventValid(a.event);
            const owner = this.owner(d, a.scope, a.objectId);
            const prior = pending.get(a.id);
            if (prior && !validDelivery(prior)) {
              // Keep the old FIFO slot as a tombstone; release only its name binding.
              prior.cancelled = true;
              pending.delete(a.id);
            }
            if (pending.has(a.id) || d.content.timers.some((x) => x.id === a.id))
              fail("timer.duplicate", "Timer ID already pending");
            if (a.delayUs === 0) {
              const uid = this.next(d, "reservation");
              const delivery: Delivery = {
                event: cloneOwned(a.event),
                reservation: {
                  id: a.id,
                  uid,
                  ordinal: uid,
                  epoch: d.epoch,
                  event: cloneOwned(a.event),
                  owner,
                  domain: a.domain,
                  dueUs: a.domain === "session" ? d.t : this.c(d),
                  kind: "event",
                  animationUid: null,
                  generation: 0,
                },
              };
              pending.set(a.id, delivery);
              queue.push(delivery);
            } else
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
            identifier(a.id);
            if (pending.has(a.id)) {
              const delivery = pending.get(a.id);
              if (delivery) delivery.cancelled = true;
              pending.delete(a.id);
            }
            this.removeTimers(d, (t) => t.id === a.id);
            break;
          case "create":
            this.create(d, a.id, a.templateId);
            break;
          case "remove":
            this.remove(d, a.id);
            break;
          case "set-object": {
            const prior = own(d.content.objects, a.id);
            if (!prior) fail("reference.object", "Object not alive");
            const o = { ...prior, base: { ...prior.base } };
            d.content.objects[a.id] = o;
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
          case "release-slot": {
            const prior = this.instance(d, a.uid);
            if (!prior) fail("reference.animation", "Missing slot instance");
            const indexes = prior.tracks
              .map((t, i) => (t.property === a.property ? i : -1))
              .filter((i) => i >= 0);
            if (!indexes.length) fail("retarget.track", "Missing property slot");
            this.releaseTracks(d, prior, indexes);
            break;
          }
          case "retarget": {
            this.retarget(d, a);
            break;
          }
          case "control": {
            const prior = own(d.content.animations, a.uid);
            if (!prior) fail("reference.animation", "Missing instance");
            const x = { ...prior };
            d.content.animations[a.uid] = x;
            const def = this.def.animations.find(
              (t) => t.id === x.definitionId,
            ) as CoreProject["animations"][number];
            x.temporal = controlTemporal(x.temporal, def, this.c(d), a);
            x.generation = this.next(d, "generation");
            this.scheduleAnimation(d, x);
            break;
          }
          case "stop":
            if (!this.instance(d, a.uid)) fail("reference.animation", "Missing instance");
            delete d.content.animations[a.uid];
            delete d.content.terminal[a.uid];
            this.cleanup(d);
            break;
          case "gate": {
            integer(a.durationUs, 1);
            for (const e of a.events)
              if (["back", "pause-content", "resume-content", "emergency-stop"].includes(e))
                fail("gate.event", "Ungateable event");
            this.removeTimers(d, (x) => x.kind === "gate");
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
    while (cursor < queue.length) {
      if (++count > this.def.budget.events)
        fail("runtime.budget", "Internal event budget exceeded");
      const delivery = queue[cursor++] as Delivery;
      const r = delivery.reservation;
      if (r && pending.get(r.id) === delivery) pending.delete(r.id);
      if (!validDelivery(delivery)) continue;
      const e = delivery.event;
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
        const kind = deferredEventClass(e.type);
        if (kind === "animation" && completionSource?.kind !== "animation")
          fail("event.deferred", "Completion needs its delivered generation");
        d.content.deferred ??= {
          type: e.type,
          payload: copy(e.payload),
          visitUid: d.content.visitUid,
          source: kind === "animation" ? copy(completionSource as DeferredSource) : { kind },
        };
        continue;
      }
      if (edge.target !== undefined) {
        const frame: HistoryFrame = { savedT: d.t, content: contentCandidate(d.content) };
        d.history.push(frame);
        if (d.history.length > this.def.budget.history) d.history.shift();
        run(state.exit, e.payload);
        for (const g of [d.content.animations, d.content.terminal])
          for (const x of Object.values(g)) if (x.owner.scope === "State") delete g[x.uid];
        this.removeTimers(d, (x) => x.owner.scope === "State");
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
  private instance(d: RuntimeState, uid: string): AnimationInstance | undefined {
    return own(d.content.animations, uid) ?? own(d.content.terminal, uid);
  }
  private classify(d: RuntimeState, a: AnimationInstance): void {
    delete d.content.animations[a.uid];
    delete d.content.terminal[a.uid];
    const definition = this.validation.animations.get(a.definitionId);
    if (a.temporal.completed && definition?.fill === "restore") d.content.terminal[a.uid] = a;
    else d.content.animations[a.uid] = a;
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
  private advanceInternal(
    t: number,
    limit = Number.POSITIVE_INFINITY,
    budget = this.def.budget.boundaries,
  ): string[] {
    integer(t);
    if (t < this.state.t) fail("time.past", "Session time must be monotonic");
    const trace: string[] = [];
    let boundaries = 0;
    for (;;) {
      this.scheduler ??= new Scheduler(this.state.content.timers);
      const due = this.scheduler.next(this.state);
      if (!due || due.t > BigInt(t) || boundaries === limit) break;
      if (++boundaries > Math.min(budget, this.def.budget.boundaries)) throw new BoundaryYield();
      this.transaction((d) => {
        this.move(d, integer(Number(due.t)));
        const r = d.content.timers.find((x) => x.uid === due.r.uid);
        if (!r) fail("timer.missing", "Missing timer");
        this.removeTimers(d, (x) => x.uid === r.uid);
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
          const prior = d.content.animations[r.animationUid ?? ""];
          if (!prior || !deliveryMatches(r, { epoch: d.epoch, generation: prior.generation }))
            return;
          const a = { ...prior };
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
          this.classify(d, a);
          this.drain(d, [event], [], trace, [], true, false, {
            kind: "animation",
            generation: a.generation,
            targetUid: a.targetUid,
            owner: copy(a.owner),
            startOrdinal: a.startOrdinal,
          });
          this.gc(d);
        } else if (r.event) this.drain(d, [r.event], [], trace, [], true);
      });
      this.log.append({
        kind: "boundary",
        timeUs: integer(Number(due.t)),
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
      k = cloneOwned(d.content);
    for (const group of [k.animations, k.terminal])
      for (const a of Object.values(group)) {
        const def = this.def.animations.find(
          (x) => x.id === a.definitionId,
        ) as CoreProject["animations"][number];
        a.temporal = temporalAt(a.temporal, def, now);
      }
    d.content = cloneOwned(frame.content);
    const c = this.c(d, frame.savedT);
    d.content.clock = { anchorT: d.t, anchorC: c, paused: d.content.clock.paused };
    d.epoch = add(d.epoch, 1);
    d.content.timers = d.content.timers.filter((x) => x.kind !== "animation");
    for (const r of d.content.timers) {
      if (r.domain === "session") r.dueUs = add(d.t, integer(r.dueUs - frame.savedT));
      r.epoch = d.epoch;
    }
    const candidates = [
      ...Object.values(d.content.animations),
      ...Object.values(d.content.terminal),
    ];
    d.content.animations = {};
    d.content.terminal = {};
    for (const a of candidates) {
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
        this.classify(d, selected.instance);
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
          ![
            "type",
            "payload",
            "timeUs",
            "rootSeq",
            "expectedEpoch",
            "expectedVisit",
            "atCommitted",
          ].includes(k),
      )
    )
      fail("event.shape", "Unexpected root field");
    integer(e.timeUs);
    integer(e.rootSeq, 1);
    if (e.expectedEpoch !== undefined) integer(e.expectedEpoch);
    if (
      e.expectedVisit !== undefined &&
      (typeof e.expectedVisit !== "string" || !/^v[1-9]\d{0,15}$/.test(e.expectedVisit))
    )
      fail("event.shape", "Invalid expected visit");
    this.eventValid(e);
    if (e.type === "animation.complete") fail("event.root", "Completion is runtime-generated only");
    if (e.rootSeq !== this.state.rootSeq + 1) fail("event.order", "Expected next root sequence");
    if (
      Object.hasOwn(e, "atCommitted") &&
      (e.atCommitted !== true ||
        e.timeUs !== this.state.t ||
        !["back", "pause-content", "emergency-stop"].includes(e.type))
    )
      fail(
        "event.boundary",
        "Committed-prefix delivery is restricted to rescue controls at current T",
      );
    const before = this.stateHash();
    const trace = e.atCommitted ? [] : this.advanceInternal(e.timeUs);
    if (this.stateHash() !== before)
      this.log.append({ kind: "advance", timeUs: this.state.t, hash: this.stateHash() });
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
          this.removeTimers(d, (x) => x.kind === "gate");
        }
      } else if (e.type === "hold-progression") {
        d.content.progressionHeld = e.payload.held as boolean;
        if (!d.content.progressionHeld && d.content.deferred) {
          const deferred = d.content.deferred;
          d.content.deferred = null;
          if (
            deferred.visitUid !== d.content.visitUid ||
            deferred.source.kind !== deferredEventClass(deferred.type)
          )
            fail("event.deferred", "Deferred delivery differs from this visit/source");
          this.drain(
            d,
            [{ type: deferred.type, payload: deferred.payload }],
            [],
            trace,
            diagnostics,
            false,
            true,
          );
        }
      } else this.drain(d, [e], [], trace, diagnostics);
    });
    const result = { hash: this.stateHash(), trace, diagnostics, visual: request };
    this.log.append({ kind: "dispatch", input: e, hash: result.hash });
    return result;
  }
  advanceTo(t: number, boundaryBudget = this.def.budget.boundaries): Result {
    integer(boundaryBudget, 1);
    const trace = this.advanceInternal(t, Number.POSITIVE_INFINITY, boundaryBudget);
    const result = { hash: this.stateHash(), trace, diagnostics: [], visual: null };
    this.log.append({ kind: "advance", timeUs: t, hash: result.hash });
    return result;
  }
  /** Evaluate current navigation guards only. Never dispatch handlers or simulate entry. */
  navigationCandidates(events: readonly string[]) {
    const d = this.state,
      state = this.definition(d.content.stateId);
    const wanted = new Set(events);
    const uncertain = (g: Guard): boolean => {
      switch (g.op) {
        case "true":
          return false;
        case "and":
        case "or":
          return g.args.some(uncertain);
        case "not":
          return uncertain(g.arg);
        default:
          return [g.left, g.right].some((x) => "clock" in x || "payload" in x);
      }
    };
    let unknown =
      Boolean(d.content.deferred) ||
      d.content.timers.some((r) => r.kind === "event" || r.kind === "simulation") ||
      state.on.some((h) => wanted.has(h.event) && h.actions.length > 0);
    const resolved = new Set<string>(),
      targets = new Set<string>();
    for (const edge of [...state.transitions].sort((a, b) => b.priority - a.priority)) {
      if (!wanted.has(edge.event)) {
        unknown = true;
        continue;
      }
      if (resolved.has(edge.event)) continue;
      if (d.content.gate?.events.includes(edge.event) || (edge.guard && uncertain(edge.guard))) {
        unknown = true;
        resolved.add(edge.event);
        continue;
      }
      if (edge.guard && !this.guard(d, edge.guard, {})) continue;
      resolved.add(edge.event);
      if (edge.target) targets.add(edge.target);
      else if (edge.actions.length) unknown = true;
    }
    return { unknown, targets: [...targets] };
  }
  /** Read-only host observation. Never expose the private content/history by reference. */
  sessionInfo() {
    const { epoch, commitSeq, content } = this.state;
    return {
      epoch,
      commitSeq,
      paused: content.clock.paused,
      held: content.progressionHeld,
      noteId: content.noteId,
      nextDueUs: this.nextSessionBoundary(),
    };
  }
  private nextSessionBoundary() {
    this.scheduler ??= new Scheduler(this.state.content.timers);
    const t = this.scheduler.next(this.state)?.t;
    return t === undefined || t > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(t);
  }
  status() {
    this.scheduler ??= new Scheduler(this.state.content.timers);
    const pending = this.scheduler.next(this.state);
    return {
      pendingAtCommitted: Boolean(pending && pending.t <= BigInt(this.state.t)),
      sessionUs: this.state.t,
      contentUs: this.c(this.state),
      rootSeq: this.state.rootSeq,
      seed: this.state.seed,
      stateId: this.state.content.stateId,
      visitUid: this.state.content.visitUid,
      historyVisits: this.state.history.map((f) => f.content.visitUid),
      hasGeneralReservations: this.state.content.timers.some((t) => t.kind !== "animation"),
    };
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
      formatVersion: SNAPSHOT_FORMAT_VERSION,
      runtimeVersion: 1,
      projectHash: this.compiled.hash,
      state: copy(this.state),
      stateHash: this.stateHash(),
    };
  }
  stateHash(): string {
    this.currentHash ??= hash({ ...this.state, commitSeq: 0 }, this.validation.canonical);
    return this.currentHash;
  }
  /** @internal One recorded successful boundary, including prefixes of failed advances. */
  replayBoundary(timeUs: number, reservationUid: number): Result {
    integer(timeUs);
    integer(reservationUid, 1);
    this.scheduler ??= new Scheduler(this.state.content.timers);
    const first = this.scheduler.next(this.state);
    if (!first || first.t !== BigInt(timeUs) || first.r.uid !== reservationUid)
      fail("replay.boundary", "Boundary order differs");
    const trace = this.advanceInternal(timeUs, 1);
    return { hash: this.stateHash(), trace, diagnostics: [], visual: null };
  }
  exportLog(): Log | SegmentedLog {
    const initial = copy(this.initial),
      operations = this.log.flat();
    const header = {
      formatVersion: LOG_FORMAT_VERSION,
      runtimeVersion: 1 as const,
      projectHash: this.compiled.hash,
      initial,
      end: this.log.end(this.state.t, this.state.rootSeq, this.stateHash()),
    };
    return operations ? { ...header, operations } : { ...header, chunks: this.log.encoded() };
  }
  /** Complete JSON Lines: header, bounded operation arrays, then a required terminal manifest. */
  exportLogLines(): IterableIterator<string> {
    const header = canonical({
      formatVersion: LOG_FORMAT_VERSION,
      runtimeVersion: 1,
      projectHash: this.compiled.hash,
      initial: this.initial,
    });
    const chunks = this.log.encoded();
    const end = canonical(this.log.end(this.state.t, this.state.rootSeq, this.stateHash()));
    return (function* () {
      yield header;
      yield* chunks;
      yield end;
    })();
  }
}
export function createRuntime(project: CompiledProject, options: { seed: number }): Runtime {
  return new Runtime(project, options);
}
export function restore(project: CompiledProject, snapshot: Snapshot): Runtime {
  if (snapshot === undefined) fail("snapshot.shape", "Expected snapshot");
  return new Runtime(project, { seed: 0 }, snapshot);
}

function replayOperation(r: Runtime, op: LogOperation): void {
  validateOperation(op);
  const result =
    op.kind === "advance"
      ? r.advanceTo(op.timeUs)
      : op.kind === "boundary"
        ? r.replayBoundary(op.timeUs, op.reservationUid)
        : r.dispatch(op.input);
  if (result.hash !== op.hash) fail("replay.diverged", "Replay hash mismatch");
}
function replayHeader(
  project: CompiledProject,
  data: Pick<SegmentedLog, "formatVersion" | "runtimeVersion" | "projectHash" | "initial">,
): Runtime {
  if (
    data.formatVersion !== LOG_FORMAT_VERSION ||
    data.runtimeVersion !== 1 ||
    data.projectHash !== project.hash
  )
    fail("replay.incompatible", "Log version/project mismatch");
  return restore(project, data.initial);
}
function replayChunk(r: Runtime, operations: unknown): number {
  if (!Array.isArray(operations) || !operations.length || operations.length > LOG_CHUNK_RECORDS)
    fail("replay.budget", "Invalid log chunk");
  for (const operation of operations) replayOperation(r, operation as LogOperation);
  return operations.length;
}
function verifyEnd(r: Runtime, end: LogEnd, chunks: number, records: number): void {
  validateEnd(end);
  const state = r.snapshot().state;
  if (
    end.chunkCount !== chunks ||
    end.recordCount !== records ||
    end.timeUs !== state.t ||
    end.rootSeq !== state.rootSeq ||
    end.hash !== r.stateHash()
  )
    fail("replay.end", "Complete-log count/watermark/hash differs");
}
export function replay(project: CompiledProject, log: Log | SegmentedLog): Runtime {
  // Inspect descriptors before accessing untrusted values; never execute input getters.
  if (
    !log ||
    typeof log !== "object" ||
    Array.isArray(log) ||
    (Object.getPrototypeOf(log) !== Object.prototype && Object.getPrototypeOf(log) !== null) ||
    Object.getOwnPropertySymbols(log).length
  )
    fail("replay.shape", "Expected log object");
  for (const key of Object.getOwnPropertyNames(log)) {
    const descriptor = Object.getOwnPropertyDescriptor(log, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable)
      fail("replay.shape", "Log accessors/non-JSON fields forbidden");
  }
  if (log.formatVersion !== LOG_FORMAT_VERSION)
    fail("replay.incompatible", "Unsupported log format; complete format 3 required");
  const flat = Object.hasOwn(log, "operations");
  if (
    Object.keys(log).sort().join(",") !==
    (flat
      ? "end,formatVersion,initial,operations,projectHash,runtimeVersion"
      : "chunks,end,formatVersion,initial,projectHash,runtimeVersion")
  )
    fail("replay.shape", "Invalid complete-log envelope");
  const end = copy(log.end);
  validateEnd(end);
  const r = replayHeader(project, log);
  if (flat) {
    const operations = (log as Log).operations;
    const checked = parseJson(canonical(operations, LOG_CHUNK_BYTES), LOG_CHUNK_BYTES);
    if (!Array.isArray(checked)) fail("replay.shape", "Expected flat operation array");
    const count = checked.length ? replayChunk(r, checked) : 0;
    verifyEnd(r, end, count ? 1 : 0, count);
    return r;
  }
  const chunks = (log as SegmentedLog).chunks;
  if (
    !Array.isArray(chunks) ||
    Object.keys(chunks).length !== chunks.length ||
    Object.keys(chunks).some((key, i) => key !== String(i)) ||
    Object.getOwnPropertySymbols(chunks).length
  )
    fail("replay.shape", "Invalid chunk array");
  let records = 0;
  for (let i = 0; i < chunks.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(chunks, String(i));
    if (
      !descriptor ||
      !("value" in descriptor) ||
      !descriptor.enumerable ||
      typeof descriptor.value !== "string"
    )
      fail("replay.shape", "Expected chunk string");
    records = add(records, replayChunk(r, parseJson(descriptor.value, LOG_CHUNK_BYTES)));
  }
  verifyEnd(r, end, chunks.length, records);
  return r;
}
export function replayLogLines(project: CompiledProject, lines: Iterable<string>): Runtime {
  const iterator = lines[Symbol.iterator](),
    first = iterator.next();
  if (first.done || typeof first.value !== "string") fail("replay.shape", "Missing log header");
  const header = parseJson(
    first.value,
    64 * 1024 * 1024,
    2_000_000,
    128,
  ) as unknown as SegmentedLog;
  if (
    !header ||
    Array.isArray(header) ||
    Object.keys(header).sort().join(",") !== "formatVersion,initial,projectHash,runtimeVersion"
  )
    fail("replay.shape", "Invalid JSON Lines header");
  const r = replayHeader(project, header);
  let chunks = 0,
    records = 0;
  for (let item = iterator.next(); !item.done; item = iterator.next()) {
    if (typeof item.value !== "string") fail("replay.shape", "Expected log line");
    const value = parseJson(item.value, LOG_CHUNK_BYTES);
    if (!Array.isArray(value)) {
      verifyEnd(r, value as unknown as LogEnd, chunks, records);
      if (!iterator.next().done) fail("replay.end", "Data after complete-log end");
      return r;
    }
    records = add(records, replayChunk(r, value));
    chunks = add(chunks, 1);
  }
  return fail("replay.end", "Missing complete-log end");
}
