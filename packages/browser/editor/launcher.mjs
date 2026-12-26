import { $, button, element } from "./dom.mjs";
export function launcher({ current, modified, run, command, status }) {
  function home() {
    $("folder").textContent = current().folder;
    $("recent").replaceChildren();
    if (!current().recent.length)
      element($("recent"), "p", "ここに開いた資料や保存した資料が表示されます。");
    for (const name of current().recent) button($("recent"), name, () => openRecent(name));
    $("homeStatus").textContent = current().pendingDraft
      ? "復旧できる下書きがあります。「編集画面へ」から確認してください。"
      : "";
    $("home").showModal();
  }
  function openRecent(name) {
    run(async () => {
      if ((modified() || current().dirty) && !confirm("現在の変更を破棄して開きますか？")) return;
      await command("open", { name, discard: true });
      $("home").close();
    });
  }
  function updateLauncher(op) {
    $("listOpen").hidden = $("nativeOpen").hidden = !current().nativePicker;
    $("homeButton").hidden = !current().folder;
    $("remoteButton").hidden = !current().remote;
    if (current().remote) {
      const r = current().remote;
      $("remoteButton").textContent = r.invalid
        ? "Remote 要確認"
        : r.origin
          ? "Remote 設定済み"
          : "Remote 設定";
      if (r.invalid) status("Relay 設定が無効です。PC 単独で使用できます。", true);
    }
    if (op === "read" && current().home) home();
  }
  $("homeButton").onclick = home;
  $("resume").onclick = () => $("home").close();
  $("blank").onclick = () => {
    if (!current().name && !current().dirty && !modified()) {
      $("home").close();
      return;
    }
    $("home").close();
    $("new").click();
  };
  $("example").onclick = () =>
    run(async () => {
      if ((modified() || current().dirty) && !confirm("現在の変更を破棄してサンプルを開きますか？"))
        return;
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
    if (!current().nativePicker) return pickProject();
    if ($("waitingPick").open) return;
    $("waitingPick").showModal();
    // A rejected blur edit can invalidate the queued command before its callback runs.
    run(async () => {
      if (
        (modified() || current().dirty) &&
        !confirm("別の資料を開くと現在の未保存の変更が失われます。続けますか？")
      )
        return;
      if ((await command("pickFile", { discard: true })) !== false) $("home").close();
    }).finally(() => $("waitingPick").close());
  }
  $("waitingPick").oncancel = (e) => e.preventDefault();
  $("nativeOpen").onclick = $("open").onclick = openFile;
  $("browse").onclick = $("listOpen").onclick = $("reloadPick").onclick = pickProject;

  return { openFile, updateLauncher };
}
