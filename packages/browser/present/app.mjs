import { prepareResources, renderNotes } from "@simpresentary/browser";
import QRCode from "qrcode";
import { protectedLink } from "../../session/channel.mjs";

import {
  Clock,
  maxExtrapolationUs,
  Replica,
  toolsProtocol,
  version as v,
} from "../../session/protocol.mjs";
import { receiveFrame } from "../../session/receive.mjs";
import { readingPanels } from "./reading.mjs";
import { createScreen } from "./screen.mjs";
import { capturePreview } from "./slide-preview.mjs";

const $ = (id) => document.getElementById(id);
const main = document.querySelector("main"),
  dialog = document.querySelector("dialog");
const [, role, session] = location.pathname.split("/");
const pc = role === "presenter",
  publicOnly = role === "audience",
  phone = role === "remote";
const now = () => Math.floor(performance.now() * 1000);
const text = (id, value) => {
  if ($(id).textContent !== value) $(id).textContent = value;
};
const key = `device:${session}`;
function takeFragment() {
  const value = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  return value;
}
let token = takeFragment();
try {
  token ||= sessionStorage.getItem(key);
} catch {}
let socket,
  connection,
  replica,
  clock,
  arrival,
  resources,
  project,
  heartbeat,
  retry,
  expiry,
  frame,
  timer,
  channel;
let active = false,
  ended = false,
  pending = 0,
  pendingOp,
  last = 0,
  seen = 0,
  attempt = 0,
  audienceLink = "";
let noteKey = "",
  size = 21,
  wantWake = false,
  lock,
  wakePending = false;
document.body.className = role;
document.title = `Simpresentary · ${role}`;
if (publicOnly) {
  main.remove();
  dialog.remove();
} else {
  if (pc) $("screen").append($("stage"));
  if (phone) $("stage").remove();
  // Remove the other role's controls before wiring events or exposing the UI.
  for (const node of document.querySelectorAll(phone ? ".pc" : ".mobile")) node.remove();
  main.hidden = false;
}
const reading = publicOnly ? null : readingPanels(phone, send);
const screen = phone ? null : createScreen($("stage"), $("canvas"), $("semantics"), loop);
const clockLabel = document.querySelector("time");

