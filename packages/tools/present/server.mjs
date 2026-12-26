import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer as http } from "node:http";
import { hash } from "@simpresentary/core";
import { WebSocketServer } from "ws";
import { Authority } from "../../session/authority.mjs";
import { protectedLink } from "../../session/channel.mjs";
import { decode, Ledger, version as v } from "../../session/protocol.mjs";
import { previewBroker } from "./preview.mjs";
import { connectRelay } from "./relay.mjs";

const token = () => randomBytes(32).toString("base64url");
const monotonic = () => Number(process.hrtime.bigint() / 1000n);
const second = 1000000;
const maxWire = 1048576;
export async function serve(
  bundle,
  { relay, checkpoint, now = monotonic, save, onClose, signal, ...unknown } = {},
) {
  signal?.throwIfAborted();
  if (Object.keys(unknown).length) throw Error("present.options");
  let bridge;
  const session = token(),
    authority = new Authority(bundle.project, now, { checkpoint });
  const publicIds = new Set(authority.scene.definition.assets.map((a) => a.id));
  const media = JSON.stringify(
    bundle.packets
      .filter((p) => publicIds.has(p.id))
      .map(({ id, mime, base64, sha256, fontFamily }) => ({
        id,
        mime,
        base64,
        sha256,
        fontFamily,
      })),
  );
  const base = new URL("../../browser/", import.meta.url);
  const css = await readFile(new URL("present/style.css", base));
  const peers = new Set(),
    tickets = new Map(),
    leases = new Map(),
    servers = [],
    origins = {},
    attempts = new Map();
  let ended = false,
    clock,
    publication = 0;
  const counts = () => ({
    sockets: peers.size,
    leases: leases.size,
    tickets: tickets.size,
    servers: servers.length,
  });
  function issue(role) {
    for (const [k, t] of tickets) if (t.role === role) tickets.delete(k);
    const k = token();
    tickets.set(k, { role, expires: now() + (role === "remote" ? 90 : 600) * second });
    return `${origins[role]}/${role}/${session}#${k}`;
  }
  function current(p) {
    return (
      !ended && p.lease && p.lease.peer === p && p.lease.expires > now() && p.ws.readyState === 1
    );
  }
  const previews = previewBroker(peers, current, send);
  function drop(p, code = 4003) {
    previews.disconnected(p);
    p.ready = false;
    if (p.lease?.peer === p) p.lease.peer = null;
    if (p.ws.readyState === 1) p.ws.close(code);
  }
  function send(p, type, payload = {}) {
    if (p.ws.readyState !== 1) return;
    const bytes = JSON.stringify({ v, type, session, connection: p.id, ...payload });
    if (Buffer.byteLength(bytes) > maxWire || p.ws.bufferedAmount > 2 * maxWire) {
      drop(p, 4008);
      return;
    }
    if (p.transmit) p.transmit(bytes);
    else p.ws.send(bytes);
  }
  function publish(snapshot) {
    if (ended) return;
    publication = now();
    for (const t of tickets.values())
      if (t.role === "audience" && t.expires - publication <= 60 * second) {
        for (const p of peers)
          if (current(p) && p.role === "presenter") send(p, "audience", { url: issue("audience") });
        break;
      }
    const seq = ++authority.seq;
    try {
      const roles = authority.projectRoles();
      roles.presenter.devices = [...peers]
        .filter((p) => current(p) && p.ready)
        .map((p) => ({ role: p.role, id: p.id.slice(0, 6) }));
      const digests = {};
      for (const p of peers) {
        if (!current(p) || !p.ready) continue;
        if (p.role === "presenter" && bridge && p.online !== bridge.online) {
          p.online = bridge.online;
          send(p, "relay", { online: p.online });
        }
        const full = roles[p.role];
        const note = full.note?.id;
        const reference = p.noteRefs && p !== snapshot && note && p.note === note;
        const state = reference ? { ...full, note } : full;
        const key = reference ? p.role + ".ref" : p.role;
        digests[key] ??= hash(state);
        const digest = digests[key];
        p.note = note;
        p.last = { seq, digest };
        if (p === snapshot) {
          p.confirmed = false;
          p.sync = p.last;
        }
        send(p, p === snapshot ? "snapshot" : "update", { seq, digest, state });
      }
    } catch {
      authority.stop("projection.failed");
      for (const p of peers) if (current(p)) send(p, "error", { code: "projection.failed" });
    }
  }
  function login(p, m) {
    if (m.session !== session || p.role !== m.role || m.type !== "hello") return drop(p);
    let lease = leases.get(m.token);
    const pairing = !lease && p.role === "remote";
    if (!lease) {
      const t = tickets.get(m.token);
      if (!t || t.role !== p.role || t.expires <= now()) return drop(p);
      tickets.delete(m.token);
      if ([...leases.values()].filter((x) => x.role === p.role).length >= 8) return drop(p, 4008);
      lease = {
        role: p.role,
        token: token(),
        id: token(),
        expires: now() + 8 * 3600 * second,
        ledger: new Ledger(),
      };
      leases.set(lease.token, lease);
    }
    if (lease.role !== p.role || lease.expires <= now()) return drop(p);
    if (lease.peer) drop(lease.peer, 4001);
    lease.peer = p;
    p.lease = lease;
    p.media = token();
    if (p.role === "audience") {
      for (const presenter of peers)
        if (current(presenter) && presenter.role === "presenter")
          send(presenter, "audience", { url: issue("audience") });
    }
    if (pairing) {
      for (const presenter of peers)
        if (current(presenter) && presenter.role === "presenter") send(presenter, "paired");
    }
    send(p, "welcome", {
      role: p.role,
      token: lease.token,
      client: lease.id,
      last: lease.ledger.last,
      identity: authority.scene.identity,
      ...(p.role === "presenter"
        ? { audience: issue("audience"), relay: origins.remote ?? null }
        : {}),
      ...(p.role === "remote" ? {} : { scene: authority.scene.definition, media: p.media }),
    });
  }
  function revoke() {
    for (const [id, t] of tickets) if (t.role === "remote") tickets.delete(id);
    for (const [id, l] of leases)
      if (l.role === "remote") {
        leases.delete(id);
        if (l.peer) drop(l.peer);
      }
  }
  function message(p, m, received) {
    if (!p.lease) return login(p, m);
    if (!current(p) || m.connection !== p.id || m.session !== session) return drop(p);
    if (m.type === "ping") return send(p, "pong", { sent: m.sent, received, returned: now() });
    if (m.type === "ready" && !p.ready) {
      p.ready = true;
      p.tools = p.role === "presenter" || (p.role === "remote" && m.tools === true);
      p.noteRefs = p.tools && m.noteRefs === true;
      publish(p);
      return;
    }
    if (!p.ready) return drop(p);
    if (m.type === "resync") {
      if (++p.controls > 20) return drop(p, 4008);
      publish(p);
      return;
    }
    if (m.type === "ack") {
      if (m.seq > p.last.seq) return drop(p);
      if (m.seq === p.sync.seq && m.digest === p.sync.digest) p.confirmed = true;
      else if (m.seq === p.last.seq && m.digest !== p.last.digest) publish(p);
      else if (m.seq === p.last.seq) p.confirmed = true;
      if (p.confirmed && p.tools && !p.initialized) {
        p.initialized = true;
        const text = bundle.project.definition.commonNotes;
        if (text) send(p, "common-notes", { text });
        previews.connected(p);
      }
      return;
    }
    if (p.role === "audience" || !p.confirmed) return drop(p);
    if (m.type === "preview-request" && p.role === "remote" && p.tools) {
      if (m.epoch === authority.state.epoch) previews.request(p, m, received);
      return;
    }
    if (m.type === "command") {
      if (++p.controls > 20) return drop(p, 4008);
      const result = p.lease.ledger.apply(m, () => {
        const receipt = authority.command(m, p.role);
        publish();
        return { ...receipt, seq: authority.seq };
      });
      send(p, "result", { id: m.id, ...result });
      return;
    }
    if (p.role !== "presenter") return drop(p);
    if (m.type === "preview-frame" && bridge) {
      if (m.epoch === authority.state.epoch) previews.frame(p, m);
      return;
    }
    if (++p.controls > 20) return drop(p, 4008);
    if (m.type === "preview-permission" && bridge) return previews.permit(p, m.enabled);
    if (m.type === "invite" && bridge)
      return send(p, "invite", { expiresAt: Date.now() + 90_000, url: issue("remote") });
    if (m.type === "revoke") {
      revoke();
      publish();
      return send(p, "notice", { code: "revoked" });
    }
    if (m.type === "save" && save) {
      if (p.lastSave !== undefined && received - p.lastSave < second)
        return send(p, "error", { code: "save.failed" });
      p.lastSave = received;
      try {
        save(authority.checkpoint());
        send(p, "notice", { code: "saved" });
      } catch (error) {
        console.error("checkpoint.failed", error.code ?? "", error.message);
        send(p, "error", { code: "save.failed" });
      }
      return;
    }
    if (m.type === "finish") {
      void close();
      return;
    }
    drop(p);
  }
  const wss = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    maxPayload: 65536,
    perMessageDeflate: false,
  });
  function accept(role, ws, time) {
    const p = {
      role,
      ws,
      id: token(),
      lastSeen: time,
      window: time,
      controls: 0,
      messages: 0,
      ready: false,
    };
    peers.add(p);
    ws.on("error", () => {
      // ws already started a protocol close (including 1009). Give it time
      // to flush before forcing cleanup, particularly on Windows TCP.
      if (ws.readyState !== ws.CLOSING) return ws.terminate();
      const timer = setTimeout(() => ws.terminate(), 500);
      timer.unref();
      ws.once("close", () => clearTimeout(timer));
    });
    ws.on("close", () => {
      previews.disconnected(p);
      peers.delete(p);
      if (p.lease?.peer === p) p.lease.peer = null;
    });
    const receive = (data, binary = false) => {
      const at = now();
      if (at - p.window >= second) {
        p.window = at;
        p.controls = 0;
        p.messages = 0;
      }
      if (binary || ++p.messages > 100) return drop(p, 4008);
      try {
        message(p, decode(data.toString()), at);
        p.lastSeen = at;
      } catch {
        drop(p, 4002);
      }
    };
    if (role === "remote") {
      p.transmit = protectedLink(ws, session, {
        lookup(id) {
          for (const table of [tickets, leases]) {
            for (const [key, value] of table) {
              if (
                value.role === "remote" &&
                value.expires > now() &&
                createHash("sha256").update(key).digest().equals(id)
              )
                return key;
            }
          }
        },
        receive,
      });
    } else ws.on("message", receive);
  }
  async function listen(role, host, port) {
    const [html, script] = await Promise.all(
      ["html", "js"].map((ext) => readFile(new URL("dist/" + role + "." + ext, base))),
    );
    signal?.throwIfAborted();
    const server = http();
    servers.push(server);
    server.maxConnections = 40;
    server.headersTimeout = 6000;
    server.requestTimeout = 10000;
    server.keepAliveTimeout = 3000;
    const assets = new Map([
      [`/${role}/${session}`, ["text/html; charset=utf-8", html]],
      ["/app.js", ["text/javascript", script]],
      ["/style.css", ["text/css", css]],
    ]);
    let authorityHost;
    server.on("request", (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src blob: data:; font-src blob:; connect-src 'self' " +
          origins[role].replace(/^http/, "ws") +
          "; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
      if (
        req.headers.host !== authorityHost ||
        req.method !== "GET" ||
        (req.headers.origin && req.headers.origin !== origins[role])
      )
        return res.writeHead(403).end();
      if (req.url === "/media") {
        const peer = [...peers].find(
          (p) =>
            current(p) &&
            p.role === role &&
            !p.usedMedia &&
            req.headers.authorization === `Bearer ${p.media}`,
        );
        if (!peer) return res.writeHead(404).end();
        peer.usedMedia = true;
        res.setHeader("Content-Type", "application/json");
        return res.end(media);
      }
      const resource = assets.get(req.url);
      if (!resource) return res.writeHead(404).end();
      res.setHeader("Content-Type", resource[0]);
      res.end(resource[1]);
    });
    server.on("upgrade", (req, socket, head) => {
      const source = `${role}/${req.socket.remoteAddress}`;
      const time = now();
      let counter = attempts.get(source);
      if (!counter || time - counter.time >= 60 * second) {
        counter = { time, n: 0 };
        attempts.set(source, counter);
      }
      if (
        ended ||
        req.url !== "/ws" ||
        req.method !== "GET" ||
        req.headers.host !== authorityHost ||
        req.headers.origin !== origins[role] ||
        ++counter.n > 60 ||
        [...peers].filter((p) => p.role === role).length >= 16
      )
        return socket.destroy();
      wss.handleUpgrade(req, socket, head, (ws) => {
        accept(role, ws, time);
      });
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, resolve);
    });
    const endpoint = new URL(`http://${host}:${server.address().port}`);
    authorityHost = endpoint.host;
    origins[role] = endpoint.origin;
  }
  let closing;
  function close() {
    closing ??= shutdown();
    return closing;
  }
  async function shutdown() {
    ended = true;
    clearInterval(clock);
    authority.stop("session.ended");
    for (const p of peers) {
      drop(p, 4000);
      const timer = setTimeout(() => p.ws.terminate(), 500);
      timer.unref();
      p.ws.once("close", () => clearTimeout(timer));
    }
    bridge?.close();
    tickets.clear();
    leases.clear();
    attempts.clear();
    wss.close();
    await Promise.all(
      servers.splice(0).map(
        (s) =>
          new Promise((resolve) => {
            s.close(() => resolve());
            s.closeAllConnections();
          }),
      ),
    );
    peers.clear();
    onClose?.();
  }
  try {
    if (Buffer.byteLength(JSON.stringify(authority.scene.definition)) > maxWire - 4096)
      throw Error("scene.budget");
    for (const state of Object.values(authority.projectRoles()))
      if (Buffer.byteLength(JSON.stringify(state)) > maxWire - 4096)
        throw Error("projection.budget");
    await listen("presenter", "127.0.0.1", 0);
    await listen("audience", "127.0.0.1", 0);
    if (relay) {
      origins.remote = relay.origin;
      bridge = connectRelay(relay, session, (ws) => accept("remote", ws, now()));
    }
    signal?.throwIfAborted();
    clock = setInterval(() => {
      const time = now();
      for (const p of peers) {
        if (p.lease && p.lease.expires <= time) drop(p);
        else if (time - p.lastSeen > (p.lease ? 15 : 5) * second) p.ws.terminate();
      }
      for (const map of [leases, tickets])
        for (const [k, t] of map) if (t.expires <= time) map.delete(k);
      for (const [k, a] of attempts) if (time - a.time >= 60 * second) attempts.delete(k);
      authority.advance(time);
      if (time - publication >= (authority.running ? 350000 : second)) publish();
    }, 25);
    return {
      authority,
      presenter: issue("presenter"),
      origins,
      counts,
      close,
      get ended() {
        return ended;
      },
    };
  } catch (e) {
    await close();
    throw e;
  }
}
