import { frameAt, hash, stepTiming, visibleContent } from "@simpresentary/core";

function withoutFont({ fontId, ...rest }) {
  return rest;
}

// Include only drawable data. In particular, keep speaker notes and file metadata on the PC.
export function publicScene({ definition: d }) {
  const { scenes, layers } = visibleContent(d);
  const used = new Set(),
    styleIds = new Set(),
    inheritedFonts = new Set();
  for (const part of [...layers, ...scenes]) {
    part.objects = part.objects.map((o) => {
      if (o.asset) used.add(o.asset);
      if (o.style) styleIds.add(o.style);
      if (o.kind !== "text") return o.fontId ? withoutFont(o) : o;
      if (o.fontId) used.add(o.fontId);
      else if (o.style) inheritedFonts.add(o.style);
      return o;
    });
  }
  // A style can supply color to a shape or to text with its own font.
  const styles = d.styles
    .filter((s) => styleIds.has(s.id))
    .map((s) => {
      if (!s.fontId) return s;
      if (!inheritedFonts.has(s.id)) return withoutFont(s);
      used.add(s.fontId);
      return s;
    });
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
// The presentation clock can keep advancing after the slide has settled.
export function displaySample(project, state, delta) {
  const p = state.view;
  const playing = state.running && !state.paused && !p.ended;
  const { end } = stepTiming(project.definition, p);
  const time = Math.min(end, p.elapsedUs + (playing ? delta : 0));
  return {
    time,
    moving: playing && time < end,
    frame: () => frameAt(project.definition, p, time),
  };
}
