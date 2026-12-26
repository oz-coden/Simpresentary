import { type Matrix, multiply, type NodeSample } from "@simpresentary/core";

export type Ink = WeakMap<NodeSample, Region>;
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Compare the values consumed by the painter. Connector points, style
// inheritance and the order of clones can change without changing an ID.
function sameContent(a: NodeSample, b: NodeSample) {
  const x = a.object,
    y = b.object,
    p = a.paint,
    q = b.paint;
  const points = x.points,
    other = y.points;
  return (
    p.fill === q.fill &&
    p.stroke === q.stroke &&
    p.strokeWidth === q.strokeWidth &&
    p.fontId === q.fontId &&
    p.fontSize === q.fontSize &&
    p.weight === q.weight &&
    p.align === q.align &&
    (x === y ||
      (x.kind === y.kind &&
        x.width === y.width &&
        x.height === y.height &&
        x.radius === y.radius &&
        x.asset === y.asset &&
        x.text === y.text &&
        (points === other ||
          (points &&
            other &&
            points.length === other.length &&
            points.every((v, i) => v.x === other[i]?.x && v.y === other[i]?.y)))))
  );
}

// A text run can extend beyond its layout box. Unknown bounds intersect
// every clip and force a full repaint if the run itself changed.
function bounds(node: NodeSample, backing: Matrix, ink: Ink): Region | undefined {
  const { object: o, paint: p } = node;
  let left = 0,
    top = 0,
    right = o.width ?? 0,
    bottom = o.height ?? 0;
  if (o.kind === "text") {
    const box = ink.get(node);
    if (!box) return;
    left = box.x;
    top = box.y;
    right = left + box.w;
    bottom = top + box.h;
  } else if (o.kind === "line") {
    if (!o.points?.length) return;
    left = top = Infinity;
    right = bottom = -Infinity;
    for (const { x, y } of o.points) {
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  const pad = o.kind === "line" || p.stroke ? (p.strokeWidth ?? 2) / 2 : 0;
  const [a, b, c, d, e, f] = multiply(backing, node.screen);
  const cx = (left + right) / 2,
    cy = (top + bottom) / 2;
  const rx = (right - left) / 2 + pad,
    ry = (bottom - top) / 2 + pad;
  const x = a * cx + c * cy + e,
    y = b * cx + d * cy + f;
  const dx = Math.abs(a) * rx + Math.abs(c) * ry + 2,
    dy = Math.abs(b) * rx + Math.abs(d) * ry + 2;
  // Leave room for rasterizer rounding and antialiasing in backing pixels.
  if (!(Math.max(Math.abs(x), Math.abs(y), dx, dy) < 1e7)) return;
  const l = Math.floor(x - dx),
    t = Math.floor(y - dy);
  return { x: l, y: t, w: Math.ceil(x + dx) - l, h: Math.ceil(y + dy) - t };
}

export function intersects(r: Region, n: NodeSample, backing: Matrix, ink: Ink) {
  const b = bounds(n, backing, ink);
  return !b || (b.x < r.x + r.w && r.x < b.x + b.w && b.y < r.y + r.h && r.y < b.y + b.h);
}

// undefined = full repaint, null = no visible change. Always include
// both the vacated pixels and the new location in the same device clip.
export function damage(
  before: NodeSample[],
  after: NodeSample[],
  backing: Matrix,
  width: number,
  height: number,
  ink: Ink,
): Region | null | undefined {
  let l = width,
    t = height,
    r = 0,
    b = 0;
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const a = before[i],
      z = after[i];
    if (a && z && sameContent(a, z)) {
      const measured = a.object.kind === "text" && ink.get(a);
      if (measured) ink.set(z, measured);
      if (a.opacity === z.opacity && a.screen.every((v, i) => v === z.screen[i])) continue;
    } else if (z?.object.kind === "text") return;
    for (const n of [a, z]) {
      if (!n) continue;
      const box = bounds(n, backing, ink);
      if (!box) return;
      if (box.x >= width || box.y >= height || box.x + box.w <= 0 || box.y + box.h <= 0) continue;
      l = Math.min(l, Math.max(0, box.x));
      t = Math.min(t, Math.max(0, box.y));
      r = Math.max(r, Math.min(width, box.x + box.w));
      b = Math.max(b, Math.min(height, box.y + box.h));
    }
    if (r > l && (r - l) * (b - t) > width * height * 0.6) return;
  }
  if (l >= r || t >= b) return null;
  return { x: l, y: t, w: r - l, h: b - t };
}
