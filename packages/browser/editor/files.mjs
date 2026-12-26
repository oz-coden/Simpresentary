import { $ } from "./dom.mjs";

export function fileControls({ current, run, command, status }) {
  let modified = false;
  $("handout").onclick = () => {
    $("menu").open = false;
    run(async () => {
      if (modified) throw Error("JSON の変更を反映してください");
      status("Handout を作成中…");
      await command("handout", { projectHash: current().project.hash });
    });
  };
  $("source").onclick = () => {
    $("menu").open = false;
    run(() => {
      $("json").value = JSON.stringify(current().project.definition, null, 2);
      $("code").showModal();
    });
  };
  function closeCode() {
    if (modified && !confirm("未反映の JSON を破棄しますか？")) return;
    modified = false;
    $("json").value = "";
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
    if (modified) return command("edit", { json: $("json").value }).then(closeCode);
  }
  $("json").oninput = () => {
    modified = true;
    status("未反映の変更があります。反映すると下書きを保存します。");
  };
  $("apply").onclick = () => run(apply);
  for (const op of ["undo", "redo", "save", "copy"])
    $(op).onclick = () =>
      run(async () => {
        await apply();
        if (op === "copy" || (op === "save" && !current().name)) {
          const name = prompt("新しいフォルダー名");
          if (name) await command("save", { name });
        } else await command(op);
      });
  for (const op of ["new", "backup", "restore"])
    $(op).onclick = () =>
      run(async () => {
        if ((modified || current().dirty) && !confirm("現在の変更を破棄して開きますか？")) return;
        const name =
          op === "backup" ? prompt("作業フォルダー内の名前", current().name ?? "") : current().name;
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

  return {
    get modified() {
      return modified;
    },
    apply,
    committed(reset, changed) {
      if (reset) modified = false;
      if ($("code").open && !modified && changed)
        $("json").value = JSON.stringify(current().project.definition, null, 2);
    },
  };
}