function status(value, ok = false) {
  $("wait").hidden = ok || (!publicOnly && main.hidden === false);
  if (publicOnly) text("wait", value);
  else {
    text("role", pc ? "PRESENTER" : "REMOTE");
    text("connection", (ok ? "● " : "○ ") + value);
    $("connection").classList.toggle("ok", ok);
  }
}
function send(type, payload = {}) {
  if (socket?.readyState === 1)
    socket.transmit(JSON.stringify({ type, v, session, connection, ...payload }));
}
function buttons() {
  if (publicOnly) return;
  const s = replica?.state;
  const blocked = !active || !s || pending || replica.syncing;
  for (const button of main.querySelectorAll(".pc button, .controls button"))
    button.disabled = Boolean(blocked);
  if (phone) $("wake").disabled = !active;
  if (pc) $("sharePreview").disabled = !active || !socket?.relay;
  if (!s || blocked) return;
  if (pc) {
    $("invite").disabled = !socket.relay;
    $("recover").hidden = !s.stopped || !(s.fault || s.reason === "host.restored");
    $("release").hidden = !s.held;
    $("start").disabled = Boolean(s.fault);
  }
  $("back").disabled = !s.canBack;
  $("next").disabled = !s.running || s.held || s.stateId === "End";
  $("pause").disabled = s.held || (s.stopped && s.paused);
}
function control(op, choice = "") {
  const s = replica?.state;
  if (!active || !s || pending || replica.syncing || socket.readyState !== 1) return;
  if (now() - seen > 5000000) {
    socket.close(4009);
    return;
  }
  pendingOp = op;
  pending = ++last;
  $("receipt").title = "";
  text("receipt", "送信中…");
  send("command", { id: pending, epoch: s.epoch, visit: s.visit, op, choice });
  buttons();
}
function clearQR() {
  clearTimeout(expiry);
  if (!pc) return;
  text("expiry", "");
  dialog.close();
  $("qr").width = 0;
}
function bindPresenter() {
  $("open").onclick = () => {
    if (active && audienceLink) window.open(audienceLink, "_blank", "noopener,noreferrer");
  };
  $("start").onclick = () => control(replica.state.stopped ? "start" : "stop");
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
function bind() {
  if (pc) bindPresenter();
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
  $("pause").onclick = () => control(replica.state.paused ? "resume-content" : "pause-content");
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
  if (!phone) return;
  $("wake").onclick = async () => {
    wantWake = !wantWake;
    if (wantWake) await wake();
    else releaseWake();
  };
}
function releaseWake() {
  const acquired = lock;
  lock = null;
  void acquired?.release();
  text("wake", "点灯を維持");
}
async function wake() {
  if (!phone || !wantWake || lock || wakePending || document.hidden || !active) return;
  if (!navigator.wakeLock || !window.isSecureContext) {
    text("wake", "点灯非対応");
    wantWake = false;
    return;
  }
  wakePending = true;
  try {
    const acquired = await navigator.wakeLock.request("screen");
    if (!wantWake || !active || document.hidden) {
      await acquired.release();
      return;
    }
    lock = acquired;
    text("wake", "点灯中");
    lock.addEventListener("release", () => {
      if (lock !== acquired) return;
      lock = null;
      text("wake", "点灯解除");
      if (!document.hidden) wantWake = false;
    });
  } catch {
    wantWake = false;
    text("wake", "点灯不可");
  } finally {
    wakePending = false;
  }
}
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
  if (pc) {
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
    const scenes = project.definition.scenes;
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
  buttons();
  return changed;
}
function cancelPaint() {
  clearTimeout(timer);
  cancelAnimationFrame(frame);
}
function paint() {
  cancelPaint();
  const s = replica.state;
  const elapsed = clock.delta(s, now(), arrival);
  const time = s.t + elapsed;
  if (clockLabel) {
    const seconds = Math.floor(time / 1e6);
    const label =
      String(Math.floor(seconds / 60)).padStart(2, "0") +
      ":" +
      String(seconds % 60).padStart(2, "0");
    if (clockLabel.textContent !== label) clockLabel.textContent = label;
  }
  const moving = screen?.paint(project, resources, s, elapsed);
  // At the prediction limit only a new snapshot or update can advance time.
  if (elapsed >= maxExtrapolationUs) return;
  if (moving) frame = requestAnimationFrame(loop);
  else if (clockLabel && s.running)
    timer = setTimeout(loop, Math.ceil((1e6 - (time % 1e6)) / 1000));
}
function loop() {
  if (!active) return;
  try {
    paint();
  } catch {
    fail("同期不成立 · 描画エラー");
  }
}
function fail(reason) {
  active = false;
  cancelPaint();
  buttons();
  status(reason);
  if (pc) text("ready", reason);
  socket.close(4010);
}
function sync() {
  active = false;
  replica.syncing = true;
  reading?.suspend();
  status("再同期中");
  buttons();
  cancelPaint();
  send("resync");
}
function ping() {
  const sent = now();
  if (clock.ping(sent)) send("ping", { sent });
}
function receive(m) {
  if (m.type === "snapshot" || m.type === "update") {
    const result = replica.accept(m);
    if (result === "old") return false;
    if (result === "resync") {
      sync();
      return false;
    }
    arrival = now();
    // Settle Presenter layout before measuring the first canvas after a snapshot.
    const changed = !publicOnly && refresh(m.state);
    paint();
    if (!active) {
      active = true;
      attempt = 0;
      status("接続済み", true);
      buttons();
      if (phone) void wake();
    }
    send("ack", { seq: m.seq, digest: m.digest });
    reading?.update(m.state, changed);
    if (publicOnly) channel?.postMessage({ type: "displayed", seq: m.seq });
    return;
  }
  if (m.type === "pong") {
    clock.pong(m.sent, m.received, m.returned, now());
    return;
  }
  if (m.type === "error") {
    if (m.code === "save.failed") text("receipt", "保存失敗");
    else fail("同期不成立");
    return;
  }
  if (publicOnly) return;
  if (m.type === "common-notes") return reading.notes(m.text);
  if (phone && m.type === "preview-permission") return reading.permission(m.enabled);
  if (phone && m.type === "preview-frame") {
    void reading.show(m);
    return;
  }
  if (pc && m.type === "preview-request") {
    const state = replica.state;
    if (active && $("sharePreview").checked && m.epoch === state.epoch) {
      try {
        const image = capturePreview(project, state, clock.delta(state, now(), arrival), resources);
        if (image) send("preview-frame", { id: m.id, epoch: m.epoch, ...image });
      } catch {
        // A thumbnail failure must not interrupt projection or controls.
      }
    }
    return;
  }
  if (m.type === "notice" && m.code === "saved") text("receipt", "保存済み");
  if (m.type === "notice" && m.code === "revoked") text("receipt", "Remote失効済み");
  if (m.type === "result" && m.id === pending) {
    pending = 0;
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
    buttons();
    if (["gap", "conflict", "expired"].includes(m.status)) socket.close(4009);
  }
  if (pc && m.type === "relay") {
    text("invite", m.online ? "Remote 接続" : "Relay 再接続中");
    return;
  }
  if (pc && m.type === "audience") audienceLink = m.url;
  if (pc && m.type === "paired") clearQR();
  if (pc && m.type === "invite") {
    clearQR();

    QRCode.toCanvas($("qr"), m.url, { width: 280, margin: 4 }, (error) => {
      if (error || !active) return;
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
async function welcome(ws, m) {
  if (connection || m.type !== "welcome" || m.role !== role) throw Error("role");
  connection = m.connection;
  token = m.token;
  last = m.last;
  ws.relay = m.relay;
  try {
    sessionStorage.setItem(key, token);
  } catch {}
  if (pc) {
    audienceLink = m.audience;
    $("shareOption").hidden = !m.relay;
  }
  status("素材を準備中");
  if (!phone) {
    project = { definition: m.scene };
    const res = await fetch("/media", {
      headers: { Authorization: `Bearer ${m.media}` },
      cache: "no-store",
    });
    if (!res.ok) throw Error("media");
    const assets = await prepareResources(project, await res.json());
    if (socket !== ws || ws.readyState !== 1) {
      assets.dispose();
      return;
    }
    resources = assets;
  }
  status("初期同期中");
  ping();
  ws.prepared = true;
  send("ready", phone && ws.protocol === toolsProtocol ? { tools: true } : {});
}
function clear() {
  active = false;
  clearInterval(heartbeat);
  cancelPaint();
  screen?.reset();
  channel?.close();
  channel = null;
  resources?.dispose();
  resources = null;

  replica = null;
  connection = undefined;
  project = null;
  if (!publicOnly) {
    clearQR();
    $("notes").replaceChildren();
    reading.clear();
    $("cue").hidden = true;
    $("noteTitle").hidden = false;

    noteKey = "";
    text("state", "");
    if (pc) text("candidate", "");

    text("progress", "");
    $("receipt").title = "";
    text("receipt", pending ? "結果不明・再送なし" : "");
    pending = 0;
    buttons();
    if (pc) {
      audienceLink = "";
      text("ready", "未接続");
      text("devices", "");
      text("diagnostics", "");
      text("project", "");
      text("visual", "");
    }
    if (pc) $("sharePreview").checked = false;
    if (phone) releaseWake();
  }
}
function connect() {
  if (ended) return;
  if (!token) {
    status("接続用リンクが必要です");
    return;
  }
  status(attempt ? "再接続中" : "接続中");
  clock = new Clock();
  replica = new Replica();
  if (publicOnly && window.BroadcastChannel) {
    channel = new BroadcastChannel(`public:${session}`);
    channel.onmessage = (e) => {
      if (
        e.data?.type === "displayed" &&
        Number.isSafeInteger(e.data.seq) &&
        active &&
        e.data.seq > replica.seq
      ) {
        const current = channel;
        setTimeout(() => {
          if (current === channel && active && replica.seq < e.data.seq) sync();
        }, 500);
      }
    };
  }
  const ws = new WebSocket(
    phone ? `wss://${location.host}/phone/${session}` : `ws://${location.host}/ws`,
    phone ? ["simpresentary.v1", toolsProtocol] : [],
  );
  socket = ws;
  const ready = () => {
    if (ws === socket) send("hello", { role, token });
  };
  ws.onopen = () => {
    if (ws !== socket) return;
    status("認証中");
    seen = now();
    if (!phone) ready();
    heartbeat = setInterval(() => {
      if (now() - seen > 7000000) {
        ws.close(4009);
        socket = null;
        clear();
        status("通信途絶");
        retry = setTimeout(connect, 600);
        return;
      }
      if (connection) ping();
    }, 1500);
  };
  const handle = async (data) => {
    if (ws !== socket || ws.readyState !== 1) return;
    try {
      const m = receiveFrame(data, {
        role,
        session,
        connection,
        ready: ws.prepared,
        scene: phone ? undefined : (project?.definition ?? null),
        synced: replica.seq >= 0,
        pending,
        op: pendingOp,
        relay: ws.relay,
      });
      if (!connection) {
        seen = now();
        await welcome(ws, m);
      } else {
        if (receive(m) === false) return;
        seen = now();
      }
    } catch (error) {
      if (ws === socket) fail(`同期不成立 · ${error.code ?? "準備失敗"}`);
    }
  };
  if (phone) ws.transmit = protectedLink(ws, session, { secret: token, ready, receive: handle });
  else {
    ws.transmit = (raw) => ws.send(raw);
    ws.onmessage = (e) => handle(e.data);
  }
  ws.onclose = (e) => {
    if (socket !== ws) return;
    clear();
    const reason = {
      4000: "発表終了",
      4001: "別の接続に切替",
      4002: "通信形式エラー",
      4003: "認証期限切れ・失効",
      4008: "通信上限",
      4010: "同期不成立・素材を確認",
    }[e.code];
    if (reason) {
      ended = true;
      status(reason);
      if (e.code !== 4010) {
        token = "";
        try {
          sessionStorage.removeItem(key);
        } catch {}
      }
      if (publicOnly && e.code === 4000) $("canvas").width = 0;
      return;
    }
    status("切断 · 再接続待ち");
    retry = setTimeout(connect, Math.min(5000, 400 * 2 ** attempt++));
  };
}
if (publicOnly) {
  $("stage").onclick = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : $("stage")
          .requestFullscreen?.()
          .catch(() => {});
} else {
  if (pc)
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
  bind();
  buttons();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) reading?.suspend();
  if (!document.hidden && active) {
    clock = new Clock();
    ping();
    sync();
  }
});
function disconnect() {
  clearTimeout(retry);
  const old = socket;
  socket = null;
  clear();
  old?.close();
}
window.addEventListener("pagehide", disconnect);
// A new QR for the same Session can navigate only the fragment of this tab.
if (phone)
  window.addEventListener("hashchange", () => {
    if (!location.hash) return;
    const ticket = takeFragment();
    disconnect();
    try {
      sessionStorage.removeItem(key);
    } catch {}
    wantWake = false;
    token = ticket;
    ended = false;
    attempt = 0;
    connect();
  });
window.addEventListener("pageshow", (e) => {
  if (e.persisted) connect();
});
connect();
