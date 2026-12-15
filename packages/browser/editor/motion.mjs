import { schedule, trackValues } from "@simpresentary/core";

function node(parent, tag, text) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}
function button(parent, title, click) {
  const b = node(parent, "button", title);
  b.type = "button";
  b.onclick = click;
  return b;
}
function field(parent, title, value, change, options) {
  const row = node(parent, "label", title);
  const el = node(row, options ? "select" : "input");
  if (options) for (const [v, label] of options) node(el, "option", label).value = v;
  else if (typeof value === "number") {
    el.type = "number";
    el.step = "any";
  }
  el.value = value;
  el.onchange = () => {
    if (el.value === "") el.value = value;
    else change(el.type === "number" ? el.valueAsNumber : el.value);
  };
  return el;
}
const choices = (values) => values.map((v) => [v, v]);
const labels = { x: "X", y: "Y", rotation: "回転 °", opacity: "不透明度", scale: "倍率" };
function preset(kind, o, viewport) {
  const x = o?.x ?? viewport.width / 2,
    y = o?.y ?? viewport.height / 2;
  if (kind === "clone" || kind === "path") {
    return {
      path: [
        { x, y },
        { x: x + 240, y },
      ],
      durationMs: 2000,
      ...(kind === "clone" ? { repeat: "forever", cloneEveryMs: 400 } : {}),
    };
  }
  const to = {
    move: { x: x + 200, y },
    rotate: { rotation: (o?.rotation ?? 0) + 360 },
    fade: { opacity: 0 },
    zoom: { scale: (o?.scale ?? 1) * 1.5 },
    camera: { x, y, scale: o?.scale ?? 1 },
  };
  return { to: to[kind], durationMs: 600 };
}
function insertKey(a, tr, atMs) {
  const values = trackValues(tr, atMs * 1000);
  const key = { atMs, to: Object.fromEntries(Object.keys(a.to).map((k) => [k, values[k]])) };
  a.keyframes ??= [];
  a.keyframes.push(key);
  a.keyframes.sort((a, b) => a.atMs - b.atMs);
  return key;
}
export function createMotion({ doc, scene, cursor, edit, seek, paused }) {
  const panel = document.querySelector("#motion"),
    props = document.querySelector("#motionProps"),
    toggle = document.querySelector("#motionToggle");
  let open = false,
    index = 0,
    auto = false,
    range,
    clock,
    where;
  const now = () => Math.round(cursor().elapsedUs / 1000);
  function tick(p) {
    if (panel.hidden || !range) return;
    const time = Math.round(p.elapsedUs / 1000);
    range.value = time;
    if (document.activeElement !== clock) clock.value = time;
  }
  toggle.onclick = () => {
    open = !open;
    seek(0, !open);
    refresh();
  };
  function refresh() {
    const p = cursor(),
      s = scene(),
      active = p.step && !p.ended;
    toggle.disabled = !active;
    const show = open && active;
    toggle.setAttribute("aria-pressed", String(!!show));
    panel.hidden = props.hidden = !show;
    document.querySelector("#script").hidden = document.querySelector("#props").hidden = !!show;
    if (!show) return;
    const location = `${s.id}/${p.step}`;
    if (where !== location) {
      index = 0;
      where = location;
    }
    const plan = schedule(s, doc().viewport)[p.step - 1],
      tracks = plan.tracks;
    index = Math.max(0, Math.min(index, tracks.length - 1));
    const tr = tracks[index],
      a = tr?.animation;
    const span = tracks.reduce(
      (n, t) => Math.max(n, (Number.isFinite(t.end) ? t.end : t.start + t.duration * 2) / 1000),
      1000,
    );
    const top = props.scrollTop,
      scroll = panel.scrollTop;
    props.replaceChildren();
    panel.replaceChildren();
    function jump(ms, play = false) {
      seek(ms, play);
      refresh();
    }
    const bar = node(panel, "nav");
    button(bar, "↺", () => jump(0, true));
    button(bar, paused() ? "再生" : "停止", () => jump(now(), paused()));
    range = node(bar, "input");
    range.type = "range";
    range.max = span;
    range.setAttribute("aria-label", "再生位置");
    range.oninput = () => seek(Number(range.value));
    range.onchange = () => refresh();
    clock = node(bar, "input");
    clock.type = "number";
    clock.min = 0;
    clock.max = span;
    clock.setAttribute("aria-label", "時刻 ms");
    clock.onchange = () => jump(Math.max(0, Math.min(span, Math.round(Number(clock.value)))));
    node(bar, "small", `ms / ${span}`);
    tick(cursor());
    if (!tracks.length) node(panel, "small", "右の設定から演出を追加できます。");
    tracks.forEach((t, i) => {
      const b = button(panel, "", () => {
        index = i;
        jump(t.start / 1000);
        props.scrollTop = 0;
      });
      b.className = i === index ? "lane active" : "lane";
      const m = t.animation;
      node(b, "span", `${i + 1} · ${m.target}${m.repeat === "forever" ? " ∞" : ""}`);
      const line = node(b, "i"),
        width = Math.min(span * 1000, t.end) - t.start;
      line.style.marginLeft = `${t.start / (span * 10)}%`;
      line.style.width = `${Math.max(0.5, width / (span * 10))}%`;
      for (const k of m.keyframes ?? [])
        node(line, "b").style.left = `${(k.atMs * 100000) / width}%`;
    });
    function update(fn, ms = now()) {
      const selected = index;
      seek(ms);
      return edit((_d, sc, t) => {
        t.elapsedUs = ms * 1000;
        const list = sc.steps[t.step - 1].animations;
        fn(list[selected], sc, list);
      });
    }
    const targets = [["camera", "カメラ"], ...s.objects.map((o) => [o.id, o.name || o.id])];
    const target = field(
      props,
      "対象",
      a?.target ?? s.objects[0]?.id ?? "camera",
      options,
      targets,
    );
    const kind = node(props, "select");
    kind.setAttribute("aria-label", "演出の種類");
    function options() {
      kind.replaceChildren();
      const o = s.objects.find((x) => x.id === target.value);
      const modes = !o
        ? [["camera", "カメラ移動"]]
        : o.connection
          ? [["fade", "フェード"]]
          : o.template
            ? []
            : [
                ["move", "移動"],
                ["rotate", "回転"],
                ["zoom", "拡大縮小"],
                ["fade", "フェード"],
                ["path", "経路"],
              ];
      if (
        o &&
        !o.parent &&
        !o.connection &&
        !s.objects.some((x) => x.connection?.from === o.id || x.connection?.to === o.id) &&
        (o.template || !s.steps.some((step) => step.animations.some((m) => m.target === o.id)))
      )
        modes.push(["clone", "クローン経路"]);
      for (const [v, label] of modes) node(kind, "option", label).value = v;
    }
    options();
    button(props, "＋ 演出", () => {
      const id = target.value,
        mode = kind.value;
      const last = tracks.at(-1),
        start = !last ? "click" : Number.isFinite(last.end) ? "after" : "with";
      update(
        (_, sc, list) => {
          const o = sc.objects.find((x) => x.id === id);
          if (mode === "clone") o.template = true;
          index = list.length;
          list.push({ target: id, start, ...preset(mode, o ?? sc.camera, doc().viewport) });
        },
        last ? (start === "after" ? last.end : last.start) / 1000 : 0,
      );
    });
    if (!a) return;
    node(props, "h3", `${index + 1} · ${a.target}`);
    button(props, "演出を削除", () =>
      update((m, sc, list) => {
        list.splice(index, 1);
        if (list.length) list[0].start = "click";
        if (
          m.cloneEveryMs &&
          !sc.steps.some((step) => step.animations.some((x) => x.target === m.target))
        )
          delete sc.objects.find((o) => o.id === m.target).template;
      }, 0),
    );
    if (index)
      field(
        props,
        "開始",
        a.start,
        (v) =>
          update((m) => {
            m.start = v;
          }),
        [
          ["with", "直前と同時"],
          ["after", "直前の終了後"],
        ],
      );
    else node(props, "small", "クリックで開始");
    const number = (title, k, v) =>
      field(props, title, v, (x) =>
        update((m) => {
          m[k] = x;
        }),
      );
    number("遅延 ms", "delayMs", a.delayMs ?? 0);
    number("長さ ms", "durationMs", a.durationMs);
    field(
      props,
      "反復",
      a.repeat === "forever" ? "forever" : "finite",
      (v) =>
        update((m) => {
          m.repeat = v === "finite" ? 1 : v;
        }),
      [
        ["finite", "回数指定"],
        ["forever", "無限"],
      ],
    );
    if (a.repeat !== "forever") number("回数", "repeat", a.repeat ?? 1);
    if (a.cloneEveryMs) number("生成間隔 ms", "cloneEveryMs", a.cloneEveryMs);
    field(
      props,
      "補間",
      Array.isArray(a.easing) ? "custom" : (a.easing ?? "linear"),
      (v) =>
        update((m) => {
          m.easing = v === "custom" ? [0.25, 0.1, 0.25, 1] : v;
        }),
      choices(["linear", "hold", "ease-in", "ease-out", "ease-in-out", "custom"]),
    );
    if (Array.isArray(a.easing))
      a.easing.forEach((n, i) => {
        field(props, ["X1", "Y1", "X2", "Y2"][i], n, (v) =>
          update((m) => {
            m.easing[i] = v;
          }),
        );
      });
    if (a.path) {
      node(props, "h3", "経路");
      a.path.forEach((pt, i) => {
        for (const k of ["x", "y"])
          field(props, `${i + 1} · ${labels[k]}`, pt[k], (v) =>
            update((m) => {
              m.path[i][k] = v;
            }),
          );
        button(props, "＋ 経由点", () =>
          update((m) => {
            const next = m.path[i + 1] ?? { x: pt.x + 200, y: pt.y };
            m.path.splice(i + 1, 0, { x: (pt.x + next.x) / 2, y: (pt.y + next.y) / 2 });
          }),
        );
        if (a.path.length > 2)
          button(props, "削除", () =>
            update((m) => {
              m.path.splice(i, 1);
            }),
          );
      });
    }
    if (a.to && Object.keys(a.to).length) {
      const start = tr.start / 1000,
        local = now() - start,
        keys = a.keyframes ?? [];
      const current = paused() && keys.find((k) => k.atMs === local);
      const inside = paused() && local > 0 && local < a.durationMs;
      node(props, "h3", "キーフレーム");
      for (const k of keys) button(props, `◆ ${k.atMs}`, () => jump(start + k.atMs));
      button(props, "終点", () => jump(start + a.durationMs));
      field(
        props,
        "自動キー",
        auto ? "on" : "off",
        (v) => {
          auto = v === "on";
          refresh();
        },
        [
          ["off", "オフ"],
          ["on", "オン"],
        ],
      );
      if (current)
        button(props, "キーを削除", () =>
          update((m) => {
            m.keyframes.splice(keys.indexOf(current), 1);
          }),
        );
      else if (inside) button(props, "＋ キー", () => update((m) => insertKey(m, tr, local)));
      const keyed = current || (auto && inside);
      node(props, "h3", keyed ? `${local} ms の値` : "終点の値");
      const values = keyed ? trackValues(tr, local * 1000) : a.to;
      for (const k of Object.keys(a.to))
        field(props, labels[k], values[k], (v) =>
          update(
            (m) => {
              const dest = current
                ? m.keyframes[keys.indexOf(current)]
                : keyed
                  ? insertKey(m, tr, local)
                  : m;
              dest.to[k] = v;
            },
            keyed ? start + local : start + a.durationMs,
          ),
        );
    }
    if (a.target === "camera" && !a.path) {
      node(props, "h3", "名前付き視点");
      button(props, "終点を登録", () => {
        const name = prompt("視点名")?.trim();
        if (name)
          update((_, sc) => {
            const { x, y, scale } = { ...tr.from, ...a.to };
            sc.views ??= [];
            sc.views.push({ name, x, y, scale });
          });
      });
      for (const [i, { name, ...pose }] of (s.views ?? []).entries()) {
        button(props, name, () =>
          update(
            (m) => {
              m.to = pose;
              for (const k of m.keyframes ?? [])
                k.to = { x: tr.from.x, y: tr.from.y, scale: tr.from.scale, ...k.to };
            },
            tr.start / 1000 + a.durationMs,
          ),
        );
        button(props, "削除", () =>
          update((_, sc) => {
            sc.views.splice(i, 1);
          }),
        );
      }
    }
    props.scrollTop = top;
    panel.scrollTop = scroll;
  }
  return { refresh, tick };
}
