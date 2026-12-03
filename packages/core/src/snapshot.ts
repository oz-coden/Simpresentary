import { animationDelay, temporalAt, validateRate, validScope } from "./animation.js";
import type { CompiledProject, Content, RuntimeState } from "./model.js";
import { PROPERTY_TYPES, validateProperty } from "./model.js";
import {
  add,
  canonical,
  copy,
  fail,
  hash,
  identifier,
  integer,
  ratCompare,
  rational,
} from "./value.js";
export function logicalHash(state: RuntimeState): string {
  const s = copy(state);
  s.commitSeq = 0;
  return hash(s);
}
function exactKeys(value: object, keys: string[]): void {
  if (Object.keys(value).sort().join(",") !== keys.sort().join(","))
    fail("snapshot.shape", "Unexpected snapshot fields");
}
/** Defensive snapshot validation is independent of its integrity digest. */
export function validateState(project: CompiledProject, d: RuntimeState): void {
  try {
    canonical(d);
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
    const allocated = new Set<string>();
    for (const [id, uid] of Object.entries(d.allocator.usedIds)) {
      identifier(id);
      if (
        !def.objects.some((o) => o.id === id) ||
        !/^o[1-9]\d*$/.test(uid) ||
        Number(uid.slice(1)) > d.allocator.object ||
        allocated.has(uid)
      )
        fail("snapshot.allocator", "Invalid allocated ID");
      allocated.add(uid);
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
            ? Object.values(c.objects).some((x) => x.uid === o.uid)
            : o.uid === "session");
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
        const definition = def.objects.find((x) => x.id === id);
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
          ]);
          exactKeys(a.owner, ["scope", "uid"]);
          const ad = def.animations.find((x) => x.id === a.definitionId);
          if (
            !ad ||
            a.definitionHash !== hash(ad) ||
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
          integer(a.startOrdinal, 1);
          integer(a.generation, 1);
          if (a.startOrdinal > d.allocator.start || a.generation > d.allocator.generation)
            fail("snapshot.counter", "Animation counter invalid");
          if (canonical(a.tracks) !== canonical(ad.tracks))
            fail("snapshot.tracks", "Captured tracks differ from explicit Phase 1 keys");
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
          const end = ad.count === null ? null : ad.count * (ad.durationUs + ad.gapUs) - ad.gapUs;
          if (
            (end !== null && ratCompare(s.life, [end, 1]) > 0) ||
            (s.completed && (end === null || ratCompare(s.life, [end, 1]) !== 0))
          )
            fail("snapshot.temporal", "Invalid lifespan");
        }
      const timers = new Set<number>(),
        names = new Set<string>();
      for (const x of c.timers) {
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
        integer(x.uid, 1);
        integer(x.ordinal, 1);
        integer(x.dueUs);
        integer(x.generation);
        integer(x.epoch);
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
        timers.add(x.uid);
        names.add(x.id);
        if (x.dueUs < (x.domain === "session" ? t : now)) fail("snapshot.timer", "Overdue timer");
        if (
          x.kind === "animation" &&
          c.animations[x.animationUid ?? ""]?.generation !== x.generation
        )
          fail("snapshot.timer", "Stale animation timer");
        if (x.kind === "event") {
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
      }
      if (live) {
        for (const a of Object.values(c.animations)) {
          const ad = def.animations.find((x) => x.id === a.definitionId);
          if (!ad) fail("reference.animation", "Missing animation definition");
          const delay = animationDelay(temporalAt(a.temporal, ad, now), ad);
          const reservations = c.timers.filter(
            (x) => x.kind === "animation" && x.animationUid === a.uid,
          );
          if (
            delay === null
              ? reservations.length !== 0
              : reservations.length !== 1 ||
                reservations[0]?.domain !== "content" ||
                reservations[0]?.dueUs !== add(now, delay)
          )
            fail("snapshot.completion", "Completion reservation differs from temporal state");
        }
        for (const a of Object.values(c.terminal))
          if (!a.temporal.completed) fail("snapshot.ledger", "Nonterminal ledger record");
        if (def.simulation) {
          const timers = c.timers.filter((x) => x.kind === "simulation");
          if (
            timers.length !== 1 ||
            timers[0]?.domain !== "content" ||
            timers[0]?.dueUs !==
              add(c.simulation.originC, integer((c.simulation.tick + 1) * def.simulation.stepUs))
          )
            fail("snapshot.simulation", "Missing/invalid fixed-step reservation");
        } else if (c.timers.some((x) => x.kind === "simulation"))
          fail("snapshot.simulation", "Unexpected simulation timer");
      }
      if (c.deferred) {
        const ed = def.events.find((x) => x.id === c.deferred?.type);
        if (
          !ed ||
          Object.keys(ed.fields).length !== Object.keys(c.deferred.payload).length ||
          Object.entries(ed.fields).some(([k, v]) => typeof c.deferred?.payload[k] !== v)
        )
          fail("snapshot.event", "Invalid deferred event");
      }
      if (c.noteId !== null && !def.notes.some((x) => x.id === c.noteId))
        fail("reference.notes", "Unknown notes");
      if (c.gate) {
        exactKeys(c.gate, ["events", "dueT"]);
        integer(c.gate.dueT);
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
      integer(c.simulation.tick);
      integer(c.simulation.originC);
      if (
        Object.keys(c.objects).length > def.budget.objects ||
        Object.keys(c.animations).length + Object.keys(c.terminal).length > def.budget.animations ||
        c.timers.length > def.budget.timers
      )
        fail("runtime.budget", "State resource budget exceeded");
    };
    content(d.content, d.t, true);
    if (
      d.history.length > def.budget.history ||
      canonical(d.history, def.budget.historyBytes).length > def.budget.historyBytes
    )
      fail("runtime.budget", "History budget exceeded");
    for (const frame of d.history) {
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
