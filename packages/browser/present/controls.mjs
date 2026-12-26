import { renderNotes } from "../dist/markup.js";
import { $, text } from "./dom.mjs";
import { readingPanels } from "./reading.mjs";

export function controls(api, role, viewer) {
  const { control } = api;
  const reading = readingPanels(viewer);
  const main = document.querySelector("main");
  main.hidden = false;
  $("wait").hidden = true;
  text("role", role.toUpperCase());
  let noteKey = "",
    size = 21;
  function status(value, ok = false) {
    text("connection", (ok ? "● " : "○ ") + value);
    $("connection").classList.toggle("ok", ok);
  }
  function buttons() {
    const s = api.state;
    for (const button of main.querySelectorAll(".controls button")) button.disabled = api.blocked;
    if (api.blocked) return;
    $("back").disabled = !s.canBack;
    $("next").disabled = !s.running || s.held || s.stateId === "End";
    $("pause").disabled = s.held || (s.stopped && s.paused);
  }
  const preference = "simpresentary.notes.size." + role;
  try {
    const stored = Number(localStorage.getItem(preference));
    if (Number.isInteger(stored) && stored >= 15 && stored <= 40) size = stored;
  } catch {}
  $("notes").style.fontSize = $("commonNotes").style.fontSize = size + "px";
  $("cue").onclick = () => {
    const notes = $("notes"),
      marker = notes.querySelector("hr.current");
    if (marker)
      notes.scrollTop +=
        marker.getBoundingClientRect().top - notes.getBoundingClientRect().top - 12;
  };
  $("pause").onclick = () => control(api.state.paused ? "resume-content" : "pause-content");
  $("emergency").onclick = () => control("emergency-stop");
  $("back").onclick = () => control("back", "Instant");
  $("next").onclick = () => control("next");
  for (const [id, change] of [
    ["smaller", -2],
    ["larger", 2],
  ])
    $(id).onclick = () => {
      size = Math.min(40, Math.max(15, size + change));
      try {
        localStorage.setItem(preference, String(size));
      } catch {}
      $("notes").style.fontSize = $("commonNotes").style.fontSize = `${size}px`;
    };
  function refresh(s) {
    const nk = s.note?.id ?? null;
    const changed = nk !== noteKey;
    if (changed) {
      noteKey = nk;
      renderNotes(
        $("notes"),
        s.note
          ? [s.note.script, s.note.supplement, s.note.instructions].filter(Boolean).join("\n\n")
          : "原稿なし",
      );
      $("notes").scrollTop = 0;
    }
    if (changed || $("state").textContent !== s.stateId) {
      const step = Number(s.stateId.split("_Step")[1]);
      for (const hr of $("notes").querySelectorAll("hr[data-step]"))
        hr.classList.toggle("current", Number(hr.dataset.step) === step);
      text("state", s.stateId);
    }
    text("pause", s.paused ? "再開" : "一時停止");
    text(
      "progress",
      s.stateId === "End"
        ? "発表終了"
        : s.fault
          ? "障害停止"
          : s.held
            ? "進行保留"
            : s.stopped
              ? s.reason === "host.ready"
                ? "開始前"
                : "時計停止"
              : s.paused
                ? "一時停止中"
                : "発表中",
    );

    reading.update(s, changed);
  }
  function result(m) {
    text(
      "receipt",
      {
        executed: "実行済み",
        failed: "失敗",
        stale: "古い操作",
        busy: "受付停止中",
        denied: "操作不可",
        unaccepted: "未受付",
      }[m.status] ?? m.status,
    );
    $("receipt").title =
      m.rootSeq === undefined
        ? ""
        : "root " +
          m.rootSeq +
          " · commit " +
          m.commitSeq +
          " · T " +
          m.t +
          " µs" +
          (m.atCommitted ? " · 救済" : "");
    if (m.code) text("receipt", `${$("receipt").textContent} · ${m.code}`);
  }
  return {
    clockLabel: document.querySelector("time"),
    status,
    buttons,
    refresh,
    result,
    suspend: reading.suspend,
    displayed: reading.displayed,
    sending() {
      $("receipt").title = "";
      text("receipt", "送信中…");
    },
    message(m) {
      if (m.type === "common-notes") reading.notes(m.text);
      if (m.type === "preview-permission") reading.permission(m.enabled);
      if (m.type === "preview-frame") void reading.show(m);
    },
    clear(pending) {
      $("notes").replaceChildren();
      reading.clear();
      $("cue").hidden = true;
      $("noteTitle").hidden = false;

      noteKey = "";
      text("state", "");

      text("progress", "");
      $("receipt").title = "";
      text("receipt", pending ? "結果不明・再送なし" : "");
    },
  };
}
