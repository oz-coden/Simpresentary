import { layoutText } from "@simpresentary/browser";
import { inverse, point } from "@simpresentary/core";

export const rect = (a, b) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(b.x - a.x),
  h: Math.abs(b.y - a.y),
});
export const inside = (b, p, r = 0) =>
  p.x >= b.x - r && p.x <= b.x + b.w + r && p.y >= b.y - r && p.y <= b.y + b.h + r;
const extent = (points) => {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  return rect(
    { x: Math.min(...xs), y: Math.min(...ys) },
    { x: Math.max(...xs), y: Math.max(...ys) },
  );
};
function bounds(pen, { object: o, paint: p }, { fonts, formulas }) {
  if (o.kind === "line") return extent(o.points);
  if (o.kind !== "text") return { x: 0, y: 0, w: o.width, h: o.height };
  return layoutText(
    pen,
    o.text ?? "",
    p.fontSize ?? 40,
    fonts.get(p.fontId)?.family ?? "system-ui, sans-serif",
    p.weight ?? 400,
    p.align ?? "left",
    p.fill ?? "#162944",
    formulas,
  );
}
export function hit(n, p, z) {
  const inv = inverse(n.screen);
  if (!inv) return false;
  const q = point(inv, p),
    b = n.bounds,
    r = 5 / (z * Math.hypot(n.screen[0], n.screen[1]));
  if (!inside(b, q, r)) return false;
  if (n.object.kind === "ellipse")
    return ((q.x - b.w / 2) / (b.w / 2 + r)) ** 2 + ((q.y - b.h / 2) / (b.h / 2 + r)) ** 2 <= 1;
  if (n.object.kind === "line") {
    return n.object.points.some((a, i, path) => {
      if (!i) return false;
      const v = path[i - 1],
        dx = a.x - v.x,
        dy = a.y - v.y;
      const t = Math.min(
        1,
        Math.max(0, ((q.x - v.x) * dx + (q.y - v.y) * dy) / (dx * dx + dy * dy || 1)),
      );
      return (
        Math.hypot(q.x - v.x - dx * t, q.y - v.y - dy * t) <= r + (n.paint.strokeWidth ?? 2) / 2
      );
    });
  }
  return true;
}

export function selectionGeometry(pen, frame, list, resources, boxes, nodes) {
  const map = new Map(list.map((o) => [o.id, o]));
  for (const n of frame.nodes) {
    if (
      map.get(n.object.id) !== n.object &&
      !(n.object.connection && map.get(n.object.id)?.connection === n.object.connection)
    )
      continue;
    let root = n.object;
    while (root.parent) root = map.get(root.parent);
    const b = bounds(pen, n, resources),
      prev = boxes.get(root.id);
    const pts = [0, b.w].flatMap((x) =>
      [0, b.h].map((y) => point(n.screen, { x: x + b.x, y: y + b.y })),
    );
    if (prev) pts.push(prev, { x: prev.x + prev.w, y: prev.y + prev.h });
    boxes.set(root.id, { ...extent(pts), unit: root.space === "screen" ? 1 : frame.camera.scale });
    nodes.push({ ...n, bounds: b, id: root.id });
  }
  return map;
}
