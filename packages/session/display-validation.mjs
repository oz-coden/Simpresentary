import { hash, sequence } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import { bool, shape, uint } from "./fields.mjs";
import { publicScene } from "./projection.mjs";
import { maxExtrapolationUs } from "./protocol.mjs";

export function registerScene(scene) {
  const assets = scene.assets.map((a) => ({ ...a, path: `assets/${a.sha256}.bin` }));
  const project = compileProject({ ...scene, projectId: "screen", assets });
  return publicScene(project).identity === hash(scene);
}
export function validCursor(p, d) {
  return (
    shape(p, { scene: uint, step: uint, elapsedUs: uint, ended: bool }) &&
    p.scene < d.scenes.length &&
    p.step <= d.scenes[p.scene].steps.length &&
    p.elapsedUs <= Number.MAX_SAFE_INTEGER - maxExtrapolationUs &&
    (!p.ended || sequence(d.scenes).move(p, "next") === null)
  );
}
