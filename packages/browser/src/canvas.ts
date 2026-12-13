import {
  multiply,
  point,
  type RenderDiagnostic,
  type ResolvedFrame,
  type ResolvedNode,
  scaling,
  viewportMatrix,
} from "@simpresentary/core";
import type { PreparedResources } from "./resources.js";
import { drawText } from "./text.js";
export interface DrawOptions {
  width: number;
  height: number;
  dpr: number;
  fit?: "fit" | "fill";
  background?: string;
}
/** Both public view validation and drawing use the composed value first. */
export function effectiveImageId(n: ResolvedNode): string {
  return String(n.properties.assetId || n.definition.assetId || "");
}
const pathCache = new Map<string, Path2D>();
export function drawFrame(
  canvas: HTMLCanvasElement,
  frame: ResolvedFrame,
  resources: PreparedResources,
  options: DrawOptions,
): RenderDiagnostic[] {
  if (!resources.ready) throw Error("asset.not-ready");
  if (
    [options.width, options.height, options.dpr].some((x) => !Number.isFinite(x) || x <= 0) ||
    options.width > 16384 ||
    options.height > 16384 ||
    options.dpr > 8 ||
    options.width * options.height * options.dpr ** 2 > 64000000 ||
    !["fit", "fill"].includes(options.fit ?? "fit")
  )
    throw Error("viewport.budget");
  const backingWidth = Math.round(options.width * options.dpr),
    backingHeight = Math.round(options.height * options.dpr);
  if (backingWidth < 1 || backingHeight < 1) throw Error("viewport.budget");
  if (canvas.width !== backingWidth) canvas.width = backingWidth;
  if (canvas.height !== backingHeight) canvas.height = backingHeight;
  canvas.style.width = options.width + "px";
  canvas.style.height = options.height + "px";
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw Error("canvas.unavailable");
  ctx.resetTransform();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.setLineDash([]);
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  ctx.miterLimit = 10;
  ctx.fillStyle = options.background ?? "#f4f3ef";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const view = viewportMatrix(frame, options, options.fit ?? "fit"),
    backing = multiply(scaling(options.dpr), view.matrix),
    diagnostics = [...frame.diagnostics],
    byId = new Map(frame.nodes.map((n) => [n.id, n]));
  ctx.save();
  ctx.setTransform(...backing);
  ctx.beginPath();
  ctx.rect(0, 0, frame.width, frame.height);
  ctx.clip();
  for (const n of frame.nodes) {
    if (!n.visible || n.opacity === 0 || n.kind === "group") continue;
    ctx.save();
    try {
      for (const id of n.clipAncestors) {
        const a = byId.get(id);
        if (a) {
          ctx.setTransform(...multiply(backing, a.screen));
          ctx.beginPath();
          ctx.rect(0, 0, a.properties.width as number, a.properties.height as number);
          ctx.clip();
        }
      }
      ctx.setTransform(...multiply(backing, n.screen));
      ctx.globalAlpha = n.opacity;
      const p = n.properties,
        w = p.width as number,
        h = p.height as number,
        paint = n.definition.paint;
      ctx.fillStyle = paint?.fill ?? String(p.color);
      ctx.strokeStyle = paint?.stroke ?? String(p.color);
      const strokeWidth = p.strokeWidth as number;
      ctx.lineWidth = strokeWidth > 0 ? strokeWidth : 1;
      if (n.kind === "text") diagnostics.push(...drawText(ctx, n, resources));
      else if (n.kind === "image" || n.kind === "svg") {
        const id = effectiveImageId(n),
          image = resources.images.get(id);
        if (!image) throw Error("asset.not-ready:" + id);
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();
        const fit = paint?.fit ?? "contain",
          s =
            fit === "cover"
              ? Math.max(w / image.naturalWidth, h / image.naturalHeight)
              : Math.min(w / image.naturalWidth, h / image.naturalHeight),
          dw = fit === "stretch" ? w : image.naturalWidth * s,
          dh = fit === "stretch" ? h : image.naturalHeight * s;
        ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
      } else {
        ctx.beginPath();
        if (n.kind === "path" && paint?.path) {
          let path = pathCache.get(paint.path);
          if (!path) {
            if (pathCache.size > 512) pathCache.clear();
            path = new Path2D(paint.path);
            pathCache.set(paint.path, path);
          }
          if (paint.fill) ctx.fill(path);
          if (strokeWidth > 0) ctx.stroke(path);
        } else {
          if (paint?.points) {
            paint.points.forEach((p, i) => {
              if (i) ctx.lineTo(p.x, p.y);
              else ctx.moveTo(p.x, p.y);
            });
          } else if (paint?.shape === "ellipse")
            ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
          else if (paint?.shape === "line" || paint?.shape === "arrow") {
            ctx.moveTo(0, h / 2);
            ctx.lineTo(w, h / 2);
          } else ctx.roundRect(0, 0, w, h, Math.min(p.radius as number, w / 2, h / 2));
          if (paint?.shape !== "line" && paint?.shape !== "arrow" && !paint?.points) ctx.fill();
          if (strokeWidth > 0) ctx.stroke();
          if (paint?.shape === "arrow") {
            ctx.beginPath();
            ctx.moveTo(w, h / 2);
            ctx.lineTo(w - 12, h / 2 - 8);
            ctx.lineTo(w - 12, h / 2 + 8);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
      const corners = [
        point(n.screen, { x: 0, y: 0 }),
        point(n.screen, { x: w, y: 0 }),
        point(n.screen, { x: w, y: h }),
        point(n.screen, { x: 0, y: h }),
      ];
      if (
        corners.every((p) => p.x < 0) ||
        corners.every((p) => p.x > frame.width) ||
        corners.every((p) => p.y < 0) ||
        corners.every((p) => p.y > frame.height)
      )
        diagnostics.push({
          code: "render.offscreen",
          objectId: n.id,
          severity: "warning",
          message: "Outside the camera at this capture; cropping may be intentional",
        });
    } catch (error) {
      diagnostics.push({
        code:
          error && typeof error === "object" && "code" in error
            ? String(error.code)
            : "render.failed",
        objectId: n.id,
        severity: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      ctx.restore();
    }
  }
  ctx.restore();
  return diagnostics;
}
export function releaseDrawingCache(): void {
  pathCache.clear();
}
export function cacheCounts() {
  return { paths: pathCache.size };
}
export type Drawable = ResolvedNode;
