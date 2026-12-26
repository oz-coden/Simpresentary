import QRCode from "qrcode";
import { controls } from "./controls.mjs";
import { projection, startDisplay } from "./display.mjs";
import { $, text } from "./dom.mjs";
import { capturePreview } from "./slide-preview.mjs";

startDisplay("presenter", (api) => {
  const { send, control } = api,
    display = projection(api),
    common = controls(api, "presenter"),
    dialog = document.querySelector("dialog");
  let audienceLink = "",
    expiry;
  function clearQR() {
    clearTimeout(expiry);

    text("expiry", "");
    dialog.close();
    $("qr").width = 0;
  }
  function bindPresenter() {
    $("open").onclick = () => {
      if (api.active && audienceLink) window.open(audienceLink, "_blank", "noopener,noreferrer");
    };
    $("start").onclick = () => control(api.state.stopped ? "start" : "stop");
    $("recover").onclick = () => control("recover");
    $("release").onclick = () => control("release");
    $("finish").onclick = () => {
      if (confirm("発表を終了し、全端末を切断しますか？")) send("finish");
    };
    $("invite").onclick = () => send("invite");
    $("close").onclick = clearQR;
    dialog.oncancel = clearQR;
    $("revoke").onclick = () => {
      send("revoke");
      clearQR();
    };
    $("save").onclick = () => send("save");
    $("sharePreview").checked = false;
    $("sharePreview").onchange = () =>
      send("preview-permission", { enabled: $("sharePreview").checked });
  }
  bindPresenter();
  document.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || dialog.open) return;
    const action = { ArrowRight: "next", PageDown: "next", ArrowLeft: "back", PageUp: "back" }[
      e.key
    ];
    if (action) {
      e.preventDefault();
      $(action).click();
    }
  });

  function refresh(s) {
    common.refresh(s);
    text("candidate", `次 · ${s.candidate}`);
    text("project", s.projectId);
    text(
      "start",
      s.stopped ? (s.reason === "host.ready" ? "発表開始" : "時計を再開") : "時計を停止",
    );
    text("ready", "✓ 素材・フォント準備完了");
    text(
      "devices",
      "観客画面 " +
        s.devices.filter((x) => x.role === "audience").length +
        "  /  Remote " +
        s.devices.filter((x) => x.role === "remote").length,
    );
    const scenes = display.scene.scenes;
    text(
      "visual",
      s.view.ended
        ? "発表終了"
        : `Scene ${s.view.scene + 1}/${scenes.length} · Step ${s.view.step}/${scenes[s.view.scene].steps.length}`,
    );
    text(
      "diagnostics",
      "T " +
        (s.t / 1e6).toFixed(2) +
        " s  /  C " +
        (s.c / 1e6).toFixed(2) +
        " s  ·  " +
        s.visit +
        "  ·  #" +
        s.rootSeq +
        "  " +
        (s.fault || s.reason || ""),
    );
  }
  function message(m) {
    common.message(m);
    if (m.type === "error") text("receipt", "保存失敗");
    if (m.type === "preview-request") {
      const state = api.state;
      if (api.active && $("sharePreview").checked && m.epoch === state.epoch) {
        try {
          const image = capturePreview(display.project, state, api.elapsed(), display.resources);
          if (image) send("preview-frame", { id: m.id, epoch: m.epoch, ...image });
        } catch {
          // A thumbnail failure must not interrupt projection or controls.
        }
      }
      return;
    }
    if (m.type === "notice" && m.code === "saved") text("receipt", "保存済み");
    if (m.type === "notice" && m.code === "revoked") text("receipt", "Remote失効済み");
    if (m.type === "relay") {
      text("invite", m.online ? "Remote 接続" : "Relay 再接続中");
      return;
    }
    if (m.type === "audience") audienceLink = m.url;
    if (m.type === "paired") clearQR();
    if (m.type === "invite") {
      clearQR();

      QRCode.toCanvas($("qr"), m.url, { width: 280, margin: 4 }, (error) => {
        if (error || !api.active) return;
        const deadline = performance.now() + Math.min(90000, m.expiresAt - Date.now());
        function tick() {
          const ms = Math.min(deadline - performance.now(), m.expiresAt - Date.now());
          if (ms <= 0) return clearQR();
          const seconds = Math.ceil(ms / 1000);
          text("expiry", `残り ${seconds} 秒・1回限り`);
          expiry = setTimeout(tick, Math.ceil(ms - (seconds - 1) * 1000));
        }
        dialog.showModal();
        tick();
      });
    }
  }

  return {
    ...common,
    refresh,
    message,
    get scene() {
      return display.scene;
    },
    paint: display.paint,
    features: () => ({ tools: true, noteRefs: true, clock: true }),
    prepare(m, current) {
      audienceLink = m.audience;
      $("shareOption").hidden = !m.relay;
      common.status("素材を準備中");
      return display.prepare(m, current);
    },
    failed(reason) {
      text("ready", reason);
    },
    buttons() {
      common.buttons();
      for (const button of document.querySelectorAll("main .pc button"))
        button.disabled = api.blocked;
      $("sharePreview").disabled = !api.active || !api.relay;
      if (api.blocked) return;
      const s = api.state;
      $("invite").disabled = !api.relay;
      $("recover").hidden = !s.stopped || !(s.fault || s.reason === "host.restored");
      $("release").hidden = !s.held;
      $("start").disabled = Boolean(s.fault);
    },
    clear(pending) {
      common.clear(pending);
      display.clear();
      clearQR();
      audienceLink = "";
      text("ready", "未接続");
      for (const id of ["candidate", "devices", "diagnostics", "project", "visual"]) text(id, "");
      $("sharePreview").checked = false;
    },
  };
});
