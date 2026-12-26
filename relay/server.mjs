import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { notesProtocol, toolsProtocol } from "./protocols.mjs";

// TLS is terminated by the local reverse proxy. Never use forwarded IPs for authentication.
export async function relay({
  origin,
  secret,
  assets,
  server = createServer(),
  port = 8787,
  bind = "127.0.0.1",
}) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.origin !== origin || !/^[\w-]{43}$/.test(secret ?? ""))
    throw Error("relay.configuration");
  const bearer = Buffer.from("Bearer " + secret);
  const resources = new Map(
    await Promise.all(
      [
        ["/remote", "index.html", "text/html; charset=utf-8"],
        ["/app.js", "present.js", "text/javascript"],
        ["/style.css", "style.css", "text/css"],
      ].map(async ([path, file, type]) => [path, [await readFile(new URL(file, assets)), type]]),
    ),
  );
  const rooms = new Map(),
    pending = new Map();
  const wss = new WebSocketServer({
    noServer: true,
    // A phone offers the basic protocol first. Only select an extension
    // when the registered PC and this phone both advertise it.
    handleProtocols(protocols, req) {
      const id = /^\/phone\/([\w-]{43})$/.exec(req.url)?.[1];
      if (!id && req.url.startsWith("/host/") && protocols.has(notesProtocol)) return notesProtocol;
      const host = rooms.get(id)?.host.protocol;
      if (host && protocols.has(host)) return host;
      if (host === notesProtocol && protocols.has(toolsProtocol)) return toolsProtocol;
      return protocols.values().next().value;
    },
    perMessageDeflate: false,
    maxPayload: 1048576 + 16,
  });
  server.maxConnections = 96;
  server.headersTimeout = 6000;
  server.requestTimeout = 10000;
  server.keepAliveTimeout = 3000;
  server.setTimeout(15000);
  server.on("request", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src " +
        origin.replace(/^https/, "wss") +
        "; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    if (
      req.method !== "GET" ||
      req.headers.host !== url.host ||
      (req.headers.origin && req.headers.origin !== origin)
    )
      return res.writeHead(403).end();
    const path = /^\/remote\/[\w-]{43}$/.test(req.url) ? "/remote" : req.url;
    const item = resources.get(path);
    if (!item) return res.writeHead(404).end();
    res.setHeader("Content-Type", item[1]);
    res.end(item[0]);
  });
  let budget = 120;
  const tick = setInterval(() => {
    budget = 120;
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 10000);
  const stop = (ws, code = 4009) => {
    if (ws?.readyState !== 1) return;
    ws.close(code);
    const timeout = setTimeout(() => ws.terminate(), 1000);
    ws.once("close", () => clearTimeout(timeout));
  };
  function register(ws, id) {
    const room = { host: ws, guests: new Set() };
    rooms.set(id, room);
    ws.on("message", () => stop(ws));
    ws.on("close", (code) => {
      rooms.delete(id);
      for (const guest of room.guests) stop(guest, code === 4000 ? 4000 : 4009);
    });
  }
  function pipe(ws, peer, limit) {
    let count = 0,
      bytes = 0,
      start = performance.now();
    ws.on("message", (data, binary) => {
      const now = performance.now();
      if (now - start >= 1000) {
        count = bytes = 0;
        start = now;
      }
      const other = peer();
      // A final encrypted hello or ACK can cross a PC close. Preserve the
      // authority's close code (especially revocation) until the close event.
      if (other && other.readyState !== 1) return;
      bytes += data.length;
      if (
        !binary ||
        data.length > limit ||
        ++count > 100 ||
        bytes > 4 * 1048576 ||
        other?.readyState !== 1 ||
        other.bufferedAmount > 2 * 1048576
      )
        return stop(ws);
      other.send(data, { binary: true });
    });
  }
  function join(ws, room) {
    const tag = randomBytes(32).toString("base64url");
    const entry = { guest: ws };
    room.guests.add(ws);
    pending.set(tag, entry);
    const expiry = setTimeout(() => {
      pending.delete(tag);
      stop(ws);
    }, 5000);
    ws.on("close", () => {
      clearTimeout(expiry);
      pending.delete(tag);
      room.guests.delete(ws);
      stop(entry.pc);
    });
    entry.attach = (pc) => {
      clearTimeout(expiry);
      pending.delete(tag);
      entry.pc = pc;
      pc.on("close", (code) =>
        stop(ws, [4000, 4001, 4002, 4003, 4008].includes(code) ? code : 4009),
      );
      pipe(pc, () => ws, 1048576 + 16);
    };
    pipe(ws, () => entry.pc, 65536 + 80);
    room.host.send(tag);
  }
  server.on("upgrade", (req, socket, head) => {
    const route = /^\/(host|pair|phone)\/([\w-]{43})$/.exec(req.url);
    if (
      !route ||
      req.headers.host !== url.host ||
      req.method !== "GET" ||
      wss.clients.size >= 64 ||
      --budget < 0
    )
      return socket.destroy();
    const [, kind, id] = route;
    const room = rooms.get(id),
      entry = pending.get(id);
    if (kind === "phone") {
      if (req.headers.origin !== origin || room?.host.readyState !== 1 || room.guests.size >= 12)
        return socket.destroy();
    } else {
      const auth = Buffer.from(req.headers.authorization ?? "");
      if (
        req.headers.origin !== undefined ||
        auth.length !== bearer.length ||
        !timingSafeEqual(auth, bearer)
      )
        return socket.destroy();
      if (kind === "host" ? room || rooms.size >= 4 : entry?.guest.readyState !== 1)
        return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.alive = true;
      ws.on("pong", () => {
        ws.alive = true;
      });
      ws.on("error", () => ws.terminate());
      if (kind === "host") register(ws, id);
      else if (kind === "phone") join(ws, room);
      else entry.attach(ws);
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, bind, resolve);
  }).catch((e) => {
    clearInterval(tick);
    throw e;
  });
  return {
    server,
    close: () =>
      new Promise((resolve) => {
        clearInterval(tick);
        for (const ws of wss.clients) ws.terminate();
        wss.close();
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}
