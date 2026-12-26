import { frameAt, hash, publicDefinition, stepTiming } from "@simpresentary/core";

export function publicScene(project) {
  const definition = publicDefinition(project.definition);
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
