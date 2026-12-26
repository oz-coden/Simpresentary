import { prepareFormulas, prepareResources } from "@simpresentary/browser";
import { initial, move } from "@simpresentary/core";
import { difference } from "../../project/edits.mjs";
import { commandQueue, request } from "./commands.mjs";
import { $ } from "./dom.mjs";
import { fileControls } from "./files.mjs";
import { launcher } from "./launcher.mjs";
import { createMotion } from "./motion.mjs";
import { navigation } from "./navigation.mjs";
import { createNotesEditor } from "./notes.mjs";
import { arrange, fresh, group, paste, remove, subtree, ungroup } from "./objects.mjs";
import { presentationControls } from "./presentation.mjs";
import { renderProperties } from "./properties.mjs";
import { bindShortcuts } from "./shortcuts.mjs";
import { createStage } from "./stage.mjs";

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
  selection = [],
  clipboard = [];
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
const run = commandQueue({
  flushNotes: () => notes.flush(),
  lock(working, changing) {
    busy = working;
    $("json").readOnly = working;
    $("notes").readOnly = changing;
  },
  onError(e) {
    status(e.message, true);
    if (state && resources) {
      panels.invalidate();
      refresh();
    }
  },
});
async function command(op, args = {}, target) {
  const next = await request(token, state, op, args, status);
  if (op === "listProjects" || op === "handout" || next === false) return next;
  const previous = doc();
  const reset =
    ["pickFile", "new", "open", "recover", "read"].includes(op) ||
    (op === "edit" && args.json !== undefined);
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
  files.committed(op === "edit" || reset, previous !== doc());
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
  if (!reset && !next.packets && !target && op !== "undo" && op !== "redo") {
    if (previous === doc()) return;
    if (op === "edit") {
      notes.refresh();
      return;
    }
  }
  if (next.packets) {
    const prepared = await prepareResources(next.project, next.packets);
    resources?.dispose();
    resources = prepared;
  } else if (resources) await prepareFormulas(doc(), resources.formulas);
  refresh();
}
function send(d, target = { scene: pos.scene, step: pos.step, ids: selection }) {
  return command("edit", { change: difference(doc(), d) ?? {} }, target);
}
function edit(fn, { allScenes = false } = {}) {
  if (!state) return;
  const index = pos.scene,
    step = pos.step,
    ids = [...selection];
  return run(async () => {
    const source = doc();
    const d = allScenes
      ? structuredClone(source)
      : {
          ...source,
          scenes: source.scenes.slice(),
          styles: structuredClone(source.styles),
        };
    if (!allScenes) d.scenes[index] = structuredClone(source.scenes[index]);
    const s = d.scenes[index],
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
const panels = navigation({
  edit,
  jump,
  select,
  toggle,
  locked,
  unlock: (id) => locks.delete(key(id)),
  add,
});
function renderObjects() {
  panels.objects(scene(), selection, preview());
}
function properties() {
  renderProperties({ doc, scene, pos, edit, preview, act, items: selected(scene()) });
}
function refresh() {
  panels.refresh(doc(), pos, preview());
  notes.refresh();
  renderObjects();
  properties();
  motion.refresh();
  stage.draw();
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
  if (action === "group" && selection.length < 2) return;
  if (action === "ungroup" && (selection.length !== 1 || selected(scene())[0]?.kind !== "group"))
    return;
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
    const delta = common
      ? difference(doc().commonNotes, value || undefined)
      : difference(scene().notes, value);
    if (delta === undefined) return;
    const change = common ? { commonNotes: delta } : { scenes: { [pos.scene]: { notes: delta } } };
    return command("edit", { change });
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
const files = fileControls({ current: () => state, run, command, status });
window.onbeforeunload = (e) => {
  if (files.modified || state?.dirty || busy || notes.pending || !$("inline").hidden) {
    e.preventDefault();
    e.returnValue = true;
  }
};

const { openFile, updateLauncher } = launcher({
  current: () => state,
  modified: () => files.modified,
  run,
  command,
  status,
});
bindShortcuts({
  ready: () => !!state,
  openFile,
  scene,
  act,
  preview,
  select,
  cancel: stage.cancel,
  hasSelection: () => selection.length > 0,
  edit,
});
const showPresentationState = presentationControls({
  apply: files.apply,
  current: () => state,
  token,
  busy: () => busy,
  run,
  command,
  status,
});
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
