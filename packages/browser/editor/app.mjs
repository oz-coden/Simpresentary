import { prepareFormulas, prepareResources } from "@simpresentary/browser";
import { initial, move } from "@simpresentary/core";
import { appearance } from "./appearance.mjs";
import { createMotion } from "./motion.mjs";
import { createNotesEditor } from "./notes.mjs";
import { arrange, fresh, group, paste, remove, subtree, ungroup } from "./objects.mjs";
import { createStage } from "./stage.mjs";

const $ = (id) => document.getElementById(id);
let token = location.hash.slice(1);
try {
  token ||= sessionStorage.getItem("studio");
} catch {}
history.replaceState(null, "", "/");
try {
  if (token) sessionStorage.setItem("studio", token);
} catch {}
const output = document.querySelector("output");
let paused = false,
  state,
  resources,
  pos = initial(),
  origin = 0,
  busy = false,
  modified = false,
  selection = [],
  clipboard = [],
  pending = Promise.resolve();
const locks = new Set(),
  priorOpacity = new Map();
const doc = () => state?.project.definition;
const scene = () => doc().scenes[pos.scene];
const preview = () => !!(pos.step || pos.ended);
const key = (id) => `${scene().id}/${id}`;
const locked = (id) => locks.has(key(id));
const cursor = () => ({
  ...pos,
  elapsedUs:
    pos.elapsedUs + (paused || pos.ended ? 0 : Math.floor((performance.now() - origin) * 1000)),
});
const stage = createStage({
  doc,
  resources: () => resources,
  cursor,
  preview,
  tick: (p) => motion.tick(p),
  paused: () => paused,
  blocked: () => busy || !state || notes.pending,
  locked,
  selected: () => selection,
  select,
  toggle,
  commit: (d) => run(() => send(d)),
  text: (id, value) =>
    edit((_, s) => {
      s.objects.find((o) => o.id === id).text = value;
    }),
});
const selected = (s) => s.objects.filter((o) => selection.includes(o.id));
function status(message, error = false) {
  output.textContent = message;
  output.classList.toggle("error", error);
  $("problem").textContent = error ? message : "";
  if ($("preferences").open) $("prefsError").textContent = error ? message : "";
  else if ($("home").open) $("homeStatus").textContent = error ? message : "";
}
// A blur can enqueue an edit immediately before Save or Present. A failed edit
// must invalidate commands submitted against that uncommitted revision.
let generation = 0;
function run(fn, { flush = true } = {}) {
  const expected = generation;
  pending = pending.then(async () => {
    if (flush && expected !== generation) return;
    busy = true;
    $("json").readOnly = true;
    try {
      if (flush) await notes.flush();
      // A command may replace the document or move the cursor while in flight.
      $("notes").readOnly = true;
      await fn?.();
    } catch (e) {
      generation++;
      status(e.message, true);
      if (state && resources) refresh();
    } finally {
      busy = false;
      $("json").readOnly = false;
      $("notes").readOnly = false;
    }
  });
  return pending;
}
async function command(op, args = {}, target) {
  const res = await fetch("/command", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ op, version: state?.version, ...args }),
  });
  if (!res.ok) {
    const hint = {
      403: "Studio に接続できません。起動した端末の「編集 URL」を # 以降も含めて新しいタブで開いてください。",
      409: "別の処理が進行中です。少し待ってから再度操作してください。",
      413: "送信するデータが大きすぎます。",
      503: "Studio は終了中です。起動し直してください。",
    }[res.status];
    if (hint) throw Error(hint + " (HTTP " + res.status + ")");
  }
  if (op === "handout" && res.ok) {
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = (/^[a-zA-Z0-9_-]+$/.test(state.name ?? "") ? state.name : "handout") + ".html";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    status("Handout を作成しました");
    return;
  }
  const next = await res.json().catch(() => null);
  if (!next || typeof next !== "object")
    throw Error("Studio から有効な応答を取得できませんでした (HTTP " + res.status + ")");
  if (!res.ok) throw Error(next.message || "Studio の処理に失敗しました (HTTP " + res.status + ")");
  if (op === "listProjects") return next;
  if (op === "pickFile" && next.cancelled) return false;
  const reset =
    ["pickFile", "new", "open", "recover", "read"].includes(op) || (op === "edit" && !target);
  const oldScene = state && scene().id;
  state = next;
  if (reset) {
    $("script").inert = false;
    notes.reset();
    paused = false;
    pos = initial();
    selection = [];
    locks.clear();
    priorOpacity.clear();
    clipboard = [];
  } else if (target) {
    pos = {
      ...initial(),
      scene: target.scene,
      step: target.step,
      elapsedUs: target.elapsedUs ?? 0,
    };
    selection = target.ids;
  } else if (op === "undo" || op === "redo") {
    const index = doc().scenes.findIndex((s) => s.id === oldScene);
    pos = {
      ...initial(),
      scene: Math.max(index, 0),
      step:
        index >= 0 && !$("motion").hidden
          ? Math.min(pos.step, doc().scenes[index].steps.length)
          : 0,
    };
    selection = [];
  }
  if (reset || target || op === "undo" || op === "redo") origin = performance.now();
  if (!modified || op === "edit" || reset) {
    $("json").value = JSON.stringify(doc(), null, 2);
    modified = false;
  }
  $("name").textContent = (state.name ?? "未保存") + (state.dirty ? " *" : "");
  $("recovery").hidden = !state.pendingDraft;
  $("undo").disabled = !state.undo;
  $("redo").disabled = !state.redo;
  showPresentationState();
  if (op !== "stop" || !notes.pending)
    status(
      state.draftWarning ??
        (state.autosaved ? "下書き保存済み" : state.dirty || !state.name ? "未保存" : "保存済み"),
    );
  updateLauncher(op);
  if (next.presenter) window.open(next.presenter, "_blank", "noopener,noreferrer");
  if (next.packets) {
    const prepared = await prepareResources(next.project, next.packets);
    resources?.dispose();
    resources = prepared;
  } else if (resources) await prepareFormulas(doc(), resources.formulas);
  refresh();
}
function send(d, target = { scene: pos.scene, step: pos.step, ids: selection }) {
  return command("edit", { json: JSON.stringify(d) }, target);
}
function edit(fn) {
  if (!state) return;
  const index = pos.scene,
    step = pos.step,
    ids = [...selection];
  return run(async () => {
    const d = structuredClone(doc()),
      s = d.scenes[index],
      target = { scene: index, step, ids };
    const result = fn(
      d,
      s,
      target,
      s.objects.filter((o) => ids.includes(o.id)),
    );
    if (result !== false) await send(d, target);
  });
}
function select(ids) {
  selection = ids.filter((id) => !locked(id));
  renderObjects();
  properties();
  stage.draw();
}
function toggle(id) {
  select(selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id]);
}
function go(dest) {
  if (busy || notes.pending) {
    run(() => navigate(dest));
    return;
  }
  navigate(dest);
}
function navigate(dest) {
  const scene = doc().scenes[dest.scene];
  if (!scene || dest.step > scene.steps.length) return;
  paused = false;
  pos = dest;
  origin = performance.now();
  selection = [];
  stage.cancel();
  refresh();
}
function jump(index, step = 0) {
  go({ ...initial(), scene: index, step });
}
function element(parent, tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text ?? "";
  el.className = cls ?? "";
  parent.append(el);
  return el;
}
function button(parent, label, handler, disabled = false, active = false) {
  const b = element(parent, "button", label, active ? "active" : "");
  b.type = "button";
  b.title = label;
  b.onclick = handler;
  b.disabled = disabled;
  return b;
}
function actions(id, index, count, fn, first = false) {
  const nav = $(id);
  nav.replaceChildren();
  button(nav, "←", () => fn("earlier"), first || index <= 0).title = "前へ移動";
  button(nav, "→", () => fn("later"), first || index >= count - 1).title = "後へ移動";
  button(nav, "複製", () => fn("duplicate"), first);
  button(nav, "削除", () => fn("remove"), first || (id === "sceneActions" && count === 1));
}
function listChange(type, op) {
  if (op === "remove" && !confirm(`${type === "scene" ? "シーン" : "ステップ"}を削除しますか？`))
    return;
  edit((d, s, t) => {
    const isScene = type === "scene",
      list = isScene ? d.scenes : s.steps;
    let i = isScene ? t.scene : t.step - 1;
    if (op === "remove") {
      const [removed] = list.splice(i, 1);
      if (!isScene) {
        const released = new Set(
          removed.animations.filter((a) => a.cloneEveryMs).map((a) => a.target),
        );
        for (const step of s.steps) for (const a of step.animations) released.delete(a.target);
        for (const item of s.objects) if (released.has(item.id)) delete item.template;
      }
      i = Math.min(i, list.length - 1);
    } else if (op === "new" || op === "duplicate") {
      const copy =
        op === "duplicate"
          ? structuredClone(list[i])
          : isScene
            ? { objects: [], steps: [] }
            : { animations: [] };
      if (isScene) copy.id = fresh(list, "scene");
      list.splice(++i, 0, copy);
    } else {
      const [item] = list.splice(i, 1);
      i += op === "earlier" ? -1 : 1;
      list.splice(i, 0, item);
    }
    t.scene = isScene ? i : t.scene;
    t.step = isScene ? 0 : i + 1;
    t.ids = [];
  });
}
$("addScene").onclick = () => listChange("scene", "new");
$("addStep").onclick = () => listChange("step", "new");
function renderObjects() {
  const panel = $("objects");
  panel.replaceChildren();
  for (const o of [...scene().objects].reverse()) {
    if (o.parent) continue;
    const b = button(
      panel,
      (locked(o.id) ? "🔒 " : o.opacity === 0 ? "◌ " : "") + (o.text?.split("\n")[0] || o.id),
      (e) => {
        if (locked(o.id)) {
          locks.delete(key(o.id));
          renderObjects();
        }
        if (e.shiftKey) toggle(o.id);
        else select([o.id]);
      },
      preview(),
      selection.includes(o.id),
    );
    b.title = locked(o.id) ? `ロック解除 ${o.id}` : `${o.id} · ${o.kind}`;
    b.dataset.object = o.id;
  }
}
function refresh() {
  const s = scene(),
    d = doc();
  $("scenes").replaceChildren();
  $("steps").replaceChildren();
  d.scenes.forEach(
    (item, i) =>
      void button(
        $("scenes"),
        `${String(i + 1).padStart(2, "0")}　${item.id}`,
        () => jump(i),
        false,
        i === pos.scene,
      ),
  );
  actions("sceneActions", pos.scene, d.scenes.length, (op) => listChange("scene", op));
  [null, ...s.steps].forEach(
    (item, i) =>
      void button(
        $("steps"),
        i ? item.name || `Step ${i}` : "初期表示",
        () => jump(pos.scene, i),
        false,
        i === pos.step,
      ),
  );
  $("steps").querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  actions("stepActions", pos.step - 1, s.steps.length, (op) => listChange("step", op), !pos.step);
  $("position").textContent = pos.ended ? "終了" : `${s.id} / Step ${pos.step}`;
  $("editBase").hidden = !preview();
  for (const el of document.querySelectorAll("[data-add]")) el.disabled = preview();
  notes.refresh();
  $("layers").replaceChildren();
  for (const l of d.layers) {
    const label = element($("layers"), "label"),
      c = element(label, "input");
    c.type = "checkbox";
    c.checked = s.layers?.find((x) => x.id === l.id)?.visible ?? l.visible ?? true;
    label.append(` ${l.id}`);
    c.onchange = () =>
      edit((_, s) => {
        s.layers = [
          ...(s.layers ?? []).filter((x) => x.id !== l.id),
          { id: l.id, visible: c.checked },
        ];
      });
  }
  if (!d.layers.length) element($("layers"), "small", "共有レイヤーなし");
  $("assets").replaceChildren();
  for (const a of d.assets)
    button($("assets"), a.id, () => add("image", a.id), preview() || !a.mime.startsWith("image/"));
  renderObjects();
  properties();
  motion.refresh();
  stage.draw();
}
function properties() {
  const p = $("props"),
    items = selected(scene()),
    o = items[0];
  p.replaceChildren();
  function field(label, value, update, kind = "text", half = false, clearable = false) {
    const wrap = element(p, "label", label, half ? "half" : "");
    const el = element(
      wrap,
      Array.isArray(kind) ? "select" : kind === "area" ? "textarea" : "input",
    );
    if (Array.isArray(kind))
      for (const option of kind) element(el, "option", option || "標準").value = option;
    else if (kind !== "area") {
      el.type = kind;
      if (kind === "number") el.step = "any";
    }
    el.value = value ?? "";
    el.setAttribute("aria-label", label);
    el.onchange = () => {
      if (kind === "number" && !el.value && !clearable) {
        el.value = value;
        return;
      }
      const v = kind === "number" && el.value ? Number(el.value) : el.value;
      edit((d, s, t, chosen) => update(v, s, chosen[0], d, t));
    };
    if (["背景色", "塗り", "線の色", "共有の塗り", "共有の線色"].includes(label)) {
      const picker = element(p, "input");
      picker.type = "color";
      picker.value = value?.slice(0, 7) || "#162944";
      picker.setAttribute("aria-label", `${label}の選択`);
      picker.onchange = () => {
        el.value = picker.value + (value?.slice(7) ?? "");
        el.dispatchEvent(new Event("change"));
      };
      wrap.className = "color-value";
    }
    return el;
  }
  if (!o) {
    const s = scene();
    field("シーン ID", s.id, (v, s) => {
      s.id = v;
    });
    if (pos.step)
      field("ステップ名", s.steps[pos.step - 1].name, (v, s, _, _d, t) => {
        s.steps[t.step - 1].name = v;
      });
    field("背景色", s.background ?? "#ffffff", (v, s) => {
      s.background = v;
    });
    element(p, "h2", "発表カメラ");
    for (const [k, label, def] of [
      ["x", "中心 X", doc().viewport.width / 2],
      ["y", "中心 Y", doc().viewport.height / 2],
      ["scale", "倍率", 1],
    ]) {
      field(
        label,
        s.camera?.[k] ?? def,
        (v, s) => {
          s.camera = { ...s.camera, [k]: v };
        },
        "number",
        k !== "scale",
      );
    }
    element(
      p,
      "small",
      preview()
        ? "試写中。図形を編集するには初期表示に戻ります。"
        : "図形を選択して位置や見た目を編集。文字はダブルクリックで入力できます。",
    );
    return;
  }
  element(p, "b", items.length === 1 ? o.id : `${items.length} 個を選択`);
  if (items.length === 1) {
    const style = doc().styles.find((s) => s.id === o.style) ?? {};
    function prop(k, label, def, type = "number") {
      field(
        label,
        o[k] ?? style[k] ?? def,
        (v, _, item) => {
          if (v === "") delete item[k];
          else item[k] = v;
        },
        type,
        type === "number",
      );
    }
    if (o.kind === "text")
      field(
        "テキスト",
        o.text,
        (v, _, item) => {
          item.text = v;
        },
        "area",
      );
    if (!o.connection) {
      prop("x", "X", 0);
      prop("y", "Y", 0);
      if (o.width) {
        prop("width", "幅", o.width);
        prop("height", "高さ", o.height);
      }
      prop("scale", "拡大率", 1);
      prop("rotation", "回転 °", 0);
    }
    prop("opacity", "不透明度", 1);
    if (o.kind === "rect") prop("radius", "角丸", 0);
    if (o.kind === "text") {
      prop("fontSize", "文字サイズ", 40);
      prop("weight", "太さ", 400);
      prop("align", "文字揃え", "left", ["left", "center", "right"]);
      prop("fontId", "フォント", "", [
        "",
        ...doc()
          .assets.filter((a) => a.mime.startsWith("font/"))
          .map((a) => a.id),
      ]);
    }
    if (!["image", "group"].includes(o.kind)) {
      if (o.kind !== "line") prop("fill", "塗り", "#162944", "text");
      if (o.kind !== "text") {
        prop("stroke", "線の色", "", "text");
        prop("strokeWidth", "線幅", 2);
      }
    }
    if (!o.connection) prop("space", "座標系", "world", ["world", "screen"]);
    if (o.kind === "group")
      for (const child of scene().objects.filter((c) => c.parent === o.id && c.kind === "text")) {
        field(
          child.id,
          child.text,
          (v, s) => {
            s.objects.find((c) => c.id === child.id).text = v;
          },
          "area",
        );
      }
  }
  appearance({ doc: doc(), current: scene(), edit, field, button, element, p, items });
  const nav = element(p, "nav");
  for (const [label, action] of [
    ["複製", "duplicate"],
    ["前面", "front"],
    ["背面", "back"],
    ["削除", "delete"],
    ["ロック", "lock"],
  ])
    button(nav, label, () => act(action));
  if (items.length === 1) {
    button(nav, o.opacity === 0 ? "表示" : "非表示", () => act("hide"));
    if (o.kind === "group") button(nav, "グループ解除", () => act("ungroup"));
  } else {
    if (!items.some((x) => x.connection)) button(nav, "グループ化", () => act("group"));
    for (const [label, action] of [
      ["左揃え", "leftX"],
      ["上揃え", "topY"],
      ["横中央", "centerX"],
      ["縦中央", "centerY"],
      ["横等間隔", "spaceX"],
      ["縦等間隔", "spaceY"],
    ])
      if (!items.some((x) => x.connection))
        button(nav, label, () => act(action), action.startsWith("space") && items.length < 3);
  }
}
function add(kind, asset) {
  if (preview()) return;
  const center = stage.center();
  edit((_, s, t) => {
    const id = fresh(s.objects, kind),
      o = { id, kind, x: Math.round(center.x - 110), y: Math.round(center.y - 60) };
    if (kind === "text")
      Object.assign(o, { text: "テキスト", fontSize: 42, y: Math.round(center.y) });
    else if (kind === "line")
      Object.assign(o, {
        points: [
          { x: 0, y: 0 },
          { x: 220, y: 120 },
        ],
        stroke: "#5546cf",
        strokeWidth: 6,
      });
    else
      Object.assign(o, { width: 220, height: 120, ...(asset ? { asset } : { fill: "#796ae8" }) });
    s.objects.push(o);
    t.ids = [id];
  });
}
function act(action) {
  if (preview() || (!selection.length && action !== "paste")) return;
  if (action === "copy") {
    clipboard = structuredClone(subtree(scene().objects, selection));
    return;
  }
  if (action === "lock") {
    for (const id of selection) locks.add(key(id));
    select([]);
    return;
  }
  if (action === "delete") {
    const ids = new Set(subtree(scene().objects, selection).map((o) => o.id));
    if (
      scene().steps.some((s) => s.animations.some((a) => ids.has(a.target))) &&
      !confirm("対象に設定された演出も削除しますか？")
    )
      return;
  }
  edit((_, s, t, items) => {
    if (action === "paste" || action === "duplicate") {
      const source = action === "paste" ? clipboard : subtree(s.objects, t.ids);
      if (!source.length) return false;
      t.ids = paste(s.objects, source);
    } else if (action === "delete") {
      remove(s, t.ids);
      t.ids = [];
    } else if (action === "group") t.ids = group(s, items);
    else if (action === "ungroup") t.ids = ungroup(s, items[0]);
    else if (action === "hide") {
      const obj = items[0],
        id = key(obj.id);
      if (obj.opacity === 0) obj.opacity = priorOpacity.get(id) ?? 1;
      else {
        priorOpacity.set(id, obj.opacity ?? 1);
        obj.opacity = 0;
      }
    } else if (action === "front" || action === "back") {
      const rest = s.objects.filter((o) => !t.ids.includes(o.id));
      s.objects = action === "front" ? [...rest, ...items] : [...items, ...rest];
    } else arrange(items, stage.boxes, action);
  });
}
const notes = createNotesEditor({
  run,
  read: (common) => (common ? doc().commonNotes : scene().notes),
  write(common, value) {
    const d = structuredClone(doc());
    if (!common) d.scenes[pos.scene].notes = value;
    else if (value) d.commonNotes = value;
    else delete d.commonNotes;
    return send(d);
  },
});
for (const b of document.querySelectorAll("[data-add]")) b.onclick = () => add(b.dataset.add);
for (const side of ["Left", "Right"]) {
  const panel = $(side.toLowerCase());
  panel.hidden = innerWidth <= 800;
  $(`toggle${side}`).onclick = () => {
    panel.hidden = !panel.hidden;
  };
}
$("editBase").onclick = () => jump(pos.scene);
for (const op of ["back", "next"]) $(op).onclick = () => go(move(doc(), cursor(), op));
$("handout").onclick = () => {
  $("menu").open = false;
  run(async () => {
    if (modified) throw Error("JSON の変更を反映してください");
    status("Handout を作成中…");
    await command("handout", { projectHash: state.project.hash });
  });
};
$("source").onclick = () => {
  $("menu").open = false;
  run(() => $("code").showModal());
};
function closeCode() {
  if (modified && !confirm("未反映の JSON を破棄しますか？")) return;
  modified = false;
  $("json").value = JSON.stringify(doc(), null, 2);
  $("code").close();
}
$("closeCode").onclick = closeCode;
$("code").oncancel = (e) => {
  e.preventDefault();
  closeCode();
};
document.addEventListener("click", (e) => {
  if (!e.target.closest("summary")) $("menu").open = false;
});
function apply() {
  if (modified) return command("edit", { json: $("json").value }).then(() => $("code").close());
}
$("json").oninput = () => {
  modified = true;
  output.textContent = "未反映の変更があります。反映すると下書きを保存します。";
};
$("apply").onclick = () => run(apply);
// Ending a live session is independent of unsaved or invalid editor input.
$("stop").onclick = () => run(() => command("stop"), { flush: false });
for (const op of ["undo", "redo", "start", "save", "copy"])
  $(op).onclick = () =>
    run(async () => {
      await apply();
      if (op === "copy" || (op === "save" && !state.name)) {
        const name = prompt("新しいフォルダー名");
        if (name) await command("save", { name });
      } else await command(op);
    });
