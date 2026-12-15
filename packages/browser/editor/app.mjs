import { drafts } from "./drafts.mjs";
import { graph, notes, sequence } from "./graph.mjs";
import { animation } from "./motion.mjs";
import { assets, copy, group, outline, paste, properties, remove, toolbar } from "./objects.mjs";
import { first, preview, visuals } from "./preview.mjs";
import { roots, stage } from "./stage.mjs";
import {
  $,
  act,
  button,
  dialog,
  el,
  error,
  field,
  heading,
  hint,
  json,
  op,
  read,
  row,
} from "./ui.mjs";

if (location.hash) {
  sessionStorage.studio = location.hash.slice(1);
  history.replaceState(null, "", "/");
}
const ctx = {
  sel: [],
  panel: "属性",
  route: first(),
  mode: "Instant",
  diagnostics: [],
  render,
  send,
  get def() {
    return this.project.definition;
  },
  get state() {
    return this.def.states.find((s) => s.id === this.stateId);
  },
  patch(operations) {
    return send("patch", { patch: { operations, baseHash: this.project.hash } });
  },
  select(ids) {
    this.sel = ids;
    this.motion = null;
    this.track = 0;
    this.tab("属性");
  },
  toggle(id) {
    this.select(this.sel.includes(id) ? this.sel.filter((v) => v !== id) : [...this.sel, id]);
  },
  tab(label) {
    this.panel = label;
    $("#panel").scrollTop = 0;
    render();
  },
};
ctx.stage = stage(ctx);
const edits = drafts(ctx);
let dirty = false,
  liveHash;
