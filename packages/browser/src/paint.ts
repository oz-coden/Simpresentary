import { type Frame, type Matrix, multiply } from "@simpresentary/core";
import { type Ink, intersects, type Region } from "./damage.js";
import type { PreparedResources } from "./resources.js";
import { layoutText } from "./text-layout.js";

export function paintScene(
  ctx: CanvasRenderingContext2D,
  frame: Frame,
  resources: PreparedResources,
  backing: Matrix,
  background: string | undefined,
  region: Region | undefined,
  ink: Ink,
) {
  let nodes = 0;
  ctx.save();
  try {
    ctx.resetTransform();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.setLineDash([]);
    ctx.fillStyle = background ?? "#f4f3ef";
    if (region) ctx.fillRect(region.x, region.y, region.w, region.h);
    else ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(...backing);
    ctx.beginPath();
    ctx.rect(0, 0, frame.width, frame.height);
    ctx.clip();
    ctx.fillStyle = frame.background;
    if (region) {
      // Preserve fractional viewport edges when the damage crosses a letterbox.
      ctx.save();
      ctx.resetTransform();
      ctx.beginPath();
      ctx.rect(region.x, region.y, region.w, region.h);
      ctx.clip();
      ctx.setTransform(...backing);
      ctx.fillRect(0, 0, frame.width, frame.height);
      ctx.restore();
    } else ctx.fillRect(0, 0, frame.width, frame.height);
    for (const node of frame.nodes) {
      if (region && !intersects(region, node, backing, ink)) continue;
      nodes++;
      const { object: o, paint: p, screen, opacity } = node;
      ctx.setTransform(...multiply(backing, screen));
      ctx.globalAlpha = opacity;
      ctx.fillStyle = p.fill ?? "#162944";
      ctx.strokeStyle = p.stroke ?? "#162944";
      ctx.lineWidth = p.strokeWidth ?? 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      const w = o.width ?? 0,
        h = o.height ?? 0;
      if (o.kind === "text") {
        const size = p.fontSize ?? 40;
        const family = p.fontId ? resources.fonts.get(p.fontId)?.family : "system-ui, sans-serif";
        if (!family) throw Error("font.not-ready");
        const box = layoutText(
          ctx,
          o.text ?? "",
          size,
          family,
          p.weight ?? 400,
          p.align ?? "left",
          p.fill ?? "#162944",
          resources.formulas,
          true,
        );
        ink.set(node, box.ink);
      } else if (o.kind === "image") {
        const image = resources.images.get(o.asset ?? "");
        if (!image) throw Error("asset.not-ready");
        const scale = Math.min(w / image.naturalWidth, h / image.naturalHeight);
        const dw = image.naturalWidth * scale,
          dh = image.naturalHeight * scale;
        ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
      } else {
        ctx.beginPath();
        if (o.kind === "line")
          o.points?.forEach(({ x, y }, i) => {
            if (i) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
          });
        else if (o.kind === "ellipse") ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        else ctx.roundRect(0, 0, w, h, Math.min(o.radius ?? 0, w / 2, h / 2));
        if (o.kind !== "line") ctx.fill();
        if (o.kind === "line" || p.stroke) ctx.stroke();
      }
    }
  } finally {
    ctx.restore();
  }
  return nodes;
}
