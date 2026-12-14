import { $, act, dialog, field, hint } from "./ui.mjs";

// Keep user input outside both the compiled Project and replaceable DOM nodes.
// Only an explicit change/blur submits a draft. Never replay a rejected edit.
export function drafts(ctx) {
  const values = new Map(),
    controls = new Map(),
    badge = $("#drafts");
  let pending,
    applying,
    composing,
    deferred = false;
  function update() {
    badge.hidden = !values.size;
    badge.textContent = "下書き " + values.size;
  }
  function bind(control, scope) {
    const key = JSON.stringify([...scope, control.name]);
    const prop = control.type === "checkbox" ? "checked" : "value";
    const base = control[prop];
    control.draftKey = key;
    controls.set(key, { control, base });
    const restored = values.get(key);
    if (restored) control[prop] = restored.value;

    function remember() {
      const draft = {
        key,
        base,
        value: control[prop],
        label: [...scope, control.name].join(" / "),
      };
      values.set(key, draft);
      update();
      return draft;
    }
    control.oninput = remember;
    control.addEventListener("compositionstart", () => {
      composing = control;
    });
    control.addEventListener("compositionend", () => {
      composing = null;
      if (deferred)
        setTimeout(() => {
          if (deferred) ctx.render();
        }, 0);
    });
    function submit() {
      if (controls.get(key)?.control !== control || composing) return;
      const draft = values.get(key) ?? remember();
      if (draft.submitted) return;
      draft.submitted = true;
      const previous = pending;
      async function commit() {
        if (previous) await previous;
        if (values.get(key) !== draft) return;
        if (deferred && !composing) ctx.render();
        // Rebuild the operation from the current entity, never a stale closure.
        const current = controls.get(key);
        if (!current || current.base !== draft.base || ctx.busy)
          throw Error("対象が変わったか処理中です。下書きを確認してください");
        applying = draft;
        try {
          await current.control.commit(current.control.read());
        } finally {
          applying = null;
        }
      }
      const task = commit();
      pending = task;
      return task.finally(() => {
        if (pending === task) pending = null;
      });
    }
    control.onchange = act(submit);
    // A value restored programmatically does not generate native change on blur.
    control.onblur = act(() => {
      if (values.has(key)) return submit();
    });
  }
  badge.onclick = act(async () => {
    await pending?.catch(() => {});
    if (!values.size || ctx.busy) return;
    const entries = Array.from(values.values(), (d) => {
      const box = field(d.label, String(d.value), null, { lines: 3 });
      box.lastElementChild.readOnly = true;
      return box;
    });
    dialog(
      "未確定の下書き",
      [
        hint(
          "このタブのみ。元の欄で編集し直すか、必要な内容をコピーしてから破棄してください。再読込すると消えます。",
        ),
        ...entries,
      ],
      () => {
        values.clear();
        update();
        ctx.render();
      },
      "下書きをすべて破棄",
    );
  });
  return {
    get dirty() {
      return values.size > 0;
    },
    get applying() {
      return applying;
    },
    acknowledge(draft) {
      if (!draft) return;
      const latest = values.get(draft.key);
      if (latest === draft) values.delete(draft.key);
      else if (latest) latest.base = draft.value;
      update();
    },
    async settle() {
      while (pending) await pending;
      if (values.size || composing) throw Error("未確定の下書きを確認してください");
    },
    beforeRender() {
      deferred = !!composing;
      if (!deferred) controls.clear();
      return !deferred;
    },
    bindAll() {
      if (ctx.preview) return;
      const panel = $("#panel");
      const scope =
        ctx.panel === "動き"
          ? [ctx.panel, panel.querySelector('[name="定義"]')?.value, ctx.track ?? 0]
          : [ctx.panel, ctx.panel === "進行" ? ctx.stateId : ctx.sel[0]];
      for (const c of panel.querySelectorAll("[name]")) {
        if (!c.commit || (ctx.panel === "動き" && ["定義", "属性"].includes(c.name))) continue;
        bind(c, scope);
      }
      const notes = $('#lower [name="notes"]');
      if (notes) bind(notes, [ctx.stateId, ctx.state.notesRef ?? "", ctx.noteTab ?? "script"]);
    },
    replacement(key) {
      return controls.get(key)?.control;
    },
  };
}
