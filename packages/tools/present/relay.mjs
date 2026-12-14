import { WebSocket } from "ws";
export function settings(
  origin = process.env.SIMPRESENTARY_RELAY,
  secret = process.env.SIMPRESENTARY_RELAY_KEY,
) {
  if (!origin) return;
  try {
    const url = new URL(origin);
    if (
      url.protocol === "https:" &&
      (origin === url.origin || origin === url.origin + "/") &&
      origin.length <= 255 &&
      /^[\w-]{43}$/.test(secret ?? "")
    )
      return { origin: url.origin, secret };
  } catch {}
  console.error("Relay 設定が無効です。PC 単独で動作します。");
}

// Only the PC opens host and pair sockets. No presentation data is sent
// on the control socket, and a lost control connection retires every pair.
export function connectRelay(config, session, accept) {
  const { origin, secret, ca } = config;
  if (!origin || !secret || settings(origin, secret)?.origin !== origin)
    throw Error("relay.configuration");
  let closed = false,
    control,
    retry,
    attempt = 0,
    lastPing = 0;
  const pairs = new Set();
  function open(path, maxPayload) {
    const ws = new WebSocket(origin.replace(/^https/, "wss") + path, {
      headers: { Authorization: "Bearer " + secret },
      ca,
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
      handshakeTimeout: 5000,
      perMessageDeflate: false,
      maxPayload,
      followRedirects: false,
    });
    ws.on("error", () => ws.terminate());
    return ws;
  }
  function reconnect() {
    if (!closed) retry = setTimeout(start, Math.min(10000, 500 * 2 ** attempt++));
  }
  function start() {
    if (closed) return;
    try {
      const host = open("/host/" + session, 64);
      control = host;
      host.on("open", () => {
        lastPing = performance.now();
        attempt = 0;
      });
      host.on("ping", () => {
        lastPing = performance.now();
      });
      let windowStart = performance.now(),
        joins = 0;
      host.on("message", (data, binary) => {
        if (closed || host.readyState !== 1) return;
        if (performance.now() - windowStart >= 10000) {
          windowStart = performance.now();
          joins = 0;
        }
        if (binary || !/^[\w-]{43}$/.test(data.toString()) || ++joins > 30) return host.terminate();
        if (pairs.size >= 12) return;
        const ws = open("/pair/" + data, 65552);
        pairs.add(ws);
        ws.once("close", () => pairs.delete(ws));
        ws.once("open", () => {
          if (closed || host !== control || host.readyState !== 1) return ws.terminate();
          accept(ws);
        });
      });
      host.once("close", () => {
        control = null;
        for (const ws of pairs) ws.terminate();
        reconnect();
      });
    } catch {
      reconnect();
    }
  }
  start();
  const watchdog = setInterval(() => {
    if (control?.readyState === 1 && performance.now() - lastPing > 25000) control.terminate();
  }, 2000);
  return {
    get online() {
      return control?.readyState === 1;
    },
    close() {
      closed = true;
      clearInterval(watchdog);
      clearTimeout(retry);
      for (const ws of [...pairs, control]) {
        if (!ws) continue;
        if (ws.readyState === 1) ws.close(4000);
        else if (ws.readyState === 0) ws.terminate();
        const timer = setTimeout(() => ws.terminate(), 500);
        timer.unref();
        ws.once("close", () => clearTimeout(timer));
      }
    },
  };
}
