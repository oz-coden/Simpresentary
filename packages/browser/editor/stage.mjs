import { drawFrame, layoutText } from "@simpresentary/browser";
import { frameAt, hasMotion, inverse, point } from "@simpresentary/core";

const $ = (id) => document.getElementById(id),
  stage = $("stage"),
  overlay = $("overlay"),
  canvas = stage.querySelector("canvas"),
  pen = overlay.getContext("2d");
const rect = (a, b) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(b.x - a.x),
  h: Math.abs(b.y - a.y),
});
const inside = (b, p, r = 0) =>
  p.x >= b.x - r && p.x <= b.x + b.w + r && p.y >= b.y - r && p.y <= b.y + b.h + r;
const extent = (points) => {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  return rect(
    { x: Math.min(...xs), y: Math.min(...ys) },
    { x: Math.max(...xs), y: Math.max(...ys) },
  );
};
function bounds({ object: o, paint: p }, { fonts, formulas }) {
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
function hit(n, p, z) {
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
export function createStage(ui) {
  let zoom = 1,
    px = 0,
    py = 0,
    z = 1,
    left = 0,
    top = 0,
    drag,
    nodes = [],
    guides = [],
    camera,
    raf;
  const boxes = new Map();
  function locate(e) {
    const b = stage.getBoundingClientRect();
    return { x: (e.clientX - b.left - left) / z, y: (e.clientY - b.top - top) / z };
  }
  const dark = matchMedia("(prefers-color-scheme: dark)");
  dark.addEventListener("change", () => ui.resources() && draw());
  function draw() {
    cancelAnimationFrame(raf);
    const d = drag?.draft ?? ui.doc();
    if (!d || !ui.resources()) return;
    const pos = ui.cursor(),
      frame = frameAt(d, pos, pos.elapsedUs),
      { width, height } = frame;
    camera = frame.camera;
    const W = stage.clientWidth,
      H = stage.clientHeight;
    if (W < 1 || H < 1) return;
    z = Math.max(0.00001, Math.min((W - 48) / width, (H - 48) / height)) * zoom;
    left = (W - width * z) / 2 + px;
    top = (H - height * z) / 2 + py;
    const dpr = Math.min(2, devicePixelRatio);
    // Map the presentation into the workspace, leaving off-screen objects editable.
    const display = frame.nodes.map((n) => {
      const [a, b, c, d, x, y] = n.screen;
      return { ...n, screen: [a * z, b * z, c * z, d * z, x * z + left, y * z + top] };
    });
    display.unshift({
      object: { kind: "rect", width, height },
      screen: [z, 0, 0, z, left, top],
      paint: { fill: frame.background },
      opacity: 1,
    });
    drawFrame(
      canvas,
      {
        ...frame,
        width: W,
        height: H,
        background: dark.matches ? "#121722" : "#edf0f6",
        nodes: display,
      },
      ui.resources(),
      { width: W, height: H, dpr },
    );
    if (overlay.width !== canvas.width || overlay.height !== canvas.height) {
      overlay.width = canvas.width;
      overlay.height = canvas.height;
    }
    overlay.style.width = `${W}px`;
    overlay.style.height = `${H}px`;
    pen.setTransform(dpr * z, 0, 0, dpr * z, dpr * left, dpr * top);
    pen.clearRect(-left / z, -top / z, W / z, H / z);
    pen.lineWidth = 1 / z;
    pen.strokeStyle = "#16294b33";
    pen.strokeRect(0, 0, width, height);
    pen.fillStyle = dark.matches ? "rgba(18,23,34,.54)" : "rgba(237,240,246,.54)";
    pen.beginPath();
    pen.rect(-left / z, -top / z, W / z, H / z);
    pen.rect(0, 0, width, height);
    pen.fill("evenodd");
    boxes.clear();
    nodes = [];
    if (pos.step || pos.ended) {
      ui.tick(pos);
      if (!pos.ended && !ui.paused() && (hasMotion(d, pos, pos.elapsedUs) || !$("motion").hidden))
        raf = requestAnimationFrame(draw);
      return;
    }
    const list = d.scenes[pos.scene].objects,
      map = new Map(list.map((o) => [o.id, o]));
    for (const n of frame.nodes) {
      if (
        map.get(n.object.id) !== n.object &&
        !(n.object.connection && map.get(n.object.id)?.connection === n.object.connection)
      )
        continue;
      let root = n.object;
      while (root.parent) root = map.get(root.parent);
      const b = bounds(n, ui.resources()),
        prev = boxes.get(root.id);
      const pts = [0, b.w].flatMap((x) =>
        [0, b.h].map((y) => point(n.screen, { x: x + b.x, y: y + b.y })),
      );
      if (prev) pts.push(prev, { x: prev.x + prev.w, y: prev.y + prev.h });
      boxes.set(root.id, { ...extent(pts), unit: root.space === "screen" ? 1 : camera.scale });
      nodes.push({ ...n, bounds: b, id: root.id });
    }
    pen.strokeStyle = "#5646e8";
    pen.lineWidth = 1.5 / z;
    for (const id of ui.selected()) {
      const b = boxes.get(id);
      if (!b) continue;
      pen.strokeRect(b.x, b.y, b.w, b.h);
      if (ui.selected().length === 1 && !map.get(id)?.connection) {
        pen.fillStyle = "white";
        pen.fillRect(b.x + b.w - 5 / z, b.y + b.h - 5 / z, 10 / z, 10 / z);
        pen.strokeRect(b.x + b.w - 5 / z, b.y + b.h - 5 / z, 10 / z, 10 / z);
        pen.beginPath();
        pen.moveTo(b.x + b.w / 2, b.y);
        pen.lineTo(b.x + b.w / 2, b.y - 22 / z);
        pen.stroke();
        pen.beginPath();
        pen.arc(b.x + b.w / 2, b.y - 22 / z, 5 / z, 0, 2 * Math.PI);
        pen.fill();
        pen.stroke();
      }
    }
    if (drag?.kind === "box") {
      const b = rect(drag.from, drag.to);
      pen.fillStyle = "#5747ff19";
      pen.fillRect(b.x, b.y, b.w, b.h);
      pen.strokeRect(b.x, b.y, b.w, b.h);
    }
    pen.strokeStyle = "#eb4789";
    pen.lineWidth = 1 / z;
    for (const [x, y, w, h] of guides) pen.strokeRect(x, y, w, h);
  }
  function handle(p) {
    const ids = ui.selected(),
      b = boxes.get(ids[0]);
    if (ids.length !== 1 || !b || nodes.some((n) => n.id === ids[0] && n.object.connection)) return;
    if (Math.hypot(p.x - b.x - b.w, p.y - b.y - b.h) * z < 10) return "scale";
    if (Math.hypot(p.x - b.x - b.w / 2, p.y - b.y + 22 / z) * z < 10) return "rotate";
  }
  const find = (p) => nodes.findLast((n) => !ui.locked(n.id) && hit(n, p, z))?.id;
  overlay.onpointerdown = (e) => {
    if (drag || ui.blocked() || e.button === 2) return;
    stage.focus();
    overlay.setPointerCapture(e.pointerId);
    const from = locate(e);
    const kind = handle(from),
      id = find(from);
    drag = { from, to: from, px, py, cx: e.clientX, cy: e.clientY, kind: "pan" };
    if (e.button === 1 || e.altKey || ui.preview()) return;
    if (!kind) {
      if (!id) {
        drag.kind = "box";
        if (!e.shiftKey) ui.select([]);
        return;
      }
      if (e.shiftKey) {
        ui.toggle(id);
        drag = null;
        return;
      }
      if (!ui.selected().includes(id)) ui.select([id]);
    }
    drag.kind = kind ?? "move";
    drag.start = new Map(boxes);
  };
  function snap(axis, delta) {
    if (!$("snap").checked) return delta;
    const size = axis === "x" ? "w" : "h",
      dim = axis === "x" ? ui.doc().viewport.width : ui.doc().viewport.height;
    const anchors = (b) => [b[axis], b[axis] + b[size] / 2, b[axis] + b[size]];
    const targets = [0, dim / 2, dim];
    for (const [id, b] of drag.start) if (!ui.selected().includes(id)) targets.push(...anchors(b));
    const b = drag.start.get(ui.selected()[0]);
    if (!b) return delta;
    let best = 6 / z,
      line;
    for (const v of anchors(b))
      for (const t of targets) {
        const diff = t - v - delta;
        if (Math.abs(diff) < Math.abs(best)) {
          best = diff;
          line = t;
        }
      }
    if (line === undefined) return delta;
    guides.push(
      axis === "x"
        ? [line, -top / z, 0, stage.clientHeight / z]
        : [-left / z, line, stage.clientWidth / z, 0],
    );
    return delta + best;
  }
  overlay.onpointermove = (e) => {
    const p = locate(e);
    if (!drag) {
      overlay.style.cursor =
        { scale: "nwse-resize", rotate: "grab" }[handle(p)] ?? (find(p) ? "move" : "default");
      return;
    }
    const { kind, from } = drag;
    if (kind === "pan") {
      px = drag.px + e.clientX - drag.cx;
      py = drag.py + e.clientY - drag.cy;
      draw();
      return;
    }
    drag.to = p;
    if (kind === "box") {
      draw();
      return;
    }
    if (Math.hypot(p.x - from.x, p.y - from.y) * z < 2 && !drag.draft) return;
    guides = [];
    const source = ui.doc(),
      index = ui.cursor().scene;
    const d = { ...source, scenes: source.scenes.slice() };
    const scene = source.scenes[index];
    const selected = new Set(ui.selected());
    const objects = scene.objects.map((o) => (selected.has(o.id) ? { ...o } : o));
    d.scenes[index] = { ...scene, objects };
    const dx = e.ctrlKey ? p.x - from.x : snap("x", p.x - from.x),
      dy = e.ctrlKey ? p.y - from.y : snap("y", p.y - from.y);
    for (const o of objects) {
      if (o.connection || !selected.has(o.id)) continue;
      const b = drag.start.get(o.id);
      if (!b) continue;
      if (kind === "move") {
        o.x = (o.x ?? 0) + dx / b.unit;
        o.y = (o.y ?? 0) + dy / b.unit;
      } else {
        guides = [];
        const x = b.x + b.w / 2,
          y = b.y + b.h / 2;
        const ratio =
          kind === "scale"
            ? Math.max(
                0.01,
                Math.hypot(p.x - x, p.y - y) / Math.max(0.001, Math.hypot(from.x - x, from.y - y)),
              )
            : 1;
        const angle =
          kind === "rotate" ? Math.atan2(p.y - y, p.x - x) - Math.atan2(from.y - y, from.x - x) : 0;
        const ox =
          o.space === "screen"
            ? (o.x ?? 0)
            : (o.x ?? 0) * b.unit + d.viewport.width / 2 - camera.x * b.unit;
        const oy =
          o.space === "screen"
            ? (o.y ?? 0)
            : (o.y ?? 0) * b.unit + d.viewport.height / 2 - camera.y * b.unit;
        o.x =
          (o.x ?? 0) +
          (x - ox + ratio * ((ox - x) * Math.cos(angle) - (oy - y) * Math.sin(angle))) / b.unit;
        o.y =
          (o.y ?? 0) +
          (y - oy + ratio * ((ox - x) * Math.sin(angle) + (oy - y) * Math.cos(angle))) / b.unit;
        o.scale = (o.scale ?? 1) * ratio;
        o.rotation = (o.rotation ?? 0) + (angle * 180) / Math.PI;
      }
    }
    drag.draft = d;
    draw();
  };
  function cancel() {
    drag = null;
    guides = [];
    draw();
  }
  overlay.onpointercancel = cancel;
  overlay.onpointerup = () => {
    if (!drag) return;
    const { kind, from, to, draft } = drag;
    if (kind === "box") {
      const b = rect(from, to);
      ui.select([
        ...new Set([
          ...ui.selected(),
          ...[...boxes]
            .filter(
              ([id, r]) =>
                !ui.locked(id) && inside(b, r) && inside(b, { x: r.x + r.w, y: r.y + r.h }),
            )
            .map(([id]) => id),
        ]),
      ]);
    }
    if (draft) ui.commit(draft);
    cancel();
  };
  overlay.ondblclick = (e) => {
    const id = find(locate(e)),
      b = boxes.get(id);
    if (!b || ui.preview()) return;
    const o = ui.doc().scenes[ui.cursor().scene].objects.find((o) => o.id === id);
    if (o.kind !== "text") return;
    const input = $("inline");
    input.hidden = false;
    input.value = o.text;
    Object.assign(input.style, {
      left: `${Math.max(0, Math.min(stage.clientWidth - 140, left + b.x * z))}px`,
      top: `${Math.max(0, Math.min(stage.clientHeight - 50, top + b.y * z))}px`,
      width: `${Math.min(stage.clientWidth, b.w * z + 35)}px`,
      height: `${b.h * z + 15}px`,
      fontSize: `${Math.max(15, (o.fontSize ?? 40) * z * b.unit * (o.scale ?? 1))}px`,
    });
    input.focus();
    input.select();
    input.onkeydown = (ev) => {
      if (ev.isComposing) return;
      if (ev.key === "Escape") {
        input.value = o.text;
        input.blur();
      } else if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        input.blur();
      }
    };
    input.onblur = () => {
      input.hidden = true;
      if (input.value !== o.text) ui.text(id, input.value);
    };
  };
  function scale(factor, x = 0, y = 0) {
    if (drag) return;
    const next = Math.max(0.15, Math.min(8, zoom * factor));
    px = x + ((px - x) * next) / zoom;
    py = y + ((py - y) * next) / zoom;
    zoom = next;
    $("fit").textContent = `${Math.round(zoom * 100)}%`;
    draw();
  }
  stage.onwheel = (e) => {
    e.preventDefault();
    const b = stage.getBoundingClientRect();
    scale(
      e.deltaY < 0 ? 1.12 : 1 / 1.12,
      e.clientX - b.left - b.width / 2,
      e.clientY - b.top - b.height / 2,
    );
  };
  $("in").onclick = () => scale(1.2);
  $("out").onclick = () => scale(1 / 1.2);
  $("fit").onclick = () => {
    px = py = 0;
    zoom = 1;
    scale(1);
  };
  new ResizeObserver(draw).observe(stage);
  return {
    draw,
    boxes,
    cancel,
    center: () => ({ x: camera.x - px / z / camera.scale, y: camera.y - py / z / camera.scale }),
  };
}
