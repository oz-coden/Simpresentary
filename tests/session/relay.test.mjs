import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { get } from "node:https";
import { test } from "node:test";
import { WebSocket, WebSocketServer } from "ws";
import { channel } from "../../packages/session/channel.mjs";
import { connectRelay, settings } from "../../packages/tools/present/relay.mjs";
import { tls } from "./tls.mjs";

const token = () => randomBytes(32).toString("base64url");

test("Relay credentials require a canonical HTTPS origin and a separate host key", () => {
  const key = token();
  for (const value of [
    "http://example.org",
    "wss://example.org",
    "https://x@example.org",
    "https://example.org/a",
    "https://example.org?x",
    "https://example.org/#key",
  ])
    assert.equal(settings(value, key), undefined);
  assert.equal(settings("https://example.org", "short"), undefined);
  assert.deepEqual(settings("https://example.org/", key), {
    origin: "https://example.org",
    secret: key,
  });
});

test("Encrypted channel binds direction, message order, connection, Session and credential", async () => {
  const secret = token(),
    session = token(),
    challenge = randomBytes(32),
    salt = randomBytes(32);
  const host = await channel(secret, session, challenge, salt, true);
  const peer = await channel(secret, session, challenge, salt, false);
  const frame = await host.encrypt("private notes");
  assert.ok(!Buffer.from(frame).includes("private notes"));
  assert.equal(await peer.decrypt(frame), "private notes");
  await assert.rejects(peer.decrypt(frame));
  await assert.rejects(host.decrypt(frame));
  for (const args of [
    [token(), session, challenge, salt],
    [secret, token(), challenge, salt],
    [secret, session, randomBytes(32), salt],
    [secret, session, challenge, randomBytes(32)],
  ])
    await assert.rejects((await channel(...args, false)).decrypt(frame));
  const changed = new Uint8Array(frame);
  changed[0] ^= 1;
  await assert.rejects((await channel(secret, session, challenge, salt, false)).decrypt(changed));
});

test("Relay permits only its public UI, checks host, origin and room, and bounds admission", {
  timeout: 25000,
}, async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  const { origin, secret, ca } = env.options.relay;
  const id = token(),
    headers = { Authorization: "Bearer " + secret };
  const request = (path, headers = {}) =>
    new Promise((resolve, reject) => {
      get(origin + path, { ca, headers, agent: false }, (r) => {
        r.resume();
        resolve(r.statusCode);
      }).on("error", reject);
    });
  assert.equal(await request("/remote/" + id), 200);
  assert.equal(await request("/app.js", { host: "127.0.0.2:1" }), 403);
  for (const path of [
    "/media",
    "/project.json",
    "/presenter/" + id,
    "/checkpoint.json",
    "/app.js?x",
    "/server.mjs",
  ])
    assert.equal(await request(path), 404);
  const connect = (path, options, protocol = "simpresentary.v2") =>
    new WebSocket(origin.replace("https", "wss") + path, protocol, { ca, ...options });
  const denied = async (path, options, protocol) =>
    assert.rejects(once(connect(path, options, protocol), "open"));
  const host = "/v2/host/" + id,
    phone = "/v2/phone/" + id;
  const invalid = [
    [],
    "simpresentary.v1",
    "simpresentary.tools.v1",
    "simpresentary.notes.v1",
    ["simpresentary.v2", "simpresentary.v1"],
    "simpresentary.v3",
  ];
  for (const protocol of invalid) await denied(host, { headers }, protocol);
  await denied("/host/" + id, { headers });
  await denied(host, {});
  await denied(host, { headers: { Authorization: "Bearer " + token() } });
  await denied(host, { headers, origin });
  await denied(phone, { origin });
  const control = connect(host, { headers });
  await once(control, "open");
  assert.equal(control.protocol, "simpresentary.v2");
  for (const protocol of invalid) await denied(phone, { origin }, protocol);
  await denied("/phone/" + id, { origin });
  await denied(host, { headers });
  await denied(phone, { origin: "https://elsewhere.invalid" });
  await denied(phone, {});
  const joining = once(control, "message");
  const guests = [];
  for (let i = 0; i < 12; i++) {
    const guest = connect(phone, { origin });
    await once(guest, "open");
    guests.push(guest);
  }
  await denied(phone, { origin });
  const [tag] = await joining;
  for (const protocol of invalid) await denied("/v2/pair/" + tag, { headers }, protocol);
  const pair = connect("/v2/pair/" + tag, { headers });
  await once(pair, "open");
  assert.equal(pair.protocol, "simpresentary.v2");
  const closed = Promise.all(guests.map((g) => once(g, "close")));
  control.close(4000);
  assert.ok((await closed).every(([code]) => code === 4000));
});