for (const op of ["new", "backup", "restore"])
  $(op).onclick = () =>
    run(async () => {
      if ((modified || state.dirty) && !confirm("現在の変更を破棄して開きますか？")) return;
      const name =
        op === "backup" ? prompt("作業フォルダー内の名前", state.name ?? "") : state.name;
      if (op === "backup" && !name) return;
      await command(op === "new" ? op : "recover", {
        name,
        discard: true,
        source: op === "restore" ? "draft" : "backup",
      });
    });
$("discard").onclick = () =>
  run(async () => {
    if (confirm("復旧用の下書きを削除しますか？")) await command("discardDraft");
  });
$("asset").onclick = () => $("file").click();
$("file").onchange = () =>
  run(async () => {
    const file = $("file").files[0];
    if (!file) return;
    if (file.size > 33554432) throw Error("素材の上限は32 MiBです");
    const id = prompt("素材ID");
    if (!id) return;
    await apply();
    const reader = new FileReader();
    const data = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    await command("asset", { id, data, suffix: file.name.split(".").pop().toLowerCase() });
  });
document.onkeydown = (e) => {
  if (e.isComposing || !state) return;
  if ($("waitingPick").open) {
    e.preventDefault();
    return;
  }
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === "o" &&
    !$("picker").open &&
    !$("preferences").open
  ) {
    e.preventDefault();
    e.target.blur();
    openFile();
    return;
  }
  if ($("picker").open || $("preferences").open || $("home").open) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") e.preventDefault();
    return;
  }
  const ctrl = e.ctrlKey || e.metaKey,
    k = e.key.toLowerCase();
  if (ctrl && k === "s") {
    e.preventDefault();
    if (e.target !== $("json")) e.target.blur();
    $(e.shiftKey ? "copy" : "save").click();
    return;
  }
  if (e.target.closest("input,textarea,select,dialog")) return;
  if (ctrl) {
    const action = { c: "copy", v: "paste", d: "duplicate", g: e.shiftKey ? "ungroup" : "group" }[
      k
    ];
    if (action) {
      e.preventDefault();
      if (
        (action === "group" && selection.length < 2) ||
        (action === "ungroup" && (selection.length !== 1 || selected(scene())[0]?.kind !== "group"))
      )
        return;
      act(action);
    } else if (k === "z" || k === "y") {
      e.preventDefault();
      $(k === "y" || e.shiftKey ? "redo" : "undo").click();
    } else if (k === "a" && !preview()) {
      e.preventDefault();
      select(
        scene()
          .objects.filter((o) => !o.parent)
          .map((o) => o.id),
      );
    }
  } else if (k === "delete" || k === "backspace") {
    e.preventDefault();
    act("delete");
  } else if (k === "escape") {
    stage.cancel();
    select([]);
  } else if (k.startsWith("arrow") && selection.length) {
    e.preventDefault();
    edit((_, _s, _t, items) => {
      for (const o of items) {
        if (o.connection) continue;
        const axis = ["arrowleft", "arrowright"].includes(k) ? "x" : "y";
        o[axis] =
          (o[axis] ?? 0) + (["arrowleft", "arrowup"].includes(k) ? -1 : 1) * (e.shiftKey ? 10 : 1);
      }
    });
  }
};
window.onbeforeunload = (e) => {
  if (modified || state?.dirty || busy || notes.pending || !$("inline").hidden) {
    e.preventDefault();
    e.returnValue = true;
  }
};

