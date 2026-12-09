import { animationDelay, temporalAt, validateRate, validScope } from "./animation.js";
import { capturedTracks, resolveProperties } from "./evaluation.js";
import type { CompiledProject, Content, RuntimeState } from "./model.js";
import {
  LOG_FORMAT_VERSION,
  PROPERTY_TYPES,
  SNAPSHOT_FORMAT_VERSION,
  validateProperty,
} from "./model.js";
import {
  add,
  type CanonicalCache,
  canonical,
  copy,
  deferredEventClass,
  fail,
  finiteSpan,
  hash,
  identifier,
  integer,
  internalEvent,
  ratCompare,
  rational,
} from "./value.js";
export function logicalHash(state: RuntimeState): string {
  return hash({ ...state, commitSeq: 0 });
}
function record(value: unknown): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
  )
    fail("snapshot.shape", "Expected plain record");
}
function exactKeys(value: object, keys: string[]): void {
  record(value);
  if (Object.keys(value).length !== keys.length)
    fail("snapshot.shape", "Unexpected snapshot fields");
  for (const key of keys)
    if (!Object.hasOwn(value, key)) fail("snapshot.shape", "Missing snapshot field");
}
/** Defensive snapshot validation is independent of its integrity digest. */
export interface ValidationCache {
  frames: WeakSet<object>;
  reservations: WeakSet<object>;
  canonical: CanonicalCache;
  objects: Map<string, CompiledProject["definition"]["objects"][number]>;
  animations: Map<string, CompiledProject["definition"]["animations"][number]>;
  hashes: Map<string, string>;
  tracks: Map<string, string>;
}
export function validationCache(project: CompiledProject): ValidationCache {
  return {
    frames: new WeakSet(),
    reservations: new WeakSet(),
    canonical: new WeakMap(),
    objects: new Map(project.definition.objects.map((x) => [x.id, x])),
    animations: new Map(project.definition.animations.map((x) => [x.id, x])),
    hashes: new Map(project.definition.animations.map((x) => [x.id, hash(x)])),
    tracks: new Map(project.definition.animations.map((x) => [x.id, canonical(x.tracks)])),
  };
}
/** The cache is private to one Runtime; only committed immutable frames may be reused. */
export function validateState(
  project: CompiledProject,
  d: RuntimeState,
  trusted?: ValidationCache,
): void {
  try {
    // Reserve envelope overhead too: every committed state must roundtrip as a Snapshot/log header.
    canonical(
      {
        formatVersion: LOG_FORMAT_VERSION,
        runtimeVersion: 1,
        projectHash: project.hash,
        initial: {
          formatVersion: SNAPSHOT_FORMAT_VERSION,
          runtimeVersion: 1,
          projectHash: project.hash,
          state: d,
          stateHash: "0".repeat(64),
        },
      },
      64 * 1024 * 1024,
      trusted?.canonical,
    );
    const index = trusted ?? validationCache(project);
    const bindings = new Map<string, string>();
    const ordinals = new Map<number, string>();
    const reservationBindings = new Map<number, string>();
    const generations = new Map<number, string>();
    exactKeys(d, [
      "randomAlgorithm",
      "t",
      "rootSeq",
      "commitSeq",
      "epoch",
      "seed",
      "allocator",
      "content",
      "history",
    ]);
    if (d.randomAlgorithm !== "lcg32-fnv1a-utf16le-v1")
      fail("random.algorithm", "Unknown PRNG algorithm");
    for (const n of [d.t, d.rootSeq, d.commitSeq, d.epoch, d.seed]) integer(n);
    if (d.seed > 0xffffffff) fail("random.seed", "Invalid seed");
    exactKeys(d.allocator, [
      "object",
      "visit",
      "animation",
      "start",
      "reservation",
      "generation",
      "usedIds",
    ]);
    for (const [k, v] of Object.entries(d.allocator)) if (k !== "usedIds") integer(v as number);
    const def = project.definition;
    const variableIds = def.variables
      .map((x) => x.id)
      .sort()
      .join(",");
    record(d.allocator.usedIds);
    if (!Array.isArray(d.history)) fail("snapshot.shape", "Expected history array");
    const allocated = new Set<string>();
    for (const [id, uid] of Object.entries(d.allocator.usedIds)) {
      identifier(id);
      if (
        !index.objects.has(id) ||
        !/^o[1-9]\d*$/.test(uid) ||
        Number(uid.slice(1)) > d.allocator.object ||
        allocated.has(uid)
      )
        fail("snapshot.allocator", "Invalid allocated ID");
      allocated.add(uid);
    }
    // Distinct visits may share a state ID; a retained visit itself occurs exactly once.
    // Check the relation even when immutable frame contents are already trusted.
    const visitUids = new Set<string>();
    for (const c of [d.content, ...d.history.map((f) => f.content)]) {
      if (visitUids.has(c.visitUid)) fail("snapshot.identity", "Duplicate retained visit UID");
      visitUids.add(c.visitUid);
    }
    const content = (c: Content, t: number, live = false) => {
      exactKeys(c, [
        "clock",
        "stateId",
        "visitUid",
        "enteredC",
        "variables",
        "random",
        "objects",
        "animations",
        "terminal",
        "timers",
        "noteId",
        "gate",
        "progressionHeld",
        "deferred",
        "simulation",
      ]);
      for (const value of [c.variables, c.random, c.objects, c.animations, c.terminal])
        record(value);
      if (!Array.isArray(c.timers)) fail("snapshot.shape", "Expected timer array");
      exactKeys(c.simulation, ["tick", "originC"]);
      exactKeys(c.clock, ["anchorT", "anchorC", "paused"]);
      integer(c.clock.anchorT);
      integer(c.clock.anchorC);
      integer(c.enteredC);
      if (
        c.clock.anchorT > t ||
        typeof c.clock.paused !== "boolean" ||
        typeof c.progressionHeld !== "boolean"
      )
        fail("snapshot.clock", "Invalid clock");
      const now = c.clock.paused ? c.clock.anchorC : add(c.clock.anchorC, t - c.clock.anchorT);
      if (c.enteredC > now) fail("snapshot.clock", "State entry in future");
      if (
        !def.states.some((s) => s.id === c.stateId) ||
        !/^v[1-9]\d*$/.test(c.visitUid) ||
        Number(c.visitUid.slice(1)) > d.allocator.visit
      )
        fail("snapshot.state", "Invalid state or visit");
      if (Object.keys(c.variables).sort().join(",") !== variableIds)
        fail("snapshot.variables", "Variable set differs");
      for (const v of def.variables)
        if (typeof c.variables[v.id] !== v.type) fail("variable.type", "Incorrect saved variable");
      for (const [name, s] of Object.entries(c.random)) {
        identifier(name);
        exactKeys(s, ["state", "calls"]);
        integer(s.state);
        integer(s.calls);
        if (s.state > 0xffffffff) fail("snapshot.random", "Invalid PRNG state");
      }
      const ownerAlive = (o: { scope: string; uid: string }) =>
        validScope(o.scope) &&
        (o.scope === "State"
          ? o.uid === c.visitUid
          : o.scope === "Object"
            ? objectUids.has(o.uid)
            : o.uid === "session");
      const objectUids = new Set(Object.values(c.objects).map((o) => o.uid));
      const seen = new Set<string>();
      for (const [id, o] of Object.entries(c.objects)) {
        exactKeys(o, ["id", "uid", "kind", "parentId", "base"]);
        identifier(id);
        if (
          o.id !== id ||
          seen.has(o.uid) ||
          !/^o[1-9]\d*$/.test(o.uid) ||
          Number(o.uid.slice(1)) > d.allocator.object ||
          d.allocator.usedIds[id] !== o.uid
        )
          fail("snapshot.object", "Invalid object identity");
        seen.add(o.uid);
        if (o.parentId !== null && typeof o.parentId !== "string")
          fail("snapshot.parent", "Invalid parent type");
        record(o.base);
        const definition = index.objects.get(id);
        if (!definition || definition.kind !== o.kind)
          fail("snapshot.object", "Unknown object definition");
        for (const [k, v] of Object.entries(o.base)) {
          if (k === "assetId" && !def.assets.some((asset) => asset.id === v))
            fail("reference.asset", "Unknown saved asset");
          if (typeof v !== PROPERTY_TYPES[k]) fail("property.type", "Invalid base property");
          try {
            validateProperty(k, v);
          } catch {
            fail("property.constraint", "Invalid saved base property");
          }
        }
        let parent = o.parentId;
        const ancestors = new Set([id]);
        let depth = 0;
        while (parent) {
          if (++depth > 32 || ancestors.has(parent) || c.objects[parent]?.kind !== "group")
            fail("snapshot.parent", "Invalid parent");
          ancestors.add(parent);
          parent = c.objects[parent]?.parentId ?? null;
        }
      }
      if (Object.values(c.objects).filter((o) => o.kind === "camera").length > 1)
        fail("camera.multiple", "Only one camera may be alive");
      const animUids = new Set<string>();
      for (const group of [c.animations, c.terminal])
        for (const [uid, a] of Object.entries(group)) {
          exactKeys(a, [
            "uid",
            "definitionId",
            "definitionHash",
            "targetId",
            "targetUid",
            "owner",
            "startOrdinal",
            "generation",
            "temporal",
            "tracks",
            ...(Object.hasOwn(a, "captures") ? ["captures"] : []),
            ...(Object.hasOwn(a, "released") ? ["released"] : []),
          ]);
          exactKeys(a.owner, ["scope", "uid"]);
          const ad = index.animations.get(a.definitionId);
          if (
            !ad ||
            a.definitionHash !== index.hashes.get(a.definitionId) ||
            a.uid !== uid ||
            animUids.has(uid) ||
            !/^a[1-9]\d*$/.test(uid) ||
            Number(uid.slice(1)) > d.allocator.animation
          )
            fail("snapshot.animation", "Invalid animation identity");
          animUids.add(uid);
          if (
            a.targetId !== ad.targetId ||
            a.owner.scope !== ad.scope ||
            c.objects[a.targetId]?.uid !== a.targetUid ||
            !ownerAlive(a.owner)
          )
            fail("snapshot.owner", "Animation ownership invalid");
          if (a.owner.scope === "Object" && a.owner.uid !== a.targetUid)
            fail("snapshot.owner", "Object animation owner differs from target");
          if (!trusted) {
            const binding = canonical({
              definitionId: a.definitionId,
              definitionHash: a.definitionHash,
              targetId: a.targetId,
              targetUid: a.targetUid,
              owner: a.owner,
              startOrdinal: a.startOrdinal,
              tracks: a.tracks,
            });
            if (
              (bindings.has(uid) && bindings.get(uid) !== binding) ||
              (ordinals.has(a.startOrdinal) && ordinals.get(a.startOrdinal) !== uid)
            )
              fail("snapshot.identity", "Animation UID or start ordinal binding changed");
            if (generations.has(a.generation) && generations.get(a.generation) !== uid)
              fail("snapshot.identity", "Generation reused for another UID");
            generations.set(a.generation, uid);
            bindings.set(uid, binding);
            ordinals.set(a.startOrdinal, uid);
          }
          integer(a.startOrdinal, 1);
          integer(a.generation, 1);
          if (a.startOrdinal > d.allocator.start || a.generation > d.allocator.generation)
            fail("snapshot.counter", "Animation counter invalid");
          if (
            canonical(a.tracks, 64 * 1024 * 1024, trusted?.canonical) !==
            (Object.hasOwn(a, "captures")
              ? canonical(capturedTracks(ad, a.captures as NonNullable<typeof a.captures>))
              : index.tracks.get(a.definitionId))
          )
            fail("snapshot.tracks", "Captured tracks differ from explicit Phase 1 keys");
          if (
            Object.hasOwn(a, "captures") &&
            (!Array.isArray(a.captures) || a.captures.length > ad.tracks.length)
          )
            fail("snapshot.capture", "Invalid captures");
          for (const capture of a.captures ?? [])
            exactKeys(capture, ["trackIndex", "offsetUs", "value"]);
          if (
            Object.hasOwn(a, "released") &&
            (!Array.isArray(a.released) ||
              new Set(a.released).size !== a.released.length ||
              a.released.some(
                (i, n) =>
                  !Number.isSafeInteger(i) ||
                  i < 0 ||
                  i >= a.tracks.length ||
                  (n > 0 && i <= (a.released?.[n - 1] ?? -1)),
              ) ||
              a.released.length === a.tracks.length)
          )
            fail("snapshot.slot", "Invalid released slots");
          const s = a.temporal;
          exactKeys(s, [
            "anchorC",
            "life",
            "sample",
            "rate",
            "direction",
            "paused",
            "status",
            "completed",
          ]);
          integer(s.anchorC);
          if (s.anchorC > now) fail("snapshot.clock", "Animation anchor in future");
          for (const r of [s.rate, s.sample, s.life])
            if (!Array.isArray(r) || r.length !== 2)
              fail("snapshot.rational", "Expected rational pair");
          validateRate(s.rate);
          for (const r of [s.sample, s.life])
            if (canonical(rational(r[0], r[1])) !== canonical(r))
              fail("snapshot.rational", "Invalid rational normal form");
          if (
            ratCompare(s.life, [0, 1]) < 0 ||
            !["normal", "reverse"].includes(s.direction) ||
            typeof s.paused !== "boolean" ||
            !["active", "completed"].includes(s.status) ||
            s.completed !== (s.status === "completed")
          )
            fail("snapshot.temporal", "Invalid temporal status");
          const end = ad.count === null ? null : finiteSpan(ad.durationUs, ad.gapUs, ad.count);
          if (
            (end !== null && ratCompare(s.life, [end, 1]) > 0) ||
            (s.completed && (end === null || ratCompare(s.life, [end, 1]) !== 0))
          )
            fail("snapshot.temporal", "Invalid lifespan");
          if (end !== null && s.status === "active" && ratCompare(s.life, [end, 1]) === 0)
            fail("snapshot.temporal", "Active animation already exhausted");
          if (group === c.terminal && (!s.completed || ad.fill !== "restore"))
            fail("snapshot.ledger", "Invalid terminal classification");
          if (group === c.animations && s.completed && ad.fill === "restore")
            fail("snapshot.ledger", "Released completion in live map");
        }
      const timers = new Set<number>(),
        names = new Set<string>();
      for (const x of c.timers) {
        const known = trusted?.reservations.has(x);
        if (!known) {
          exactKeys(x, [
            "id",
            "uid",
            "ordinal",
            "epoch",
            "domain",
            "dueUs",
            "owner",
            "kind",
            "event",
            "animationUid",
            "generation",
          ]);
          exactKeys(x.owner, ["scope", "uid"]);
          if (typeof x.id !== "string" || !x.id.length)
            fail("snapshot.timer", "Missing reservation ID");
          integer(x.uid, 1);
          integer(x.ordinal, 1);
          integer(x.dueUs);
          integer(x.generation);
          integer(x.epoch);
        }
        if (
          timers.has(x.uid) ||
          names.has(x.id) ||
          x.uid > d.allocator.reservation ||
          x.ordinal !== x.uid ||
          x.epoch !== d.epoch ||
          !ownerAlive(x.owner) ||
          !["session", "content"].includes(x.domain) ||
          !["event", "animation", "simulation", "gate"].includes(x.kind)
        )
          fail("snapshot.timer", "Invalid timer");
        if (!trusted) {
          const binding = canonical({
            id: x.id,
            domain: x.domain,
            owner: x.owner,
            kind: x.kind,
            event: x.event,
            animationUid: x.animationUid,
            generation: x.generation,
          });
          if (reservationBindings.has(x.uid) && reservationBindings.get(x.uid) !== binding)
            fail("snapshot.identity", "Reservation UID binding changed");
          reservationBindings.set(x.uid, binding);
        }
        timers.add(x.uid);
        names.add(x.id);
        if (x.dueUs < (x.domain === "session" ? t : now)) fail("snapshot.timer", "Overdue timer");
        if (
          x.kind === "animation" &&
          c.animations[x.animationUid ?? ""]?.generation !== x.generation
        )
          fail("snapshot.timer", "Stale animation timer");
        if (x.kind === "event" && !known) {
          identifier(x.id);
          if (!x.event) fail("snapshot.event", "Missing event");
          exactKeys(x.event, ["type", "payload"]);
          record(x.event.payload);
          internalEvent(x.event.type);
          canonical(x.event.payload, 65536, trusted?.canonical);
          if (x.animationUid !== null || x.generation !== 0)
            fail("snapshot.timer", "Invalid ordinary timer token");
          const ed = def.events.find((e) => e.id === x.event?.type);
          if (
            !ed ||
            !x.event ||
            Object.keys(ed.fields).length !== Object.keys(x.event.payload).length
          )
            fail("snapshot.event", "Invalid timer event");
          for (const [k, v] of Object.entries(ed.fields))
            if (typeof x.event.payload[k] !== v) fail("snapshot.event", "Invalid timer payload");
        }
        trusted?.reservations.add(x);
      }
      for (const x of c.timers) {
        if (x.kind !== "event" && x.event !== null)
          fail("snapshot.timer", "Unexpected internal payload");
        if (x.kind !== "animation" && (x.animationUid !== null || x.generation !== 0))
          fail("snapshot.timer", "Unexpected animation token");
        if (x.kind === "animation") {
          const a = c.animations[x.animationUid ?? ""];
          if (
            !a ||
            x.domain !== "content" ||
            x.id !== `animation-${a.uid}` ||
            canonical(x.owner) !== canonical(a.owner)
          )
            fail("snapshot.timer", "Invalid completion binding");
        }
        if (
          x.kind === "gate" &&
          (x.id !== "gate" ||
            x.domain !== "session" ||
            x.owner.scope !== "State" ||
            !c.gate ||
            x.dueUs !== c.gate.dueT)
        )
          fail("snapshot.gate", "Invalid Gate reservation");
        if (
          x.kind === "simulation" &&
          (x.id !== "simulation" ||
            x.domain !== "content" ||
            x.owner.scope !== "Session" ||
            !def.simulation)
        )
          fail("snapshot.simulation", "Invalid simulation binding");
      }
      for (const a of Object.values(c.animations)) {
        const ad = index.animations.get(a.definitionId);
        if (!ad) fail("reference.animation", "Missing animation definition");
        const sampled = temporalAt(a.temporal, ad, now);
        const delay = animationDelay(sampled, ad);
        const atBoundary =
          !a.temporal.completed &&
          ad.count !== null &&
          ratCompare(sampled.life, [finiteSpan(ad.durationUs, ad.gapUs, ad.count), 1]) === 0;
        const expected = atBoundary ? 0 : delay;
        const reservations = c.timers.filter(
          (x) => x.kind === "animation" && x.animationUid === a.uid,
        );
        if (
          expected === null
            ? reservations.length !== 0
            : reservations.length !== 1 ||
              reservations[0]?.domain !== "content" ||
              reservations[0]?.dueUs !== add(now, expected)
        )
          fail("snapshot.completion", "Completion reservation differs from temporal state");
      }
      for (const a of Object.values(c.terminal))
        if (!a.temporal.completed) fail("snapshot.ledger", "Nonterminal ledger record");
      if (def.simulation) {
        const timers = c.timers.filter((x) => x.kind === "simulation");
        if (
          (live ? timers.length !== 1 : timers.length > 1) ||
          (timers.length === 1 &&
            (timers[0]?.domain !== "content" ||
              timers[0]?.dueUs !==
                add(
                  c.simulation.originC,
                  integer((c.simulation.tick + 1) * def.simulation.stepUs),
                )))
        )
          fail("snapshot.simulation", "Missing/invalid fixed-step reservation");
      } else if (c.timers.some((x) => x.kind === "simulation"))
        fail("snapshot.simulation", "Unexpected simulation timer");
      if (c.deferred !== null) {
        const e = c.deferred;
        exactKeys(e, ["type", "payload", "visitUid", "source"]);
        record(e.payload);
        record(e.source);
        if (!c.progressionHeld || e.visitUid !== c.visitUid)
          fail("snapshot.event", "Deferred event without this held visit");
        const kind = deferredEventClass(e.type);
        if (e.source.kind !== kind) fail("snapshot.event", "Deferred delivery source differs");
        canonical(e.payload, 65536, trusted?.canonical);
        const ed = def.events.find((x) => x.id === e.type);
        if (
          !ed ||
          Object.keys(ed.fields).length !== Object.keys(e.payload).length ||
          Object.entries(ed.fields).some(([k, v]) => typeof e.payload[k] !== v) ||
          !def.states
            .find((x) => x.id === c.stateId)
            ?.transitions.some((edge) => edge.event === e.type && edge.target !== undefined)
        )
          fail("snapshot.event", "Invalid deferred transition event");
        if (e.source.kind === "event") exactKeys(e.source, ["kind"]);
        else {
          const source = e.source;
          exactKeys(source, ["kind", "generation", "targetUid", "owner", "startOrdinal"]);
          exactKeys(source.owner, ["scope", "uid"]);
          const uid = e.payload.uid;
          const ad = index.animations.get(e.payload.definitionId as string);
          integer(source.generation, 1);
          integer(source.startOrdinal, 1);
          if (
            typeof uid !== "string" ||
            !/^a[1-9]\d*$/.test(uid) ||
            Number(uid.slice(1)) > d.allocator.animation ||
            !ad ||
            ad.count === null ||
            source.generation > d.allocator.generation ||
            source.startOrdinal > d.allocator.start ||
            source.targetUid !== d.allocator.usedIds[ad.targetId] ||
            source.owner.scope !== ad.scope ||
            (ad.scope === "State"
              ? source.owner.uid !== c.visitUid
              : ad.scope === "Object"
                ? source.owner.uid !== source.targetUid
                : source.owner.uid !== "session")
          )
            fail("snapshot.event", "Invalid delivered completion identity");
          const instance = c.animations[uid] ?? c.terminal[uid];
          if (
            instance &&
            (instance.definitionId !== ad.id ||
              instance.targetUid !== source.targetUid ||
              canonical(instance.owner) !== canonical(source.owner) ||
              instance.startOrdinal !== source.startOrdinal ||
              instance.generation < source.generation ||
              (instance.generation === source.generation && !instance.temporal.completed))
          )
            fail("snapshot.event", "Completion was not delivered by this run/binding");
          if (!trusted) {
            const binding = canonical({
              definitionId: ad.id,
              definitionHash: index.hashes.get(ad.id),
              targetId: ad.targetId,
              targetUid: source.targetUid,
              owner: source.owner,
              startOrdinal: source.startOrdinal,
              tracks: ad.tracks,
            });
            if (
              (bindings.has(uid) && bindings.get(uid) !== binding) ||
              (ordinals.has(source.startOrdinal) && ordinals.get(source.startOrdinal) !== uid) ||
              (generations.has(source.generation) && generations.get(source.generation) !== uid)
            )
              fail("snapshot.identity", "Deferred completion binding changed");
            bindings.set(uid, binding);
            ordinals.set(source.startOrdinal, uid);
            generations.set(source.generation, uid);
          }
        }
      }
      if (c.noteId !== null && !def.notes.some((x) => x.id === c.noteId))
        fail("reference.notes", "Unknown notes");
      if (c.gate !== null) {
        exactKeys(c.gate, ["events", "dueT"]);
        integer(c.gate.dueT);
        if (
          !Array.isArray(c.gate.events) ||
          c.gate.events.length > 100 ||
          new Set(c.gate.events).size !== c.gate.events.length ||
          c.timers.filter((x) => x.kind === "gate").length !== 1
        )
          fail("snapshot.gate", "Missing/duplicate Gate reservation");
        if (
          c.gate.events.some(
            (e) =>
              !def.events.some((x) => x.id === e) ||
              ["back", "pause-content", "resume-content", "emergency-stop"].includes(e),
          )
        )
          fail("snapshot.gate", "Invalid gated events");
        if (c.gate.dueT < t) fail("snapshot.gate", "Expired gate");
      }
      if (c.gate === null && c.timers.some((x) => x.kind === "gate"))
        fail("snapshot.gate", "Unexpected Gate reservation");
      integer(c.simulation.tick);
      integer(c.simulation.originC);
      if (!def.simulation && (c.simulation.tick !== 0 || c.simulation.originC !== 0))
        fail("snapshot.simulation", "Unexpected simulation state");
      if (
        def.simulation &&
        (c.simulation.originC > now ||
          BigInt(c.simulation.tick) * BigInt(def.simulation.stepUs) >
            BigInt(now - c.simulation.originC))
      )
        fail("snapshot.simulation", "Simulation tick in future");
      if (
        Object.keys(c.objects).length > def.budget.objects ||
        Object.keys(c.animations).length + Object.keys(c.terminal).length > def.budget.animations ||
        c.timers.length > def.budget.timers
      )
        fail("runtime.budget", "State resource budget exceeded");
      // External imports must satisfy the same resolved constraints as Runtime commits,
      // including valid offset/factor captures whose combined result may be invalid.
      if (!trusted && Object.keys(c.animations).length) {
        const instances = Object.fromEntries(
          Object.entries(c.animations).map(([uid, a]) => {
            const ad = index.animations.get(a.definitionId);
            if (!ad) fail("snapshot.animation", "Missing animation definition");
            return [uid, { ...a, temporal: temporalAt(a.temporal, ad, now) }];
          }),
        );
        resolveProperties(def, c.objects, instances);
      }
    };
    content(d.content, d.t, true);
    if (
      d.history.length > def.budget.history ||
      canonical(d.history, def.budget.historyBytes, trusted?.canonical).length >
        def.budget.historyBytes
    )
      fail("runtime.budget", "History budget exceeded");
    let previousSavedT = -1;
    for (const frame of d.history) {
      if (frame.savedT < previousSavedT) fail("snapshot.history", "History order invalid");
      previousSavedT = frame.savedT;
      if (trusted?.frames.has(frame)) continue;
      exactKeys(frame, ["savedT", "content"]);
      integer(frame.savedT);
      if (frame.savedT > d.t) fail("snapshot.history", "History in future");
      // Historical generations retain their original epoch. Validate against a bounded local view.
      const epochs = frame.content.timers.map((x) => x.epoch);
      const old = d.epoch;
      const clone = copy(frame.content);
      for (const t of clone.timers) t.epoch = old;
      if (epochs.some((e) => !Number.isSafeInteger(e) || e < 0 || e > old))
        fail("snapshot.epoch", "Invalid history epoch");
      content(clone, frame.savedT);
    }
  } catch (error) {
    if (error instanceof Error && "code" in error) throw error;
    fail("snapshot.shape", "Malformed snapshot");
  }
}
