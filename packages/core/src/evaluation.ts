import { fail, finite } from "./value.js";

export type Easing =
  | "linear"
  | "hold"
  | "ease-in"
  | "ease-out"
  | "ease-in-out"
  | [number, number, number, number];
export function ease(type: Easing, t: number): number {
  finite(t);
  if (Array.isArray(type)) {
    if (type.length !== 4 || type.some((x) => !Number.isFinite(x) || x < 0 || x > 1))
      fail("animation.easing", "Bezier control points must lie in [0,1]");
  } else if (!["linear", "hold", "ease-in", "ease-out", "ease-in-out"].includes(type))
    fail("animation.easing", "Unknown easing");
  if (t <= 0 || t >= 1) return Math.min(1, Math.max(0, t));
  if (Array.isArray(type)) {
    const axis = (u: number, a: number, b: number) =>
      3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u * u * b + u ** 3;
    let lo = 0,
      hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (axis(mid, type[0], type[2]) < t) lo = mid;
      else hi = mid;
    }
    return axis((lo + hi) / 2, type[1], type[3]);
  }
  switch (type) {
    case "hold":
      return 0;
    case "ease-in":
      return t ** 3;
    case "ease-out":
      return 1 - (1 - t) ** 3;
    case "ease-in-out":
      return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    default:
      return t;
  }
}
