import { Clock, maxExtrapolationUs, Replica, version as v } from "../../session/protocol.mjs";

// Transport and the role-specific UI belong to an entry point. This module
// owns the ordered stream, one pending command, clock and reconnect lifecycle.
export function startClient(role, { open, decode, mount }) {
  const [, pathRole, session] = location.pathname.split("/");
  if (role !== pathRole) throw Error("role");
  document.body.className = role;
  document.title = "Simpresentary · " + role;
  const now = () => Math.floor(performance.now() * 1000);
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

  let socket, connection, replica, clock, arrival, heartbeat, retry, frame, timer;
  let active = false,
    ended = false,
    pending = 0,
    pendingOp,
    last = 0,
    seen = 0,
    attempt = 0;
  const api = {
    session,
    send,
    control,
    sync,
    repaint: loop,
    get active() {
      return active;
    },
    get state() {
      return replica?.state;
    },
    get blocked() {
      return !active || !replica?.state || Boolean(pending) || replica.syncing;
    },
    get seq() {
      return replica?.seq;
    },
    get relay() {
      return socket?.relay;
    },
    elapsed() {
      return clock.delta(replica.state, now(), arrival);
    },
  };
  const view = mount(api);
  const { status, clockLabel } = view;
  const buttons = () => view.buttons?.();
  function send(type, payload = {}) {
    if (socket?.readyState === 1)
      socket.transmit(JSON.stringify({ type, v, session, connection, ...payload }));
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
    view.sending();
    send("command", { id: pending, epoch: s.epoch, visit: s.visit, op, choice });
    buttons();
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
    const moving = view.paint?.(s, elapsed);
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
    view.failed?.(reason);
    socket.close(4010);
  }
  function sync() {
    active = false;
    replica.syncing = true;
    view.suspend?.();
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
    if (m.type === "snapshot" || m.type === "update" || m.type === "clock") {
      const result = replica.accept(m);
      if (result === "old") return false;
      if (result === "resync") {
        sync();
        return false;
      }
      arrival = now();
      if (m.type !== "clock") view.refresh?.(replica.state);
      paint();
      if (!active) {
        active = true;
        attempt = 0;
        status("接続済み", true);
        view.connected?.();
      }
      if (m.type !== "clock") buttons();
      send("ack", { seq: m.seq, digest: m.digest });
      view.displayed?.(m.seq);
      return;
    }
    if (m.type === "pong") {
      clock.pong(m.sent, m.received, m.returned, now());
      return;
    }

    if (m.type === "error" && m.code !== "save.failed") return fail("同期不成立");
    if (m.type === "result" && m.id === pending) {
      pending = 0;
      view.result(m);
      buttons();
      if (["gap", "conflict", "expired"].includes(m.status)) socket.close(4009);
      return;
    }
    view.message?.(m);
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

    const current = () => socket === ws && ws.readyState === 1;
    await view.prepare?.(m, current);
    if (!current()) return;
    status("初期同期中");
    ping();
    ws.prepared = true;
    ws.features = view.features?.(ws) ?? {};
    send("ready", ws.features);
  }
  function clear() {
    active = false;
    clearInterval(heartbeat);
    cancelPaint();
    replica = null;
    connection = undefined;
    view.clear(Boolean(pending));
    pending = 0;
    buttons();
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

    view.connecting?.();
    const ws = open(session, { secret: token, ready: hello, receive: handle });
    socket = ws;
    function hello() {
      if (ws === socket) send("hello", { role, token });
    }
    ws.onopen = () => {
      if (ws !== socket) return;
      status("認証中");
      seen = now();
      ws.authenticate?.();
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
    async function handle(data) {
      if (ws !== socket || ws.readyState !== 1) return;
      try {
        const m = decode(data, {
          role,
          session,
          connection,
          ready: ws.prepared,
          scene: view.scene,
          noteRefs: ws.features?.noteRefs,
          clock: ws.features?.clock,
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
        view.ended?.(e.code);
        return;
      }
      status("切断 · 再接続待ち");
      retry = setTimeout(connect, Math.min(5000, 400 * 2 ** attempt++));
    };
  }

  buttons();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) view.suspend?.();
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
  if (view.rejoin)
    window.addEventListener("hashchange", () => {
      if (!location.hash) return;
      const ticket = takeFragment();
      disconnect();
      try {
        sessionStorage.removeItem(key);
      } catch {}
      view.rejoin();
      token = ticket;
      ended = false;
      attempt = 0;
      connect();
    });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) connect();
  });
  connect();
}
