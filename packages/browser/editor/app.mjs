import { drawFrame, prepareResources } from "@simpresentary/browser";
import { frameAt, initial, move } from "@simpresentary/core";

const $ = (id) => document.getElementById(id);
const token = location.hash.slice(1) || sessionStorage.getItem("studio");
history.replaceState(null, "", "/");
sessionStorage.setItem("studio", token);
const output = document.querySelector("output"),
  canvas = document.querySelector("canvas");
let state,
  resources,
  pos = initial(),
  origin = 0,
  busy = false,
  modified = false,
  frame;
function cursor() {
  return {
    ...pos,
    elapsedUs: pos.elapsedUs + (pos.ended ? 0 : Math.floor((performance.now() - origin) * 1000)),
  };
}
function paint() {
  const d = state.project.definition,
    p = cursor();
  drawFrame(canvas, frameAt(d, p, p.elapsedUs), resources, { ...d.viewport, dpr: 1 });
  $("position").textContent = p.ended ? "終了" : `${d.scenes[p.scene].id} / Step ${p.step}`;
  const notes = d.scenes[p.scene].notes ?? "";
  if ($("notes").textContent !== notes) $("notes").textContent = notes;
  frame = requestAnimationFrame(paint);
}
async function command(op, args = {}) {
  const res = await fetch("/command", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ op, version: state?.version, ...args }),
  });
  const next = await res.json();
  if (!res.ok) throw Error(next.message);
  const reset = state?.project.hash !== next.project.hash;
  state = next;
  if (reset || op === "edit" || ["new", "recover", "open"].includes(op)) {
    $("json").value = JSON.stringify(state.project.definition, null, 2);
    modified = false;
    pos = initial();
    origin = performance.now();
  }
  $("name").textContent = (state.name ?? "未保存") + (state.dirty ? " *" : "");
  $("recovery").hidden = !state.pendingDraft;
  $("undo").disabled = !state.undo;
  $("redo").disabled = !state.redo;
  $("stop").disabled = !state.liveHash;
  $("start").disabled = !!state.liveHash;
  output.textContent =
    state.draftWarning ??
    (state.autosaved ? "下書き保存済み" : state.dirty ? "未保存" : "保存済み");
  if (next.presenter) window.open(next.presenter, "_blank", "noopener,noreferrer");
  cancelAnimationFrame(frame);
  if (next.packets) {
    resources?.dispose();
    resources = await prepareResources(state.project, next.packets);
  }
  paint();
}
async function run(fn) {
  if (busy) return;
  busy = true;
  $("json").readOnly = true;
  try {
    await fn();
  } catch (e) {
    output.textContent = e.message;
  } finally {
    busy = false;
    $("json").readOnly = false;
  }
}
function apply() {
  if (modified) return command("edit", { json: $("json").value });
}
$("json").oninput = () => {
  modified = true;
  output.textContent = "未反映の変更があります。反映すると下書きを保存します。";
};
$("apply").onclick = () => run(apply);
for (const op of ["undo", "redo", "stop", "start", "save", "copy"])
  $(op).onclick = () =>
    run(async () => {
      if (op !== "stop") await apply();
      if (op === "copy" || (op === "save" && !state.name)) {
        const name = prompt("新しいフォルダー名");
        if (name) await command("save", { name });
      } else await command(op);
    });
for (const op of ["open", "new", "backup", "restore"])
  $(op).onclick = () =>
    run(async () => {
      if ((modified || state.dirty) && !confirm("現在の変更を破棄して開きますか？")) return;
      const name = ["open", "backup"].includes(op)
        ? prompt("作業フォルダー内の名前", state.name ?? "")
        : state.name;
      if (["open", "backup"].includes(op) && !name) return;
      await command(["open", "new"].includes(op) ? op : "recover", {
        name,
        discard: true,
        source: op === "restore" ? "draft" : "backup",
      });
    });
$("discard").onclick = () =>
  run(async () => {
    if (confirm("復旧用の下書きを削除しますか？")) await command("discardDraft");
  });
for (const op of ["back", "next"])
  $(op).onclick = () => {
    pos = move(state.project.definition, cursor(), op);
    origin = performance.now();
  };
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
  if ((e.ctrlKey || e.metaKey) && e.key === "s") {
    e.preventDefault();
    $("save").click();
  }
};
window.onbeforeunload = (e) => {
  if (modified || state?.dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
};
run(() => command("read"));
