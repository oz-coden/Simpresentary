import { $ } from "./dom.mjs";
export function presentationControls({ apply, current, token, busy, run, command, status }) {
  let statusTimer, checking;
  function showPresentationState() {
    clearTimeout(statusTimer);
    $("stop").disabled = !current().liveHash;
    $("start").disabled = !!current().liveHash;
    if (current().liveHash && !document.hidden) statusTimer = setTimeout(checkPresentation, 1500);
  }
  async function checkPresentation() {
    if (!current()?.liveHash || document.hidden || checking === current()) return;
    const expected = current();
    checking = expected;
    clearTimeout(statusTimer);
    try {
      const res = await fetch("/presentation", {
        headers: { Authorization: "Bearer " + token },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok && (await res.json()).presenting === false && current() === expected) {
        current().liveHash = undefined;
        if ($("preferences").open) preferences();
      }
    } catch {
      // A failed status read does not imply the session has ended.
    } finally {
      if (checking === expected) checking = undefined;
      if (current() === expected) showPresentationState();
    }
  }
  document.addEventListener("visibilitychange", checkPresentation);
  window.addEventListener("focus", checkPresentation);
  function preferences() {
    const r = current().remote;
    const disabled = r.source !== "device" || !!current().liveHash;
    $("origin").value = r.origin ?? "";
    $("secret").value = "";
    $("remoteStatus").textContent =
      r.source === "offline"
        ? "PC 単独モードです。設定を変更するには --offline を外して再起動してください。"
        : r.source === "environment"
          ? "環境変数を使用中です。端末設定を使うには両方の環境変数を解除して再起動してください。"
          : current().liveHash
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
  $("setup").onclick = $("remoteButton").onclick = preferences;
  $("closePrefs").onclick = () => $("preferences").close();
  $("preferences").onclose = () => {
    $("secret").value = "";
  };
  for (const op of ["setRelay", "clearRelay"])
    $(op).onclick = () => {
      if (busy()) return;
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

  // Ending a live session is independent of unsaved or invalid editor input.
  $("stop").onclick = () => run(() => command("stop"), { flush: false });
  $("start").onclick = () =>
    run(async () => {
      await apply();
      await command("start");
    });
  return showPresentationState;
}