// Control when the test origin completes Upgrade. No Relay-side pairing timer
// should hide a missing deadline on the PC.
async function timedRelay(t) {
  const env = await tls();
  const server = env.server;
  server.removeAllListeners("upgrade");
  const wss = new WebSocketServer({ noServer: true });
  const sockets = new Set();
  const bridges = [];
  t.after(async () => {
    for (const bridge of bridges) bridge.close();
    for (const socket of sockets) socket.destroy();
    wss.close();
    await env.dispose();
  });
  return {
    server,
    start(onPair) {
      const bridge = connectRelay(env.options.relay, token(), onPair);
      bridges.push(bridge);
      return bridge;
    },
    async request() {
      const [req, socket, head] = await once(server, "upgrade");
      sockets.add(socket);
      return {
        socket,
        accept: () => new Promise((resolve) => wss.handleUpgrade(req, socket, head, resolve)),
      };
    },
  };
}

test("WSS elapsed deadline rejects late open even before the timer runs", {
  timeout: 15000,
}, async (t) => {
  const relay = await timedRelay(t);
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  let pairs = 0;
  const bridge = relay.start(() => pairs++);
  const initial = await relay.request();
  clock += 4999;
  const host = await initial.accept();
  host.send(token());
  const request = await relay.request();
  assert.ok(bridge.online);
  clock += 5000;
  const pair = await request.accept();
  await once(pair, "close");
  assert.equal(pairs, 0);
  assert.ok(bridge.online);
  host.send(token());
  const valid = await relay.request();
  clock += 4999;
  const live = await valid.accept();
  const ping = once(live, "pong");
  live.ping();
  await ping;
  assert.equal(pairs, 1);

  const other = relay.start(() => pairs++);
  const late = await relay.request();
  clock += 5001;
  const expired = await late.accept();
  await once(expired, "close");
  assert.equal(other.online, false);
});

test("WSS progress cannot extend host or pair timers; shutdown cancels pending retries", {
  timeout: 18000,
}, async (t) => {
  const relay = await timedRelay(t);
  let pairs = 0;
  const bridge = relay.start(() => pairs++);
  const host = await (await relay.request()).accept();
  host.send(token());
  const pending = await relay.request();
  const other = relay.start(() => pairs++);
  const opening = await relay.request();
  // A cancelled TLS handshake can end with FIN or a connection reset.
  function disconnected(socket) {
    socket.resume();
    socket.once("end", () => socket.end());
    return new Promise((resolve, reject) => {
      socket.once("close", resolve);
      socket.on("error", (error) => {
        if (error.code !== "ECONNRESET") reject(error);
      });
    });
  }
  const stalled = [pending, opening].map(({ socket }) => {
    const done = disconnected(socket);
    const progress = setInterval(() => socket.write("HTTP/1.1 103 Early Hints\r\n\r\n"), 1200);
    t.after(() => clearInterval(progress));
    return done.finally(() => clearInterval(progress));
  });
  const retry = relay.request();
  await Promise.all(stalled);
  const next = await retry;
  assert.ok(bridge.online);
  assert.equal(other.online, false);
  assert.equal(pairs, 0);
  const end = disconnected(next.socket);
  let extra = 0;
  relay.server.on("upgrade", (_req, socket) => {
    extra++;
    socket.destroy();
  });
  other.close();
  await end;
  await new Promise((resolve) => setTimeout(resolve, 1200));
  assert.equal(extra, 0);
});