function render() {
  if (!ctx.project || !edits.beforeRender()) return;
  const active = document.activeElement;
  const focus = active?.draftKey;
  const start = active?.selectionStart,
    end = active?.selectionEnd;
  if (!ctx.state) ctx.stateId = ctx.def.entryStateId;
  ctx.sel = ctx.sel.filter((id) => ctx.def.objects.some((o) => o.id === id));
  $("#preview").textContent = ctx.preview ? "← 編集に戻る" : "▷ プレビュー";
  $("#undo").disabled = !!ctx.preview || !ctx.undo;
  $("#redo").disabled = !!ctx.preview || !ctx.redo;
  $("#patch").disabled = !!ctx.preview;
  $("#status").textContent = ctx.preview
    ? "実行中 · 読み取り専用"
    : "定義  /  " +
      ctx.def.logicalViewport.width +
      " × " +
      ctx.def.logicalViewport.height +
      "   ·   " +
      (ctx.sel.join(", ") || "Shift で複数選択");
  if (liveHash) $("#status").textContent += "  •  発表固定 " + liveHash.slice(0, 12);
  if (ctx.preview) ctx.preview.render();
  else {
    toolbar(ctx);
    outline(ctx);
    sequence(ctx);
    notes(ctx);
    const tabs = { 属性: properties, 動き: animation, 進行: graph, 素材: assets };
    $("#tabs").replaceChildren(
      ...Object.keys(tabs).map((k) => button(k, () => ctx.tab(k), k === ctx.panel ? "active" : "")),
    );
    const panel = $("#panel"),
      scroll = panel.scrollTop;
    panel.replaceChildren();
    tabs[ctx.panel](ctx, panel);
    if (ctx.panel === "動き") visuals(ctx, panel);
    panel.scrollTop = scroll;
  }
  edits.bindAll();
  if (focus && document.activeElement === document.body) {
    const replacement = edits.replacement(focus);
    replacement?.focus({ preventScroll: true });
    if (replacement && start != null) replacement.setSelectionRange(start, end);
  }
  ctx.stage.draw();
}
function leave() {
  ctx.preview?.dispose();
  ctx.preview = null;
}
let pending;
function send(op, data = {}, query = false) {
  if (pending) throw Error("処理中です。完了後にもう一度操作してください");
  if (edits.dirty && !edits.applying && op !== "stop")
    throw Error("未確定の下書きを確認してください");
  pending = request(op, data, query).finally(() => {
    pending = null;
  });
  return pending;
}
async function settled() {
  await edits.settle();
  if (pending) await pending;
  await edits.settle();
}
async function request(op, data, query) {
  const draft = edits.applying;
  const version = ctx.version;
  if (ctx.busy) throw Error("処理中です。完了後にもう一度操作してください");
  ctx.busy = true;
  document.body.dataset.busy = "true";
  $("#error").hidden = true;

  try {
    const response = await fetch("/command", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + sessionStorage.studio,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ...data, version: ctx.version, op }),
    });
    if (response.status === 403) throw Error("起動時の本人用 URL を使用してください");
    if (response.status === 409)
      throw Error("別の操作を処理中です。完了後に入力を確認してください");
    const result = await response.json();
    if (!response.ok)
      throw Error(
        result.code +
          " · " +
          result.message +
          " " +
          (result.diagnostics?.[0]?.objectId ?? "") +
          " " +
          (result.outputs?.join(", ") ?? ""),
      );
    if (query) return result;
    if (op !== "read" && result.version !== version + 1)
      throw Error("応答の版が一致しません。再読込してください");
    edits.acknowledge(draft);
    if (["open", "new", "read", "recover"].includes(op)) {
      leave();
      $("#save").textContent = "保存";
      ctx.clip = null;
      ctx.sel = [];
      ctx.stateId = null;
      ctx.motion = null;
      ctx.template = null;
      ctx.panel = "属性";
      ctx.route = first();
      ctx.stage.reset();
    }
    ctx.version = result.version;
    ctx.project = result.project;
    ctx.undo = result.undo;
    ctx.redo = result.redo;
    ctx.name = result.name;
    ctx.pendingDraft = result.pendingDraft;
    ctx.draftWarning = result.draftWarning;
    $("#recover").textContent = result.draftWarning
      ? "自動保存エラー · 復旧"
      : result.pendingDraft
        ? "下書きあり · 復旧"
        : "復旧";
    $("#recover").classList.toggle("active", !!result.pendingDraft || !!result.draftWarning);
    dirty = result.dirty;
    liveHash = result.liveHash;
    if (!liveHash) clearPresenter();
    $("#file").textContent = result.name ?? ctx.def.projectId;
    $("#dirty").textContent = dirty
      ? result.autosaved
        ? "● 未保存（下書きあり）"
        : "● 未保存"
      : "保存済み";
    $("#hash").textContent = ctx.project.hash.slice(0, 12);
    $("#hash").title = ctx.project.hash;
    $("#live").textContent = liveHash ? "発表を終了" : "発表する";
    if (result.packets) {
      ctx.ready = false;
      try {
        await ctx.stage.prepare(result.packets);
        ctx.ready = true;
      } catch (e) {
        $("#error").hidden = false;
        $("#error").textContent =
          "素材を読み込めません。元に戻すか別の版を開いてください。" + e.message;
      }
    }
    render();
    return result;
  } finally {
    ctx.busy = false;
    document.body.dataset.busy = "false";
  }
}
const discard = () => !dirty || confirm("未保存の変更と編集履歴を破棄しますか？");
function saveAs() {
  const name = field("新しいフォルダー名", ctx.name ? ctx.name + "-copy" : ctx.def.projectId);
  return dialog(
    "名前を付けて保存",
    [
      name,
      hint("作業フォルダー内に新しいフォルダーを作成します。以後の保存先はこのコピーになります。"),
    ],
    () => send("save", { name: read(name) }),
    "保存",
  );
}
$("#recover").onclick = () => {
  const name = field("復旧元のフォルダー名", ctx.name ?? "");
  const source = field("復旧元", "自動保存の下書き", undefined, {
    choices: ["自動保存の下書き", "直前のバックアップ"],
  });
  const items = [
    source,
    name,
    hint(
      "初回保存前の下書きはフォルダー名を空欄にします。復旧した内容は保存するまで元のファイルに反映されません。",
    ),
  ];
  if (ctx.draftWarning) items.push(hint(ctx.draftWarning));
  if (ctx.pendingDraft)
    items.push(
      hint("前回の下書きを復旧または破棄するまで、自動保存を停止しています。"),
      button("前回の下書きを破棄", async () => {
        if (!confirm("前回の下書きを削除しますか？")) return;
        await send("discardDraft");
        $("dialog").close();
      }),
    );
  dialog(
    "プロジェクトを復旧",
    items,
    () => {
      if (discard())
        return send("recover", {
          name: read(name),
          source: read(source) === "自動保存の下書き" ? "draft" : "backup",
          discard: true,
        });
    },
    "復旧",
  );
};
$("#new").onclick = () => {
  const id = field("Project ID", "talk"),
    title = field("タイトル", "発表タイトル"),
    w = field("幅", 1280),
    h = field("高さ", 720);
  dialog(
    "新規プロジェクト",
    [
      id,
      title,
      row(w, h),
      hint("同梱の日本語フォントは一部の文字のみ収録。素材からフォントを追加できます。"),
    ],
    () => {
      if (discard())
        return send("new", {
          discard: true,
          options: {
            id: read(id),
            title: read(title),
            width: read(w),
            height: read(h),
            background: "#ffffff",
          },
        });
    },
    "作成",
  );
};
$("#open").onclick = () => {
  const name = field("フォルダー名", $("#file").textContent);
  dialog(
    "プロジェクトを開く",
    [name, hint("作業フォルダー内の project.simpresentary.json があるフォルダー名を指定します。")],
    () => {
      if (discard()) return send("open", { name: read(name), discard: true });
    },
    "開く",
  );
};
let preparingSave = false;
const saveAfterEdit = act(async (asCopy = false) => {
  if (preparingSave) return;
  preparingSave = true;
  try {
    await settled();
    // Do not queue a save against a document that might change in the meantime.
    const control = $(asCopy ? "#saveAs" : "#save");
    if ($("dialog").open) {
      control.textContent = "保存を続ける";
      return;
    }
    control.textContent = asCopy ? "名前を付けて保存" : "保存";
    if (asCopy || !ctx.name) saveAs();
    else await send("save");
  } finally {
    preparingSave = false;
  }
});
$("#save").onclick = () => saveAfterEdit();
$("#saveAs").onclick = () => saveAfterEdit(true);
$("#undo").onclick = act(() => send("undo"));
$("#redo").onclick = act(() => send("redo"));
$("#patch").onclick = () => {
  const box = field(
    "Patch JSON",
    JSON.stringify({ baseHash: ctx.project.hash, operations: [] }, null, 2),
    null,
    { lines: 12 },
  );
  dialog("ID Patch", [box, hint("CLI と同じ baseHash と操作列を一括検証します。")], () =>
    send("patch", { patch: json(read(box)) }),
  );
};
let switching = false;
$("#preview").onclick = act(async () => {
  if (switching) return;
  switching = true;
  try {
    await settled();
    if (!ctx.ready) throw Error("素材を確認してください");
    if (ctx.preview) leave();
    else {
      try {
        ctx.preview = preview(ctx);
      } catch (e) {
        ctx.route = first();
        error("経路を再生できません。起点を初期化しました。" + e.message);
        return;
      }
    }
    render();
  } finally {
    switching = false;
  }
});
$("#live").onclick = act(async () => {
  if (liveHash) {
    if (confirm("発表を終了して接続を閉じますか？")) await send("stop");
    return;
  }
  await settled();
  const { presenter } = await send("start");
  if (!showPresenter(presenter)) {
    const notice = $("#presenter");
    notice.hidden = false;
    notice.onclick = () => {
      if (showPresenter(presenter)) clearPresenter();
    };
  }
});
function clearPresenter() {
  $("#presenter").hidden = true;
  $("#presenter").onclick = null;
}
function showPresenter(url) {
  const link = el("a", "", "Presenter を開く ↗");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return dialog(
    "発表セッションを開始",
    [hint("開始時の内容に固定しました。本人専用のリンクを10分以内に開いてください。"), link],
    () => {},
    "閉じる",
  );
}
$("#issues").onclick = () => {
  const issues = ctx.diagnostics.slice(0, 150).map((d) => {
    const node = el(
      "div",
      "card",
      heading(d.code),
      hint(d.message ?? d.reason ?? ""),
      el("code", "", JSON.stringify(d)),
    );
    if (d.objectId)
      node.append(
        button(d.objectId, () => {
          $("dialog").close();
          leave();
          ctx.select([d.objectId]);
        }),
      );
    return node;
  });
  dialog(
    "視覚診断  ·  " + ctx.diagnostics.length,
    [hint("現在の観測点のみ。最大150件表示。重なり・余白は意図を確認してください。"), ...issues],
    () => {},
    "閉じる",
  );
};
$("#error").onclick = () => {
  $("#error").hidden = true;
};
window.addEventListener("beforeunload", (e) => {
  if (dirty || ctx.busy || edits.dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
window.addEventListener(
  "keydown",
  act(async (e) => {
    if (
      !ctx.project ||
      e.isComposing ||
      e.keyCode === 229 ||
      $("dialog").open ||
      ctx.stage.dragging
    )
      return;
    if (e.target.closest("input,select,textarea,[contenteditable]")) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.target.blur();
        await saveAfterEdit(e.shiftKey);
      }
      return;
    }
    const cmd = e.ctrlKey || e.metaKey,
      k = e.key.toLowerCase();
    if (cmd && k === "s") {
      e.preventDefault();
      await saveAfterEdit(e.shiftKey);
      return;
    }
    if (ctx.preview) return;
    const keys = {
      z: () => (e.shiftKey ? $("#redo").click() : $("#undo").click()),
      y: () => $("#redo").click(),
      g: () => group(ctx),
      c: () => copy(ctx),
      v: () => paste(ctx),
    };
    if (cmd && Object.hasOwn(keys, k)) {
      e.preventDefault();
      if (!ctx.busy) await keys[k]();
      return;
    }
    if (ctx.busy) return;
    if (k === "delete") await remove(ctx);
    if (k === "escape") ctx.select([]);
    const delta = { arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] }[
      k
    ];
    if (!delta || !ctx.sel.length) return;
    e.preventDefault();
    const ops = roots(ctx.def, ctx.sel)
      .filter((o) => o.kind !== "camera")
      .map((o) =>
        op("objects", {
          ...o,
          base: {
            ...o.base,
            x: (o.base.x ?? 0) + delta[0] * (e.shiftKey ? 10 : 1),
            y: (o.base.y ?? 0) + delta[1] * (e.shiftKey ? 10 : 1),
          },
        }),
      );
    if (ops.length) await ctx.patch(ops);
  }),
);
send("read").catch(error);
