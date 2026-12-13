import { resolveProperties } from "./evaluation.js";
import type { CompiledProject, ObjectDefinition, RuntimeState } from "./model.js";
import { type Bounds, pathBounds } from "./path.js";
import type { Runtime } from "./runtime.js";
import { fail, finite, type Scalar } from "./value.js";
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
export interface RenderDiagnostic {
  code: string;
  objectId?: string;
  severity: "warning" | "error";
  message: string;
}
export interface ResolvedNode {
  id: string;
  uid: string;
  kind: ObjectDefinition["kind"];
  parentId: string | null;
  space: "world" | "screen";
  order: number;
  properties: Record<string, Scalar>;
  local: Matrix;
  world: Matrix;
  screen: Matrix;
  opacity: number;
  visible: boolean;
  definition: ObjectDefinition;
  clipAncestors: string[];
}
export interface ResolvedFrame {
  sessionUs: number;
  contentUs: number;
  stateId: string;
  visitUid: string;
  width: number;
  height: number;
  nodes: ResolvedNode[];
  camera: {
    id: string | null;
    centerX: number;
    centerY: number;
    zoom: number;
    rotationDeg: number;
    matrix: Matrix;
  };
  semantics: { id: string; role: string; label: string; order: number }[];
  assets: string[];
  diagnostics: RenderDiagnostic[];
}
const num = (p: Record<string, Scalar>, k: string) => p[k] as number;
export function resolveFrame(
  project: CompiledProject,
  view: ReturnType<Runtime["evaluate"]>,
): ResolvedFrame {
  const def = project.definition,
    { width, height } = def.logicalViewport,
    properties = resolveProperties(def, view.objects, view.animations),
    definitions = new Map(def.objects.map((o) => [o.id, o]));
  const cameras = Object.values(view.objects).filter((o) => o.kind === "camera");
  if (cameras.length > 1) fail("camera.multiple", "Only one camera may be active");
  const ca = cameras[0],
    cp = ca ? properties[ca.id] : undefined;
  const camera = {
    id: ca?.id ?? null,
    centerX: cp ? num(cp, "centerX") : width / 2,
    centerY: cp ? num(cp, "centerY") : height / 2,
    zoom: cp ? num(cp, "zoom") : 1,
    rotationDeg: cp ? num(cp, "rotationDeg") : 0,
    matrix: identity(),
  };
  camera.matrix = multiply(
    multiply(
      multiply(translation(width / 2, height / 2), scaling(camera.zoom)),
      rotation(-camera.rotationDeg),
    ),
    translation(-camera.centerX, -camera.centerY),
  );
  const nodes: ResolvedNode[] = [],
    byId = new Map<string, ResolvedNode>(),
    diagnostics: RenderDiagnostic[] = [];
  const children = new Map<string | null, string[]>();
  for (const o of Object.values(view.objects)) {
    if (o.kind === "camera") continue;
    const list = children.get(o.parentId) ?? [];
    list.push(o.id);
    children.set(o.parentId, list);
  }
  for (const list of children.values())
    list.sort(
      (a, b) =>
        (definitions.get(a)?.order ?? 0) - (definitions.get(b)?.order ?? 0) || (a < b ? -1 : 1),
    );
  function visit(id: string, parent?: ResolvedNode) {
    const d = definitions.get(id),
      o = view.objects[id],
      p = properties[id];
    if (!d || !o || !p) fail("graph.missing", "Missing graph definition");
    const w = num(p, "width"),
      h = num(p, "height"),
      ax = d.anchor?.x ?? num(p, "anchorX"),
      ay = d.anchor?.y ?? num(p, "anchorY");
    let local = multiply(
      multiply(
        multiply(
          translation(num(p, "x") + ax * w, num(p, "y") + ay * h),
          rotation(num(p, "rotationDeg")),
        ),
        scaling(num(p, "scaleX"), num(p, "scaleY")),
      ),
      translation(-ax * w, -ay * h),
    );
    if (d.pathBinding) {
      const route = definitions.get(d.pathBinding.pathId)?.paint?.points;
      if (!route) fail("path.binding", "Missing binding path");
      const sample = samplePolyline(route, num(p, "pathProgress"));
      local = multiply(
        translation(sample.position.x, sample.position.y),
        multiply(rotation(d.pathBinding.rotate ? sample.rotationDeg : 0), local),
      );
    }
    const inherited = parent
      ? multiply(
          parent.world,
          scaling(
            num(parent.properties, "width") /
              (parent.definition.referenceSize?.width ?? num(parent.properties, "width")),
            num(parent.properties, "height") /
              (parent.definition.referenceSize?.height ?? num(parent.properties, "height")),
          ),
        )
      : identity();
    const world = multiply(inherited, local),
      space = parent?.space ?? d.space ?? "world",
      screen = space === "world" ? multiply(camera.matrix, world) : world;
    const node: ResolvedNode = {
      id,
      uid: o.uid,
      kind: o.kind,
      parentId: o.parentId,
      space,
      order: nodes.length,
      properties: p,
      local,
      world,
      screen,
      opacity: (parent?.opacity ?? 1) * num(p, "opacity"),
      visible: (parent?.visible ?? true) && p.visible === true,
      definition: d,
      clipAncestors: [
        ...(parent?.clipAncestors ?? []),
        ...(parent?.definition.paint?.clip ? [parent.id] : []),
      ],
    };
    if (!inverse(screen))
      diagnostics.push({
        code: "transform.singular",
        objectId: id,
        severity: "warning",
        message: "Object can be drawn but cannot be hit-tested",
      });
    if (node.visible && node.opacity <= 0.01)
      diagnostics.push({
        code: "render.opacity",
        objectId: id,
        severity: "warning",
        message: "Low opacity at this observation",
      });
    nodes.push(node);
    byId.set(id, node);
    for (const child of children.get(id) ?? []) visit(child, node);
  }
  const roots = children.get(null) ?? [];
  for (const space of ["world", "screen"])
    for (const id of roots) if ((definitions.get(id)?.space ?? "world") === space) visit(id);
  if (nodes.length !== Object.values(view.objects).filter((o) => o.kind !== "camera").length)
    fail("graph.orphan", "An alive object has no alive parent");
  const assets = [
    ...new Set(
      nodes.flatMap((n) =>
        [n.definition.assetId, numString(n.properties.assetId), n.definition.paint?.fontId].filter(
          (x): x is string => Boolean(x),
        ),
      ),
    ),
  ];
  const semantics = nodes
    .filter((n) => n.visible && n.definition.semantic)
    .map((n) => ({
      id: n.id,
      ...(n.definition.semantic as NonNullable<ObjectDefinition["semantic"]>),
    }))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  return {
    sessionUs: view.sessionUs,
    contentUs: view.contentUs,
    stateId: view.stateId,
    visitUid: view.visitUid,
    width,
    height,
    nodes,
    camera,
    semantics,
    assets,
    diagnostics,
  };
}
function numString(v: Scalar | undefined): string | undefined {
  return typeof v === "string" && v ? v : undefined;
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
export function pointerLogical(
  p: Point,
  frame: ResolvedFrame,
  viewport: { width: number; height: number },
  fit: "fit" | "fill" = "fit",
): Point | null {
  const q = point(viewportMatrix(frame, viewport, fit).inverse, p);
  return q.x < 0 || q.y < 0 || q.x > frame.width || q.y > frame.height ? null : q;
}
/** Local geometry bounds. Curves/arcs are deliberately conservative; clipping is the explicit box. */
export function geometryBounds(node: ResolvedNode): Bounds {
  const w = num(node.properties, "width"),
    h = num(node.properties, "height"),
    paint = node.definition.paint;
  let bounds: Bounds = { x: 0, y: 0, width: w, height: h };
  if (node.kind === "path" && paint?.path) bounds = pathBounds(paint.path);
  else if (paint?.points?.length) {
    const xs = paint.points.map((p) => p.x),
      ys = paint.points.map((p) => p.y);
    const x = Math.min(...xs),
      y = Math.min(...ys);
    bounds = { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  } else if (paint?.shape === "line" || paint?.shape === "arrow")
    bounds = { x: 0, y: h / 2, width: w, height: 0 };
  if (bounds.empty) return bounds;
  // Canvas defaults: miter join, miterLimit=10. Expand conservatively for joins/caps.
  const stroke = num(node.properties, "strokeWidth");
  const pad = stroke > 0 ? stroke * (node.kind === "path" || paint?.points ? 5 : 0.5) : 0;
  if (paint?.shape === "arrow") {
    bounds = { x: Math.min(0, w - 12), y: h / 2 - 8, width: Math.max(w, 12), height: 16 };
  }
  return {
    x: bounds.x - pad,
    y: bounds.y - pad,
    width: bounds.width + 2 * pad,
    height: bounds.height + 2 * pad,
  };
}
function contains(node: ResolvedNode, p: Point, clip = false): boolean {
  const inv = inverse(node.screen);
  if (!inv) return false;
  const q = point(inv, p),
    w = num(node.properties, "width"),
    h = num(node.properties, "height");
  if (clip) return q.x >= 0 && q.y >= 0 && q.x <= w && q.y <= h;
  const b = geometryBounds(node);
  if (b.empty) return false;
  if (node.definition.paint?.shape === "ellipse") {
    const pad = num(node.properties, "strokeWidth") / 2;
    return ((q.x - w / 2) / (w / 2 + pad)) ** 2 + ((q.y - h / 2) / (h / 2 + pad)) ** 2 <= 1;
  }
  return q.x >= b.x && q.y >= b.y && q.x <= b.x + b.width && q.y <= b.y + b.height;
}
export function hitTest(frame: ResolvedFrame, p: Point): string | null {
  const byId = new Map(frame.nodes.map((n) => [n.id, n]));
  for (const n of [...frame.nodes].reverse())
    if (
      n.visible &&
      n.opacity > 0 &&
      n.kind !== "group" &&
      contains(n, p) &&
      n.clipAncestors.every((id) => {
        const a = byId.get(id);
        return a ? contains(a, p, true) : false;
      })
    )
      return n.id;
  return null;
}
export function focusRegion(
  viewport: { width: number; height: number },
  rect: { x: number; y: number; width: number; height: number },
  padding = 0,
  rotationDeg = 0,
) {
  for (const n of [
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    padding,
    rotationDeg,
    viewport.width,
    viewport.height,
  ])
    finite(n);
  if (
    rect.width <= 0 ||
    rect.height <= 0 ||
    padding < 0 ||
    viewport.width <= 2 * padding ||
    viewport.height <= 2 * padding
  )
    fail("camera.region", "Invalid focus region or padding");
  const theta = (rotationDeg * Math.PI) / 180,
    w = Math.abs(Math.cos(theta)) * rect.width + Math.abs(Math.sin(theta)) * rect.height,
    h = Math.abs(Math.sin(theta)) * rect.width + Math.abs(Math.cos(theta)) * rect.height;
  const zoom = Math.min((viewport.width - 2 * padding) / w, (viewport.height - 2 * padding) / h);
  if (zoom < 0.01 || zoom > 100) fail("property.constraint", "Focus zoom outside range");
  return { centerX: rect.x + rect.width / 2, centerY: rect.y + rect.height / 2, zoom, rotationDeg };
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
export type LogicalState = RuntimeState;
