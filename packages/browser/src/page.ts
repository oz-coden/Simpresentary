import {
  type CompiledProject,
  type Cursor,
  frameAt,
  hasMotion,
  initial,
  move,
} from "@simpresentary/core";
import { type DrawOptions, drawFrame } from "./canvas.js";
import { type AssetPacket, type PreparedResources, prepareResources } from "./resources.js";
export interface CaptureInput {
  scene: number;
  step: number;
  elapsedUs: number;
  options: DrawOptions;
}
let project: CompiledProject, media: PreparedResources;
const canvas = document.querySelector("canvas") as HTMLCanvasElement;
const api = {
  async prepare(p: CompiledProject, packets: AssetPacket[]) {
    media = await prepareResources(p, packets);
    project = p;
  },
  capture({ scene, step, elapsedUs, options }: CaptureInput) {
    drawFrame(canvas, frameAt(project.definition, { scene, step }, elapsedUs), media, options);
    return {
      png: canvas.toDataURL().split(",")[1],
      metadata: { scene, step, elapsedUs, options, projectHash: project.hash },
    };
  },
};
declare global {
  interface Window {
    simpresentary: typeof api;
  }
}
window.simpresentary = api;
async function preview() {
  const data = await (await fetch("/project")).json();
  await api.prepare(data.project, data.packets);
  const d = project.definition;
  let raf = 0;
  let pos: Cursor = initial(),
    start = performance.now();
  function current() {
    return {
      ...pos,
      elapsedUs: pos.elapsedUs + (pos.ended ? 0 : Math.floor((performance.now() - start) * 1000)),
    };
  }
  for (const action of ["back", "next"] as const) {
    document.getElementById(action)?.addEventListener("click", () => {
      pos = move(d, current(), action);
      start = performance.now();
      cancelAnimationFrame(raf);
      draw();
    });
  }
  function draw() {
    const p = current();
    drawFrame(canvas, frameAt(d, p, p.elapsedUs), media, { ...d.viewport, dpr: 1 });
    const label = document.querySelector("output");
    if (label) label.textContent = p.ended ? "終了" : `${d.scenes[p.scene]?.id} / Step ${p.step}`;
    if (!p.ended && hasMotion(d, p, p.elapsedUs)) raf = requestAnimationFrame(draw);
  }
  draw();
}
if (!location.search)
  preview().catch((e) => {
    document.body.textContent = String(e);
  });
