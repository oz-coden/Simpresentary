import { createRuntime } from "../packages/core/dist/index.js";
import { compileProject } from "../packages/project/dist/index.js";
export const inc = (variable = "n", by = 1) => ({ op: "increment", variable, by });
export const event = (type) => ({ type, payload: {} });
export function document() {
  return {
    schemaVersion: 1,
    projectId: "test",
    entryStateId: "a",
    variables: [
      { id: "n", type: "number", initial: 0 },
      { id: "r", type: "number", initial: 0 },
    ],
    events: [
      "go",
      "tick",
      "one",
      "two",
      "bad",
      "start",
      "pause",
      "resume",
      "stop",
      "speed",
      "note",
    ].map((id) => ({ id, fields: {} })),
    objects: [{ id: "obj", kind: "shape", base: { x: 0, opacity: 1 } }],
    notes: [
      { id: "noteA", script: "first" },
      { id: "noteB", script: "second" },
    ],
    states: [
      { id: "a", notesRef: "noteA", transitions: [{ id: "ab", event: "next", target: "b" }] },
      { id: "b", notesRef: "noteB", transitions: [{ id: "ba", event: "next", target: "a" }] },
    ],
  };
}
export function setup(edit = () => {}, seed = 42) {
  const d = document();
  edit(d);
  const project = compileProject(d);
  return { project, runtime: createRuntime(project, { seed }), document: d };
}
export function send(r, type, timeUs = r.snapshot().state.t, payload = {}) {
  return r.dispatch({ type, payload, timeUs, rootSeq: r.snapshot().state.rootSeq + 1 });
}
export function animation(id = "loop", scope = "Session", overrides = {}) {
  return {
    id,
    targetId: "obj",
    durationUs: 1000,
    scope,
    tracks: [
      {
        property: "x",
        keys: [
          { offsetUs: 0, value: 0 },
          { offsetUs: 1000, value: 10 },
        ],
      },
    ],
    ...overrides,
  };
}
export const code = (name) => (error) => error?.code === name;
