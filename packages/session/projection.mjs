import { resolveDisplay } from "@simpresentary/browser";
import {
  hash,
  initialTemporal,
  resolveFrame,
  samplePosition,
  temporalAt,
} from "@simpresentary/core";

const pick = (source, keys) =>
  Object.fromEntries(
    keys
      .split(" ")
      .filter((k) => Object.hasOwn(source, k))
      .map((k) => [k, source[k]]),
  );
const select = (records, allowed, keys) =>
  Object.fromEntries(
    Object.entries(records)
      .filter(([, v]) => allowed(v))
      .map(([id, v]) => [id, pick(v, keys)]),
  );

// Retarget may replace or insert a single key at the initial sample position.
// Bind all other keys without distributing inactive text or key values.
export const fixedKeys = (tracks, offset) =>
  hash(tracks.map((t) => t.keys.filter((k) => k.offsetUs !== offset)));

// Share rendering data, never the compiled state machine, guard results or asset paths.
export function publicScene({ definition: d }) {
  const objects = d.objects
    .filter((o) => o.access !== "presenter")
    .map((o) =>
      pick(
        o,
        "id kind parentId order space anchor referenceSize semantic paint pathBinding assetId",
      ),
    );
  const ids = new Set(objects.map((o) => o.id));
  const animations = d.animations
    .filter((a) => ids.has(a.targetId))
    .map((a) => {
      const captureUs = samplePosition(a, initialTemporal(a, 0));
      return {
        ...pick(a, "id targetId durationUs gapUs count alternate fill phaseUs direction rate"),
        stateScope: a.scope === "State",
        captureUs,
        slots: a.tracks.map((t) => {
          const key = t.keys.find((k) => k.offsetUs === captureUs);
          return {
            ...pick(t, "property priority composition"),
            captureEasing: key?.easing ?? null,
            initialHash: key ? hash(key.value) : null,
          };
        }),
        fixedKeys: fixedKeys(a.tracks, captureUs),
      };
    });
  const resources = new Set(objects.flatMap((o) => [o.assetId, o.paint?.fontId]));
  for (const o of d.objects) if (ids.has(o.id)) resources.add(o.base.assetId);
  for (const a of d.animations)
    if (ids.has(a.targetId))
      for (const t of a.tracks)
        if (t.property === "assetId") for (const k of t.keys) resources.add(k.value);
  for (const s of [
    ...d.states,
    { entry: d.simulation?.actions ?? [], exit: [], on: [], transitions: [] },
  ]) {
    for (const a of [
      ...s.entry,
      ...s.exit,
      ...s.on.flatMap((x) => x.actions),
      ...s.transitions.flatMap((x) => x.actions),
    ]) {
      if (a.op === "set-object" && a.property === "assetId" && ids.has(a.id)) {
        if (!("literal" in a.value)) throw Error("session.dynamic-asset");
        resources.add(a.value.literal);
      }
      if (a.op === "create" && ids.has(a.id))
        resources.add(d.objects.find((o) => o.id === a.templateId)?.base.assetId);
    }
  }
  const text = objects.some((o) => o.kind === "text");
  const assets = d.assets
    .filter(
      (a) =>
        a.access !== "presenter" && (resources.has(a.id) || (text && a.mime.startsWith("font/"))),
    )
    .map((a) => pick(a, "id sha256 bytes mime fontFamily"));
  const definition = { objects, animations, assets, logicalViewport: d.logicalViewport };
  const view = (v) => {
    const animations = select(
      v.animations,
      (a) => ids.has(a.targetId),
      "uid targetId definitionId startOrdinal temporal tracks released",
    );
    for (const [uid, a] of Object.entries(animations)) {
      const captures = v.animations[uid].captures;
      if (captures?.length) a.captureSlots = captures.map((c) => c.trackIndex);
    }
    return {
      ...pick(v, "sessionUs contentUs visitUid"),
      objects: select(v.objects, (o) => ids.has(o.id), "id uid kind parentId base"),
      animations,
    };
  };
  return {
    definition,
    identity: hash(definition),
    view,
    effect(e, v) {
      if (!e) return null;
      if (e.trace) {
        e.trace.view = view(e.trace.view);
        e.source.forward = e.source.forward.filter((a) =>
          Object.hasOwn(e.trace.view.animations, a.uid),
        );
      }
      e.targets = e.targets.filter((id) => ids.has(id));
      const uids = new Set(Object.values(v.objects).map((o) => o.uid));
      e.source.nodes = e.source.nodes.filter((n) => uids.has(n.uid));
      return e;
    },
  };
}

// Prediction is purely visual, sampled from the last selected anchors. Never replay events here.
export function displayAt(project, state, elapsed) {
  const { view, effect } = state;
  const t = state.t + elapsed,
    c = state.c + (state.paused ? 0 : elapsed);
  const animations = {};
  for (const [id, a] of Object.entries(view.animations)) {
    const def = project.definition.animations.find((x) => x.id === a.definitionId);
    animations[id] = { ...a, temporal: temporalAt(a.temporal, def, c) };
  }
  const sample = { ...view, sessionUs: t, contentUs: c, animations };
  const logical = resolveFrame(project, sample);
  return effect
    ? resolveDisplay(
        project,
        logical,
        effect,
        t,
        () => structuredClone(sample),
        () => {},
      )
    : logical;
}
