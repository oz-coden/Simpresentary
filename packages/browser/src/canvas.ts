import { type Frame, multiply, scaling, viewportMatrix } from "@simpresentary/core";
import { layoutText } from "./markup.js";
import type { PreparedResources } from "./resources.js";
export interface DrawOptions {
  width: number;
  height: number;
  dpr: number;
  fit?: "fit" | "fill";
  background?: string;
}
export function backingSize({ width, height, dpr }: DrawOptions) {
  return { width: Math.round(width * dpr), height: Math.round(height * dpr) };
}
export function drawFrame(
  canvas: HTMLCanvasElement,
  frame: Frame,
  resources: PreparedResources,
  options: DrawOptions,
) {
  if (!resources.ready) throw Error("asset.not-ready");
  const { width: backingWidth, height: backingHeight } = backingSize(options);
  if (
    [options.width, options.height, options.dpr].some((x) => !Number.isFinite(x) || x <= 0) ||
    options.width > 16384 ||
    options.height > 16384 ||
    options.dpr > 8 ||
    backingWidth < 1 ||
    backingHeight < 1 ||
    backingWidth * backingHeight > 64000000 ||
    !["fit", "fill"].includes(options.fit ?? "fit")
  )
    throw Error("viewport.budget");
  if (canvas.width !== backingWidth) canvas.width = backingWidth;
  if (canvas.height !== backingHeight) canvas.height = backingHeight;
  canvas.style.width = `${options.width}px`;
  canvas.style.height = `${options.height}px`;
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
    backing = multiply(scaling(options.dpr), view.matrix);
  ctx.save();
  try {
    ctx.setTransform(...backing);
    ctx.beginPath();
    ctx.rect(0, 0, frame.width, frame.height);
    ctx.clip();
    ctx.fillStyle = frame.background;
    ctx.fillRect(0, 0, frame.width, frame.height);
    for (const { object: o, paint: p, screen, opacity } of frame.nodes) {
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
        layoutText(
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
}
