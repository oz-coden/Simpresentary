import { inverse, type Matrix, multiply, type Point, point, translation } from "./geometry.js";
import type { Connection, Element } from "./model.js";
export type Anchor = { object: Element; screen: Matrix };
function center(a: Anchor) {
  return point(a.screen, { x: (a.object.width ?? 0) / 2, y: (a.object.height ?? 0) / 2 });
}
// Intersect the direction to the other end in shape-local coordinates.
function edge(a: Anchor, toward: Point, port: Connection["fromPort"]) {
  const w = (a.object.width ?? 0) / 2,
    h = (a.object.height ?? 0) / 2;
  const inv = inverse(a.screen);
  if (!w || !h || !inv || port === "center") return center(a);
  const q = point(inv, toward);
  const dx = port === "left" ? -1 : port === "right" ? 1 : port ? 0 : (q.x - w) / w;
  const dy = port === "top" ? -1 : port === "bottom" ? 1 : port ? 0 : (q.y - h) / h;
  const length =
    (a.object.kind === "ellipse" ? Math.hypot(dx, dy) : Math.max(Math.abs(dx), Math.abs(dy))) || 1;
  return point(a.screen, { x: w + (w * dx) / length, y: h + (h * dy) / length });
}
export function connectorPoints(c: Connection, anchors: Map<string, Anchor>, screen: Matrix) {
  const a = anchors.get(c.from),
    b = anchors.get(c.to),
    inv = inverse(screen);
  if (!a || !b || !inv) return;
  const start = point(inv, edge(a, center(b), c.fromPort)),
    end = point(inv, edge(b, center(a), c.toPort));
  const dx = end.x - start.x,
    dy = end.y - start.y;
  if (c.route === "elbow") {
    const x = (start.x + end.x) / 2 + (c.bend ?? 0);
    return [start, { x, y: start.y }, { x, y: end.y }, end];
  }
  if (c.route === "curve") {
    const bend = c.bend ?? 60,
      len = Math.hypot(dx, dy) || 1;
    return Array.from({ length: 33 }, (_, i) => {
      const t = i / 32,
        k = (4 * t * (1 - t) * bend) / len;
      return { x: start.x + t * dx - k * dy, y: start.y + t * dy + k * dx };
    });
  }
  return [start, end];
}

// Measure visible children in the group's own axes, even for nested rotations.
export function groupAnchor(
  group: Element,
  screen: Matrix,
  children: Element[],
  anchors: Map<string, Anchor>,
) {
  const inv = inverse(screen);
  if (!inv) return;
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const child of children) {
    const a = anchors.get(child.id);
    if (!a) continue;
    const local = multiply(inv, a.screen);
    const include = (v: Point) => {
      const p = point(local, v);
      x = Math.min(x, p.x);
      y = Math.min(y, p.y);
      right = Math.max(right, p.x);
      bottom = Math.max(bottom, p.y);
    };
    if (child.points) for (const v of child.points) include(v);
    else
      for (const u of [0, a.object.width ?? 0])
        for (const v of [0, a.object.height ?? 0]) include({ x: u, y: v });
  }
  if (Number.isFinite(x))
    anchors.set(group.id, {
      object: { ...group, width: right - x, height: bottom - y },
      screen: multiply(screen, translation(x, y)),
    });
}
