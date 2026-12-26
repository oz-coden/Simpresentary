import { $ } from "./dom.mjs";

export function bindShortcuts({
  ready,
  openFile,
  scene,
  act,
  preview,
  select,
  cancel,
  hasSelection,
  edit,
}) {
  document.onkeydown = (e) => {
    if (e.isComposing || !ready()) return;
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
      cancel();
      select([]);
    } else if (k.startsWith("arrow") && hasSelection()) {
      e.preventDefault();
      edit((_, _s, _t, items) => {
        for (const o of items) {
          if (o.connection) continue;
          const axis = ["arrowleft", "arrowright"].includes(k) ? "x" : "y";
          o[axis] =
            (o[axis] ?? 0) +
            (["arrowleft", "arrowup"].includes(k) ? -1 : 1) * (e.shiftKey ? 10 : 1);
        }
      });
    }
  };
}
