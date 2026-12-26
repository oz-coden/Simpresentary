import { renderNotes } from "@simpresentary/browser";
import { maxNoteLength } from "@simpresentary/core";

const $ = (id) => document.getElementById(id);

// A tab click can land before the previous blur edit completes. Keep each
// panel's draft until the workspace accepts it, even if the other tab is open.
export function createNotesEditor({ run, read, write }) {
  const field = $("notes"),
    preview = $("notePreview");
  let common = false,
    writing,
    invalid;
  const drafts = new Map();

  function refresh() {
    $("sceneTab").setAttribute("aria-pressed", String(!common));
    $("commonTab").setAttribute("aria-pressed", String(common));
    if (common === invalid) field.setAttribute("aria-invalid", "true");
    else field.removeAttribute("aria-invalid");
    field.setAttribute("aria-label", common ? "共通ノート" : "シーンの原稿");
    field.placeholder = common
      ? "想定質問や回答など、どのシーンでも確認したい内容を書く"
      : "このシーンの原稿を書く";
    const value = drafts.get(common) ?? read(common) ?? "";
    if (field.defaultValue === value && field.value === value) return;
    const top = field.scrollTop;
    field.defaultValue = value;
    if (field.value !== value) field.value = value;
    field.scrollTop = top;
    if (!preview.hidden) renderNotes(preview, value);
  }

  field.oninput = () => {
    // Undo back to the original text need not fire a change event on blur.
    if (writing !== common && field.value === (read(common) ?? "")) drafts.delete(common);
    else drafts.set(common, field.value);
    if (invalid === common) invalid = undefined;
    field.removeAttribute("aria-invalid");
  };
  field.onchange = () => run();
  for (const id of ["sceneTab", "commonTab"])
    $(id).onclick = (e) => {
      e.preventDefault();
      field.blur();
      $("script").open = true;
      common = id === "commonTab";
      refresh();
      field.scrollTop = preview.scrollTop = 0;
    };
  $("noteToggle").onclick = (e) => {
    e.preventDefault();
    field.blur();
    preview.hidden = !preview.hidden;
    field.hidden = !preview.hidden;
    $("noteToggle").textContent = preview.hidden ? "プレビュー" : "編集";
    if (!preview.hidden) renderNotes(preview, field.value);
  };

  return {
    refresh,
    reset() {
      common = false;
    },
    get pending() {
      return drafts.size > 0;
    },
    async flush() {
      while (drafts.size) {
        const [panel, value] = drafts.entries().next().value;
        writing = panel;
        try {
          if (value.length > maxNoteLength)
            throw Error(
              "原稿と共通ノートはそれぞれ10万文字までです。入力を短くして再度保存してください。",
            );
          if (value !== (read(panel) ?? "")) await write(panel, value);
        } catch (error) {
          common = invalid = panel;
          field.hidden = false;
          preview.hidden = true;
          $("noteToggle").textContent = "プレビュー";
          $("script").open = true;
          throw error;
        } finally {
          writing = undefined;
        }
        if (drafts.get(panel) === value) drafts.delete(panel);
        if (panel === invalid) invalid = undefined;
        field.removeAttribute("aria-invalid");
      }
    },
  };
}
