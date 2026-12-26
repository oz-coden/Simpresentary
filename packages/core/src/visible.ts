import type { Element, Project, Scene } from "./model.js";

function drawable(objects: Element[], steps: Scene["steps"]) {
  const targets = new Set<string>();
  const animated = new Set<string>(),
    cloned = new Set<string>();
  for (const step of steps)
    for (const a of step.animations) {
      targets.add(a.target);
      if (a.cloneEveryMs) cloned.add(a.target);
      if (a.to?.opacity || a.keyframes?.some((k) => k.to.opacity)) animated.add(a.target);
    }
  const hidden = new Set(
    objects
      .filter((o) => (o.opacity === 0 && !animated.has(o.id)) || (o.template && !cloned.has(o.id)))
      .map((o) => o.id),
  );
  for (let i = 0; i <= 32; i++) {
    const before = hidden.size;
    for (const o of objects) if (o.parent && hidden.has(o.parent)) hidden.add(o.id);
    if (before === hidden.size) break;
  }
  for (const o of objects)
    if (o.connection && (hidden.has(o.connection.from) || hidden.has(o.connection.to)))
      hidden.add(o.id);
  const visible = objects.filter((o) => !hidden.has(o.id));

  // An invisible animation may still set the start time of a later track.
  for (const id of hidden)
    if (targets.has(id))
      visible.push({ id, kind: "group", ...(cloned.has(id) ? { template: true } : {}) });
  return visible;
}
export function visibleContent(d: Project) {
  const layers = d.layers
    .filter((l) =>
      d.scenes.some((s) => s.layers?.find((v) => v.id === l.id)?.visible ?? l.visible ?? true),
    )
    .map((l) => ({ ...l, objects: drawable(l.objects, []) }));
  const ids = new Set(layers.map((l) => l.id));
  const scenes = d.scenes.map((s) => ({
    id: s.id,
    objects: drawable(s.objects, s.steps),
    steps: s.steps.map(({ animations }) => ({ animations })),
    ...(s.camera ? { camera: s.camera } : {}),
    ...(s.background ? { background: s.background } : {}),
    ...(s.layers ? { layers: s.layers.filter((l) => ids.has(l.id)) } : {}),
  }));
  return { layers, scenes };
}

// Strip authoring metadata and collect the media needed by visible content.
// Audience and Handout use this same allowlist before formatting their output.
export function publicDefinition(d: Project) {
  const { scenes, layers } = visibleContent(d);
  const used = new Set<string>(),
    styleIds = new Set<string>(),
    inherited = new Set<string>();
  for (const part of [...layers, ...scenes]) {
    part.objects = part.objects.map((o) => {
      if (o.asset) used.add(o.asset);
      if (o.style) styleIds.add(o.style);
      if (o.kind === "text") {
        if (o.fontId) used.add(o.fontId);
        else if (o.style) inherited.add(o.style);
      } else if (o.fontId) {
        const { fontId, ...shape } = o;
        return shape;
      }
      return o;
    });
  }
  const styles = d.styles
    .filter((s) => styleIds.has(s.id))
    .map((s) => {
      if (!s.fontId) return s;
      if (inherited.has(s.id)) {
        used.add(s.fontId);
        return s;
      }
      const { fontId, ...paint } = s;
      return paint;
    });
  const assets = d.assets
    .filter((asset) => used.has(asset.id))
    .map(({ id, mime, sha256, bytes, fontFamily }) => ({
      id,
      mime,
      sha256,
      bytes,
      ...(fontFamily ? { fontFamily } : {}),
    }));
  return { viewport: d.viewport, assets, styles, layers, scenes };
}
