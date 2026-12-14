import { geometryBounds, hitTest, inverse, point, resolveFrame } from "@simpresentary/core";
import { drawFrame, prepareResources, releaseDrawingCache } from "../src/index.js";
import { $, act, error, op } from "./ui.mjs";

function baseFrame(project, overrides) {
  const d = project.definition;
  const objects = Object.fromEntries(
    d.objects
      .filter((o) => o.initial !== false)
      .map((o) => [
        o.id,
        {
          id: o.id,
          uid: o.id,
          kind: o.kind,
          parentId: o.parentId ?? null,
          base: overrides?.get(o.id) ?? o.base,
        },
      ]),
  );
  return resolveFrame(project, {
    sessionUs: 0,
    contentUs: 0,
    visitUid: "",
    stateId: d.entryStateId,
    objects,
    animations: {},
  });
}
const xy = (x, y) => ({ x, y });
export function corners(n, m = n.screen) {
  const { x, y, width: w, height: h } = geometryBounds(n);
  return [xy(x, y), xy(x + w, y), xy(x + w, y + h), xy(x, y + h)].map((p) => point(m, p));
}
function svg(tag, attrs) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  $("#overlay").append(e);
  return e;
}
function selectionBounds(node, nodes) {
  if (node.kind !== "group") return corners(node);
  const local = inverse(node.screen);
  if (!local) return corners(node);
  const descendants = new Set([node.id]);
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const child of nodes) {
    if (!descendants.has(child.parentId)) continue;
    descendants.add(child.id);
    if (child.kind === "group") continue;
    for (const p of corners(child)) {
      const q = point(local, p);
      x = Math.min(x, q.x);
      y = Math.min(y, q.y);
      right = Math.max(right, q.x);
      bottom = Math.max(bottom, q.y);
    }
  }
  return Number.isFinite(x)
    ? [xy(x, y), xy(right, y), xy(right, bottom), xy(x, bottom)].map((p) => point(node.screen, p))
    : corners(node);
}
function handles(node, scale, single, nodes) {
  const pts = selectionBounds(node, nodes),
    stroke = "#5c52f2",
    s = 1 / scale;
  svg("polygon", {
    points: pts.map((p) => p.x + "," + p.y).join(" "),
    fill: "none",
    stroke,
    "stroke-width": 1.8 * s,
  });
  if (!single) return;
  const [a, b, c] = pts,
    l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const x = (a.x + b.x) / 2,
    y = (a.y + b.y) / 2,
    rx = x + (24 * s * (b.y - a.y)) / l,
    ry = y - (24 * s * (b.x - a.x)) / l;
  svg("line", { x1: x, y1: y, x2: rx, y2: ry, stroke, "stroke-width": s });
  for (const [tool, p] of [
    ["rotate", xy(rx, ry)],
    ["scale", c],
  ])
    svg("circle", {
      cx: p.x,
      cy: p.y,
      r: 6 * s,
      fill: "white",
      stroke,
      "stroke-width": 2 * s,
      "data-tool": tool,
    });
}
function change(n, start, end, tool, uniform) {
  const { properties: p, definition: d } = n;
  const screenInv = inverse(n.screen);
  if (!screenInv) throw Error("逆変換できません");
  const a = xy((d.anchor?.x ?? p.anchorX) * p.width, (d.anchor?.y ?? p.anchorY) * p.height);
  // Transform deltas into the space immediately before scale & rotation.
  // This includes referenceSize, path tangent and all ancestors in the screen transform.
  const angle = (p.rotationDeg * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const relative = (q) => {
    const r = point(screenInv, q),
      x = (r.x - a.x) * p.scaleX,
      y = (r.y - a.y) * p.scaleY;
    return xy(x * c - y * s, x * s + y * c);
  };
  const u = relative(start),
    v = relative(end);
  const base = { ...d.base };
  if (tool === "scale") {
    const first = point(screenInv, start),
      last = point(screenInv, end);
    const ratio = (b, e, origin) =>
      Math.abs(b - origin) < 1e-6 ? 1 : Math.max(0.01, (e - origin) / (b - origin));
    const factor = Math.max(0.01, Math.hypot(v.x, v.y) / (Math.hypot(u.x, u.y) || 1));
    base.scaleX = p.scaleX * (uniform ? factor : ratio(first.x, last.x, a.x));
    base.scaleY = p.scaleY * (uniform ? factor : ratio(first.y, last.y, a.y));
  } else if (tool === "rotate") {
    const deg = p.rotationDeg + ((Math.atan2(v.y, v.x) - Math.atan2(u.y, u.x)) * 180) / Math.PI;
    base.rotationDeg = uniform ? 15 * Math.round(deg / 15) : deg;
  } else {
    base.x = p.x + (v.x - u.x);
    base.y = p.y + (v.y - u.y);
  }
  return base;
}
export function roots(def, selection) {
  const map = new Map(def.objects.map((o) => [o.id, o]));
  return def.objects.filter((o) => {
    if (!selection.includes(o.id)) return false;
    for (let p = o.parentId; p; p = map.get(p)?.parentId) if (selection.includes(p)) return false;
    return true;
  });
}
export function stage(ctx) {
  const desk = $("#desk"),
    paper = $("#paper"),
    overlay = $("#overlay"),
    canvas = $("canvas");
  let resources,
    frame,
    scale = 1,
    zoom = 1,
    pan = xy(0, 0),
    drag,
    space = false;
  function layout() {
    if (!frame) return;
    const { width, height } = frame,
      w = desk.clientWidth,
      h = desk.clientHeight;
    scale = Math.max(0.001, Math.min((w - 68) / width, (h - 84) / height)) * zoom;
    Object.assign(paper.style, {
      left: (w - width * scale) / 2 + pan.x + "px",
      top: (h - height * scale) / 2 + pan.y + "px",
      width: width + "px",
      height: height + "px",
      transform: "scale(" + scale + ")",
    });
    $("#fit").textContent = Math.round(scale * 100) + "%";
    overlay.setAttribute("viewBox", "0 0 " + width + " " + height);
    overlay.replaceChildren();
    if (!ctx.preview)
      for (const n of frame.nodes)
        if (ctx.sel.includes(n.id)) handles(n, scale, ctx.sel.length === 1, frame.nodes);
  }
  function draw(overrides) {
    if (!resources?.ready) return;
    frame = ctx.preview ? ctx.preview.frame() : baseFrame(ctx.project, overrides);
    const { width, height } = frame;
    const dpr = Math.min(
      devicePixelRatio,
      8,
      Math.sqrt(15000000 / (width * height)),
      16000 / Math.max(width, height),
    );
    ctx.diagnostics = drawFrame(
      canvas,
      frame,
      resources,
      { width, height, dpr },
      !drag && !ctx.playing,
    );
    ctx.diagnostics.push(...(ctx.preview?.diagnostics() ?? []));
    $("#issues").textContent = "診断 " + ctx.diagnostics.length + " 件";
    layout();
  }
  function setZoom(k) {
    zoom = Math.max(0.3, Math.min(5, k));
    layout();
  }
  $("#minus").onclick = () => setZoom(zoom / 1.2);
  $("#plus").onclick = () => setZoom(zoom * 1.2);
  function reset() {
    pan = xy(0, 0);
    setZoom(1);
  }
  $("#fit").onclick = reset;
  const logical = (e) => {
    const b = paper.getBoundingClientRect();
    return xy(
      ((e.clientX - b.x) * frame.width) / b.width,
      ((e.clientY - b.y) * frame.height) / b.height,
    );
  };
  desk.onwheel = (e) => {
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  };
  desk.onpointerdown = act((e) => {
    if (ctx.busy || !frame || drag || e.target.closest("#zoom") || e.button > 1) return;
    desk.focus();
    const start = logical(e),
      tool = e.target.dataset.tool;
    if (space || e.button === 1) drag = { pan: xy(e.clientX - pan.x, e.clientY - pan.y) };
    else {
      if (ctx.preview) return;
      if (!tool) {
        const id = hitTest(frame, start);
        if (!id) {
          ctx.select([]);
          return;
        }
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          ctx.toggle(id);
          return;
        }
        let p = ctx.def.objects.find((o) => o.id === id);
        while (p && !ctx.sel.includes(p.id)) p = ctx.def.objects.find((o) => o.id === p.parentId);
        if (!p) ctx.select([id]);
      }
      const selected = roots(ctx.def, ctx.sel);
      drag = {
        start,
        tool,
        nodes: frame.nodes.filter((n) => selected.some((o) => o.id === n.id)),
        hash: ctx.project.hash,
      };
    }
    drag.pointer = e.pointerId;
    desk.setPointerCapture(e.pointerId);
  });
  desk.onpointermove = (e) => {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (drag.pan) {
      pan = xy(e.clientX - drag.pan.x, e.clientY - drag.pan.y);
      layout();
      return;
    }
    try {
      const end = logical(e);
      const changes = new Map(
        drag.nodes.map((n) => [n.id, change(n, drag.start, end, drag.tool, e.shiftKey)]),
      );
      draw(changes);
      drag.changes = changes;
    } catch (e) {
      cancel();
      error(e);
    }
  };
  function cancel() {
    if (drag) {
      drag = null;
      draw();
    }
  }
  desk.onpointerup = act(async (e) => {
    if (drag?.pointer !== e.pointerId) return;
    const { changes, hash, nodes } = drag;
    drag = null;
    if (changes && hash === ctx.project.hash) {
      try {
        await ctx.patch(
          nodes.map((n) => op("objects", { ...n.definition, base: changes.get(n.id) })),
        );
      } finally {
        draw();
      }
    }
  });
  desk.onpointercancel = desk.onlostpointercapture = cancel;
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" && e.target === desk) {
      space = true;
      e.preventDefault();
    }
    if (e.key === "Escape") cancel();
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") space = false;
  });
  window.addEventListener("blur", () => {
    space = false;
    cancel();
  });
  new ResizeObserver(layout).observe(desk);
  return {
    draw,
    reset,
    cancel,
    get dragging() {
      return !!drag;
    },
    get frame() {
      return frame;
    },
    async prepare(packets) {
      if (!packets) return;
      resources?.dispose();
      releaseDrawingCache();
      canvas.width = 0;
      overlay.replaceChildren();
      frame = null;
      resources = await prepareResources(ctx.project, packets);
    },
  };
}
