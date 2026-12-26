import { type Frame, multiply, scaling, viewportMatrix } from "@simpresentary/core";
import { damage, type Ink } from "./damage.js";
import { paintScene } from "./paint.js";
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
  render(canvas, frame, resources, options);
}

interface LastPaint {
  frame: Frame;
  options: DrawOptions;
  resources: PreparedResources;
  formulas: Map<string, HTMLImageElement>;
}

/** Keep one completed sample per surface. Input scene data must remain immutable. */
export function createFrameRenderer(canvas: HTMLCanvasElement) {
  const scratch = canvas.ownerDocument.createElement("canvas");
  let previous: LastPaint | undefined;
  const ink: Ink = new WeakMap();
  const reset = () => {
    previous = undefined;
  };
  canvas.addEventListener("contextrestored", reset);
  return {
    reset,
    draw(frame: Frame, resources: PreparedResources, options: DrawOptions) {
      const before = previous;
      reset();
      const result = render(canvas, frame, resources, options, before, scratch, ink);
      previous = {
        frame,
        resources,
        options: { ...options },
        formulas: new Map(resources.formulas),
      };
      return result;
    },
  };
}

function compatible(
  before: LastPaint,
  frame: Frame,
  resources: PreparedResources,
  options: DrawOptions,
) {
  const { frame: f, options: o, formulas } = before;
  if (
    f.width !== frame.width ||
    f.height !== frame.height ||
    f.background !== frame.background ||
    before.resources !== resources ||
    o.width !== options.width ||
    o.height !== options.height ||
    o.dpr !== options.dpr ||
    o.fit !== options.fit ||
    o.background !== options.background ||
    (options.background && !/^#[0-9a-f]{6}$/i.test(options.background)) ||
    resources.formulas.size !== formulas.size
  )
    return false;
  for (const [key, image] of formulas) if (resources.formulas.get(key) !== image) return false;
  return true;
}

function render(
  canvas: HTMLCanvasElement,
  frame: Frame,
  resources: PreparedResources,
  options: DrawOptions,
  before?: LastPaint,
  scratch?: HTMLCanvasElement,
  ink: Ink = new WeakMap(),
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
  if (canvas.width !== backingWidth || canvas.height !== backingHeight) before = undefined;
  if (canvas.width !== backingWidth) canvas.width = backingWidth;
  if (canvas.height !== backingHeight) canvas.height = backingHeight;
  canvas.style.width = `${options.width}px`;
  canvas.style.height = `${options.height}px`;
  const output = canvas.getContext("2d", { willReadFrequently: true });
  if (!output) throw Error("canvas.unavailable");
  const view = viewportMatrix(frame, options, options.fit ?? "fit"),
    backing = multiply(scaling(options.dpr), view.matrix);
  let region =
    before && compatible(before, frame, resources, options)
      ? damage(before.frame.nodes, frame.nodes, backing, backingWidth, backingHeight, ink)
      : undefined;
  if (region === null) return { mode: "skip", pixels: 0, nodes: 0 };
  // A clip through an antialiased path can change its coverage. Rasterize
  // intersecting shapes at original coordinates, then copy only dirty pixels.
  // Bound the extra surface and release it after resizing.
  if (
    scratch &&
    (scratch.width !== backingWidth || scratch.height !== backingHeight) &&
    scratch.width
  ) {
    scratch.width = 0;
  }
  let ctx = output;
  if (region && scratch && backingWidth * backingHeight <= 10_000_000) {
    if (scratch.width !== backingWidth) scratch.width = backingWidth;
    if (scratch.height !== backingHeight) scratch.height = backingHeight;
    ctx = scratch.getContext("2d", { willReadFrequently: true }) ?? output;
  }
  if (ctx === output) region = undefined;
  const nodes = paintScene(ctx, frame, resources, backing, options.background, region, ink);
  if (region && scratch) {
    const { x, y, w, h } = region;
    output.save();
    output.resetTransform();
    output.globalAlpha = 1;
    output.globalCompositeOperation = "source-over";
    output.drawImage(scratch, x, y, w, h, x, y, w, h);
    output.restore();
  }
  return {
    mode: region ? "partial" : "full",
    pixels: region ? region.w * region.h : backingWidth * backingHeight,
    nodes,
  };
}