function home() {
  $("folder").textContent = state.folder;
  $("recent").replaceChildren();
  if (!state.recent.length)
    element($("recent"), "p", "ここに開いた資料や保存した資料が表示されます。");
  for (const name of state.recent) button($("recent"), name, () => openRecent(name));
  $("homeStatus").textContent = state.pendingDraft
    ? "復旧できる下書きがあります。「編集画面へ」から確認してください。"
    : "";
  $("home").showModal();
}
function openRecent(name) {
  run(async () => {
    if ((modified || state.dirty) && !confirm("現在の変更を破棄して開きますか？")) return;
    await command("open", { name, discard: true });
    $("home").close();
  });
}
function updateLauncher(op) {
  $("listOpen").hidden = $("nativeOpen").hidden = !state.nativePicker;
  $("homeButton").hidden = !state.folder;
  $("remoteButton").hidden = !state.remote;
  if (state.remote) {
    const r = state.remote;
    $("remoteButton").textContent = r.invalid
      ? "Remote 要確認"
      : r.origin
        ? "Remote 設定済み"
        : "Remote 設定";
    if (r.invalid) status("Relay 設定が無効です。PC 単独で使用できます。", true);
  }
  if (op === "read" && state.home) home();
}
let statusTimer, checking;
function showPresentationState() {
  clearTimeout(statusTimer);
  $("stop").disabled = !state.liveHash;
  $("start").disabled = !!state.liveHash;
  if (state.liveHash && !document.hidden) statusTimer = setTimeout(checkPresentation, 1500);
}
async function checkPresentation() {
  if (!state?.liveHash || document.hidden || checking === state) return;
  const expected = state;
  checking = expected;
  clearTimeout(statusTimer);
  try {
    const res = await fetch("/presentation", {
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok && (await res.json()).presenting === false && state === expected) {
      state.liveHash = undefined;
      if ($("preferences").open) preferences();
    }
  } catch {
    // A failed status read does not imply the session has ended.
  } finally {
    if (checking === expected) checking = undefined;
    if (state === expected) showPresentationState();
  }
}
document.addEventListener("visibilitychange", checkPresentation);
window.addEventListener("focus", checkPresentation);
function preferences() {
  const r = state.remote;
  const disabled = r.source !== "device" || !!state.liveHash;
  $("origin").value = r.origin ?? "";
  $("secret").value = "";
  $("remoteStatus").textContent =
    r.source === "offline"
      ? "PC 単独モードです。設定を変更するには --offline を外して再起動してください。"
      : r.source === "environment"
        ? "環境変数を使用中です。端末設定を使うには両方の環境変数を解除して再起動してください。"
        : state.liveHash
          ? "変更するには発表を終了してください。"
          : r.origin
            ? "登録済みです。変更時は接続先と登録鍵を両方入力してください。"
            : "スマートフォンで操作する場合だけ設定します。";
  $("prefsError").textContent = r.invalid ? "設定を読み込めません。PC 単独で動作します。" : "";
  $("storage").textContent =
    r.storage === "dpapi"
      ? "この Windows ユーザーの DPAPI で暗号化します。資料には含まれません。"
      : "このユーザーだけが読み書きできる設定ファイルに平文で保存します（権限 600）。資料には含まれません。";
  for (const id of ["origin", "secret", "setRelay", "clearRelay"]) $(id).disabled = disabled;
  $("clearRelay").disabled = disabled || (!r.origin && !r.invalid);
  if (!$("preferences").open) $("preferences").showModal();
}
$("homeButton").onclick = home;
$("resume").onclick = () => $("home").close();
$("blank").onclick = () => {
  if (!state.name && !state.dirty && !modified) {
    $("home").close();
    return;
  }
  $("home").close();
  $("new").click();
};
$("example").onclick = () =>
  run(async () => {
    if ((modified || state.dirty) && !confirm("現在の変更を破棄してサンプルを開きますか？")) return;
    await command("new", { example: true, discard: true });
    $("home").close();
  });
function pickProject() {
  const picker = $("picker"),
    list = $("pickList"),
    filter = $("pickFilter"),
    info = $("pickStatus");
  if (!picker.open) {
    filter.value = "";
    picker.showModal();
  }
  filter.focus();
  list.replaceChildren();
  filter.oninput = null;
  info.textContent = "資料を探しています…";
  run(async () => {
    try {
      const { folder, projects } = await command("listProjects");
      $("pickFolder").textContent = folder;
      filter.oninput = () => {
        list.replaceChildren();
        const matches = projects.filter((name) =>
          name.toLowerCase().includes(filter.value.trim().toLowerCase()),
        );
        info.textContent = !projects.length
          ? "この場所に資料がありません。ZIP を展開して、project.simpresentary.json が入ったフォルダーをここに置いてください。"
          : matches.length
            ? ""
            : "一致する資料がありません。";
        for (const name of matches)
          button(list, name, () => {
            picker.close();
            openRecent(name);
          });
      };
      filter.oninput();
    } catch (err) {
      info.textContent = err.message;
    }
  });
}
$("cancelPick").onclick = () => $("picker").close();
function openFile() {
  if (!state.nativePicker) return pickProject();
  if ($("waitingPick").open) return;
  $("waitingPick").showModal();
  // A rejected blur edit can invalidate the queued command before its callback runs.
  run(async () => {
    if (
      (modified || state.dirty) &&
      !confirm("別の資料を開くと現在の未保存の変更が失われます。続けますか？")
    )
      return;
    if ((await command("pickFile", { discard: true })) !== false) $("home").close();
  }).finally(() => $("waitingPick").close());
}
$("waitingPick").oncancel = (e) => e.preventDefault();
$("nativeOpen").onclick = $("open").onclick = openFile;
$("browse").onclick = $("listOpen").onclick = $("reloadPick").onclick = pickProject;
$("setup").onclick = $("remoteButton").onclick = preferences;
$("closePrefs").onclick = () => $("preferences").close();
$("preferences").onclose = () => {
  $("secret").value = "";
};
for (const op of ["setRelay", "clearRelay"])
  $(op).onclick = () => {
    if (busy) return;
    if (op === "clearRelay" && !confirm("この端末から接続先と登録鍵を削除しますか？")) return;
    const args =
      op === "setRelay"
        ? { origin: $("origin").value.trim(), secret: $("secret").value.trim() }
        : {};
    $("secret").value = "";
    run(async () => {
      await command(op, args);
      $("preferences").close();
      const message =
        op === "setRelay"
          ? "接続設定を保存しました。次回の発表から使用します。"
          : "接続設定を削除しました。";
      status(message);
    });
  };
const motion = createMotion({
  doc,
  scene,
  cursor,
  edit,
  paused: () => paused,
  seek(ms, play = false) {
    pos = { ...pos, elapsedUs: ms * 1000, ended: false };
    paused = !play;
    origin = performance.now();
    stage.draw();
  },
});
function startStudio() {
  run(async () => {
    try {
      await command("read");
    } catch (error) {
      $("startupMessage").textContent = error.message;
      $("startup").showModal();
      throw error;
    }
  });
}
$("retryStudio").onclick = () => {
  $("startup").close();
  startStudio();
};
window.addEventListener("hashchange", () => {
  if (!state && /^#[a-f0-9]{64}$/.test(location.hash)) location.reload();
});
startStudio();
