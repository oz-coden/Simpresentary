import { frameAt, hash, visibleContent } from "@simpresentary/core";

// Include only drawable data. In particular, keep speaker notes and file metadata on the PC.
export function publicScene({ definition: d }) {
  const { scenes, layers } = visibleContent(d);
  const used = new Set(),
    styleIds = new Set();
  for (const { objects } of [...layers, ...scenes])
    for (const o of objects) {
      used.add(o.asset);
      used.add(o.fontId);
      styleIds.add(o.style);
    }
  const styles = d.styles.filter((s) => styleIds.has(s.id));
  for (const s of styles) used.add(s.fontId);
  const assets = d.assets
    .filter((a) => used.has(a.id))
    .map(({ id, mime, sha256, bytes, fontFamily }) => ({
      id,
      mime,
      sha256,
      bytes,
      ...(fontFamily ? { fontFamily } : {}),
    }));
  const definition = { viewport: d.viewport, assets, styles, layers, scenes };
  return { definition, identity: hash(definition) };
}
export function displayAt(project, state, delta) {
  const p = state.view;
  return frameAt(
    project.definition,
    p,
    p.elapsedUs + (state.running && !state.paused && !p.ended ? delta : 0),
  );
}
