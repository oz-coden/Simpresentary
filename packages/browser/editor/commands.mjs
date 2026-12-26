import { applyChange } from "../../project/edits.mjs";

// A blur can enqueue an edit immediately before Save or Present. A failed edit
// must invalidate commands submitted against that uncommitted revision.
export function commandQueue({ flushNotes, lock, onError }) {
  let generation = 0,
    pending = Promise.resolve();
  return function run(fn, { flush = true } = {}) {
    const expected = generation;
    pending = pending.then(async () => {
      if (flush && expected !== generation) return;
      lock(true, false);
      try {
        if (flush) await flushNotes();
        // A command may replace the document or move the cursor while in flight.
        lock(true, true);
        await fn?.();
      } catch (e) {
        generation++;
        onError(e);
      } finally {
        lock(false, false);
      }
    });
    return pending;
  };
}
export async function request(token, state, op, args, status) {
  const res = await fetch("/command", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      op,
      version: state?.version,
      projectHash: state?.project.hash,
      compact: true,
      ...args,
    }),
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
  if (!next.project) {
    if (!state || !next.hash || !next.change) throw Error("editor.response");
    next.project = {
      hash: next.hash,
      definition: applyChange(state.project.definition, next.change),
    };
  }
  return next;
}
