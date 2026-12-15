import { fail, finite } from "./value.js";
export type Matrix = [number, number, number, number, number, number];
export interface Point {
  x: number;
  y: number;
}
export const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
export function multiply(a: Matrix, b: Matrix): Matrix {
  const [x, y, z, w, u, v] = a,
    [h, i, j, k, l, m] = b;
  const out: Matrix = [
    x * h + z * i,
    y * h + w * i,
    x * j + z * k,
    y * j + w * k,
    x * l + z * m + u,
    y * l + w * m + v,
  ];
  out.forEach(finite);
  return out;
}
export const translation = (x: number, y: number): Matrix => [1, 0, 0, 1, finite(x), finite(y)];
export const scaling = (x: number, y = x): Matrix => [finite(x), 0, 0, finite(y), 0, 0];
export function rotation(degrees: number): Matrix {
  const rad = (finite(degrees) * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad);
  return [c, s, -s, c, 0, 0];
}
export function point(m: Matrix, p: Point): Point {
  return { x: finite(m[0] * p.x + m[2] * p.y + m[4]), y: finite(m[1] * p.x + m[3] * p.y + m[5]) };
}
export function inverse(m: Matrix): Matrix | null {
  const [a, b, c, d, e, f] = m,
    det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const out: Matrix = [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * f - d * e) / det,
    (b * e - a * f) / det,
  ];
  return out.every(Number.isFinite) ? out : null;
}
export function viewportMatrix(
  logical: { width: number; height: number },
  viewport: { width: number; height: number },
  fit: "fit" | "fill" = "fit",
): { matrix: Matrix; inverse: Matrix; scale: number; left: number; top: number } {
  for (const n of [logical.width, logical.height, viewport.width, viewport.height])
    if (!Number.isFinite(n) || n <= 0)
      fail("viewport.invalid", "Positive finite viewport required");
  const scale = (fit === "fit" ? Math.min : Math.max)(
      viewport.width / logical.width,
      viewport.height / logical.height,
    ),
    left = (viewport.width - logical.width * scale) / 2,
    top = (viewport.height - logical.height * scale) / 2;
  const matrix = multiply(translation(left, top), scaling(scale));
  return { matrix, inverse: inverse(matrix) as Matrix, scale, left, top };
}
export function samplePolyline(
  points: readonly Point[],
  progress: number,
): { position: Point; rotationDeg: number } {
  if (points.length < 2 || !Number.isFinite(progress))
    fail("path.invalid", "A finite polyline is required");
  const lengths = points
      .slice(1)
      .map((p, i) => Math.hypot(p.x - (points[i] as Point).x, p.y - (points[i] as Point).y)),
    total = lengths.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total) || total <= 0)
    fail("path.invalid", "Nonzero finite path length required");
  let left = Math.max(0, Math.min(1, progress)) * total;
  for (let i = 0; i < lengths.length; i++) {
    const n = lengths[i] as number,
      a = points[i] as Point,
      b = points[i + 1] as Point;
    if (left <= n || i === lengths.length - 1) {
      const t = n ? left / n : 0;
      return {
        position: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        rotationDeg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      };
    }
    left -= n;
  }
  return fail("path.invalid", "Unreachable polyline");
}
