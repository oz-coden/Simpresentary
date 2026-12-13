import {
  geometryBounds,
  type Matrix,
  multiply,
  point,
  type RenderDiagnostic,
  type ResolvedFrame,
  type ResolvedNode,
  viewportMatrix,
} from "@simpresentary/core";
import type { DrawOptions } from "./canvas.js";

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
function projectBox(
  matrix: Matrix,
  { x, y, width, height }: { x: number; y: number; width: number; height: number },
): Box {
  const ps = [
    point(matrix, { x, y }),
    point(matrix, { x: x + width, y }),
    point(matrix, { x, y: y + height }),
    point(matrix, { x: x + width, y: y + height }),
  ];
  const xs = ps.map((p) => p.x),
    ys = ps.map((p) => p.y);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}
const intersect = (a: Box, b: Box) => ({
  left: Math.max(a.left, b.left),
  right: Math.min(a.right, b.right),
  top: Math.max(a.top, b.top),
  bottom: Math.min(a.bottom, b.bottom),
});
const outside = (a: Box) => a.right < a.left || a.bottom < a.top;
const inside = (a: Box, b: Box) =>
  a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
/** Conservative transformed boxes. Intersection cannot prove that any pixel is painted. */
export function observation(
  frame: ResolvedFrame,
  options: DrawOptions,
  byId: Map<string, ResolvedNode>,
) {
  const view = viewportMatrix(frame, options, options.fit ?? "fit");
  const field = intersect(
    projectBox(view.matrix, { x: 0, y: 0, width: frame.width, height: frame.height }),
    {
      left: 0,
      top: 0,
      right: Math.round(options.width * options.dpr) / options.dpr,
      bottom: Math.round(options.height * options.dpr) / options.dpr,
    },
  );
  const margin = Math.min(field.right - field.left, field.bottom - field.top) * 0.04;
  const safe = {
    left: field.left + margin,
    top: field.top + margin,
    right: field.right - margin,
    bottom: field.bottom - margin,
  };
  const labels: { id: string; box: Box }[] = [];
  let count = 0;
  return {
    measure(n: ResolvedNode, out: RenderDiagnostic[], review: boolean) {
      const warn = (code: string, message: string) =>
        out.push({ code, message, severity: "warning", objectId: n.id });
      const geometry = geometryBounds(n);
      if (geometry.empty) return;
      const matrix = multiply(view.matrix, n.screen),
        box = projectBox(matrix, geometry);
      if (outside(intersect(field, box))) {
        warn("render.offscreen", "Outside the visible camera or viewport at this sample");
        return;
      }
      let clip = field;
      for (const id of n.clipAncestors) {
        const a = byId.get(id);
        if (a)
          clip = intersect(
            clip,
            projectBox(multiply(view.matrix, a.screen), {
              x: 0,
              y: 0,
              width: Number(a.properties.width),
              height: Number(a.properties.height),
            }),
          );
      }
      const visible = intersect(box, clip);
      if (outside(visible)) {
        warn("render.clipped", "Outside ancestor clip at this sample");
        return;
      }
      count++;
      if (!review) return;
      if (n.opacity > 0.01 && n.opacity < 0.15)
        warn("review.faint", "Effective opacity below 0.15");
      if (n.kind !== "text") return;
      if (!inside(box, clip)) warn("review.crop", "Text box crosses the visible clip");
      else if (!inside(box, safe)) warn("review.margin", "Text box enters the outer 4% margin");
      if (Number(n.properties.fontSize) * Math.hypot(matrix[2], matrix[3]) < 14)
        warn("review.small", "Effective type below 14 CSS pixels");
      for (const label of labels) {
        const overlap = intersect(visible, label.box);
        if (overlap.right - overlap.left > 2 && overlap.bottom - overlap.top > 2) {
          warn("review.overlap", "Text boxes may overlap: " + label.id);
          break;
        }
      }
      if (labels.length < 256) labels.push({ id: n.id, box: visible });
    },
    finish(out: RenderDiagnostic[]) {
      if (!count)
        out.push({
          code: "review.empty",
          severity: "warning",
          message: "No intersecting drawable bounds",
        });
    },
  };
}
