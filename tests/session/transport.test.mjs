import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { WebSocket } from "ws";
import { protectedLink } from "../../packages/session/channel.mjs";
import { loadDirectory } from "../../packages/tools/dist/index.js";
import { serve } from "../../packages/tools/present/server.mjs";
import { tls } from "./tls.mjs";

const bundle = await loadDirectory("examples/network");
const canary = "経路制御の例";
async function open(url, ca, changes = {}) {
  const u = new URL(url);
  const [role, session] = u.pathname.split("/").slice(1);
  const ws = new WebSocket(
    u.origin.replace(/^http/, "ws") + (role === "remote" ? `/v2/phone/${session}` : "/ws"),
    role === "remote" ? "simpresentary.v2" : [],
    { origin: u.origin, ca },
  );
  const inbox = [],
    history = [];
  const closed = once(ws, "close");
  const receive = (data) => {
    const m = JSON.parse(data.toString());
    history.push(m);
    inbox.push(m);
  };
  const hello = () => send("hello", { role, token: u.hash.slice(1), ...changes });
  let transmit = (raw) => ws.send(raw);
  if (role === "remote")
    transmit = protectedLink(ws, session, { secret: u.hash.slice(1), receive, ready: hello });
  else ws.on("message", receive);
  await once(ws, "open");
  let connection;
  function send(type, x = {}) {
    transmit(JSON.stringify({ v: 2, type, session, connection, ...x }));
  }
  async function next(type) {
    const limit = Date.now() + 4000;
    while (!inbox.some((m) => m.type === type)) {
      if (Date.now() >= limit) throw Error(`Timeout ${type}`);
      await new Promise((r) => setTimeout(r, 5));
    }
    const msg = inbox.splice(
      inbox.findIndex((m) => m.type === type),
      1,
    )[0];
    if (type === "welcome") connection = msg.connection;
    return msg;
  }
  async function ready() {
    send("ready");
    const { state, seq, digest } = await next("snapshot");
    send("ack", { seq, digest });
    return { state, seq };
  }
  async function command(id, op, s) {
    send("command", { id, op, epoch: s.epoch });
    return next("result");
  }
  if (role !== "remote") hello();
  return { ws, send, next, history, closed, ready, command };
}
async function setup(t, options = {}) {
  const app = await serve(bundle, options);
  t.after(() => app.close());
  const pc = await open(app.presenter);
  const welcome = await pc.next("welcome");
  const { state } = await pc.ready();
  if (options.relay) while (!(await pc.next("relay")).online) {}
  return { app, pc, welcome, state };
}
test("C03 C08 restricted origins and media path, Audience snapshot has no private data or control", async (t) => {
  const { app, pc, welcome, state } = await setup(t);
  const url = welcome.audience;
  const audience = await open(url);
  const aw = await audience.next("welcome");
  const root = app.origins.audience;
  assert.notEqual(root, app.origins.presenter);
  for (const path of [
    "/",
    "/project",
    "/media",
    "/assets",
    "/../project.json",
    "/checkpoint.json",
    "/app.js?key=1",
  ]) {
    const r = await fetch(root + path);
    assert.equal(r.status, 404);
  }
  assert.equal(
    (await fetch(`${root}/media`, { headers: { Authorization: `Bearer ${welcome.media}` } }))
      .status,
    404,
  );
  for (const r of [
    await fetch(url),
    await fetch(`${root}/app.js`),
    await fetch(`${root}/media`, { headers: { Authorization: `Bearer ${aw.media}` } }),
  ]) {
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.ok(!(await r.text()).includes(canary));
  }
  assert.equal(
    (await fetch(`${root}/media`, { headers: { Authorization: `Bearer ${aw.media}` } })).status,
    404,
  );
  await pc.command(1, "start", state);
  await pc.command(2, "next", state);
  const { state: projection } = await audience.ready();
  assert.equal(projection.epoch, 1);
  for (const key of [
    "note",
    "stateId",
    "history",
    "variables",
    "notesRef",
    "tags",
    "script",
    "showDetail",
    "projectId",
    "license",
    "notes",
    "rootSeq",
    "devices",
  ]) {
    assert.ok(!JSON.stringify(audience.history).includes(`"${key}"`), key);
  }
  assert.ok(!JSON.stringify(audience.history).includes(canary));
  audience.send("command", { op: "next", id: 1, epoch: 1 });
  assert.equal((await audience.closed)[0], 4003);
  assert.equal(app.authority.state.rootSeq, 1);
});
test("C07 C08 version, origin, role, replayed ticket, session and malformed data", async (t) => {
  const { app, pc, welcome } = await setup(t);
  const target = `${app.origins.presenter.replace("http:", "ws:")}/ws`;
  const wrong = new WebSocket(target, { origin: app.origins.audience });
  await once(wrong, "error");
  for (const changes of [
    { v: 0 },
    { v: 1 },
    { role: "audience" },
    { session: "X".repeat(43) },
    { token: "bad".repeat(14) },
    {},
  ]) {
    const conn = await open(app.presenter, undefined, changes);
    assert.ok([4002, 4003].includes((await conn.closed)[0]));
  }
  const au = await open(welcome.audience);
  await au.next("welcome");
  au.ws.send("x".repeat(65537));
  assert.equal((await au.closed)[0], 1009);
  pc.send("command", { id: 1, op: "next", epoch: 0, atCommitted: true });
  assert.equal((await pc.closed)[0], 4002);
});
test("C04 C06 C09 C10 C13 genuine TLS, expiry, same-epoch race, bounded idempotence after reconnect and revocation", async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  let time = 100;
  const { app, pc, state } = await setup(t, { ...env.options, now: () => time });
  const invite = async () => {
    pc.send("invite");
    return (await pc.next("invite")).url;
  };
  const expired = await invite();
  // Move monotonic test time without exceeding the heartbeat timeout.
  for (let i = 0; i < 10; i++) {
    time += 9100000;
    pc.send("ping", { sent: time });
    await pc.next("pong");
  }
  assert.equal((await (await open(expired, env.ca)).closed)[0], 4003);
  const link = await invite();
  const r = await open(link, env.ca);
  const w = await r.next("welcome");
  assert.equal(w.scene, undefined);
  await r.ready();
  assert.equal((await (await open(link, env.ca)).closed)[0], 4003);
  assert.equal((await r.command(1, "start", state)).status, "denied");
  await pc.command(1, "start", state);
  const first = await Promise.all([r.command(2, "next", state), pc.command(2, "next", state)]);
  assert.deepEqual(first.map((x) => x.status).sort(), ["executed", "stale"]);
  assert.equal(app.authority.state.rootSeq, 1);
  const resume = `${link.split("#")[0]}#${w.token}`;
  const r2 = await open(resume, env.ca);
  assert.equal((await r.closed)[0], 4001);
  const w2 = await r2.next("welcome");
  assert.equal(w2.last, 2);
  assert.notEqual(w.connection, w2.connection);
  const latest = await r2.ready();
  assert.equal(latest.state.epoch, 1);
  const repeated = await r2.command(2, "next", state);
  assert.equal(repeated.status, first[0].status);
  assert.equal(repeated.seq, first[0].seq);
  assert.equal((await r2.command(4, "next", latest.state)).status, "gap");
  r2.send("resync");
  const sync = await r2.next("snapshot");
  assert.ok(sync.seq > latest.seq);
  assert.equal(app.authority.state.rootSeq, 1);
  pc.send("revoke");
  assert.equal((await r2.closed)[0], 4003);
  assert.equal((await (await open(resume, env.ca)).closed)[0], 4003);
});
test("C07 C13 no unconfigured LAN, no untrusted certificate, no implicit fallback", async (t) => {
  await assert.rejects(serve(bundle, { lan: "192.168.1.3" }));
  await assert.rejects(
    serve(bundle, { relay: { origin: "http://example.org", secret: "x".repeat(43) } }),
    /relay.configuration/,
  );
  const env = await tls();
  t.after(() => env.dispose());
  await assert.rejects(serve(bundle, { ...env.options, lan: "127.0.0.3" }));
  const { app } = await setup(t, env.options);
  await assert.rejects(fetch(app.origins.remote, { signal: AbortSignal.timeout(3000) }));
  await assert.rejects(
    fetch(app.origins.remote.replace("https:", "http:"), { signal: AbortSignal.timeout(3000) }),
  );
});
test("C07 C15 per-connection message budget", async (t) => {
  const { pc } = await setup(t);
  for (let i = 0; i < 120; i++) pc.send("ping", { sent: i });
  assert.equal((await pc.closed)[0], 4008);
});

test("C02 C12 C14 real present CLI save, restart, authenticated restore and exit", {
  timeout: 25000,
}, async (t) => {
  const { spawn } = await import("node:child_process");
  const { mkdtempSync, rmSync, statSync, readdirSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "present-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const start = async (...args) => {
    const child = spawn(
      process.execPath,
      ["packages/tools/present/cli.mjs", "--project", "examples/network", ...args],
      { env: { ...process.env, HOME: dir, LOCALAPPDATA: dir, USERPROFILE: dir } },
    );
    t.after(() => {
      if (child.exitCode === null) child.kill();
    });
    const line = await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() => null),
    ]);
    assert.ok(line);
    const url = String(line[0]).trim().split(" ").at(-1);
    const pc = await open(url);
    await pc.next("welcome");
    const { state } = await pc.ready();
    return { pc, state, child };
  };
  const first = await start();
  await first.pc.command(1, "start", first.state);
  await first.pc.command(2, "next", first.state);
  first.pc.send("save");
  assert.equal((await first.pc.next("notice")).code, "saved");
  const parent = process.platform === "win32" ? join(dir, "Simpresentary") : dir;
  const saved = join(parent, readdirSync(parent)[0], "checkpoint.json");
  if (process.platform !== "win32") assert.equal(statSync(saved).mode & 0o777, 0o600);
  const exit = once(first.child, "exit");
  first.pc.send("finish");
  assert.equal((await exit)[0], 0);
  const second = await start("--restore", saved);
  assert.equal(second.state.stateId, "Scene2_Step0");
  assert.equal(second.state.running, false);
  assert.equal(second.state.rootSeq, 1);
  assert.equal((await second.pc.command(1, "start", second.state)).status, "executed");
  assert.equal((await second.pc.command(2, "back", second.state)).rootSeq, 2);
  const done = once(second.child, "exit");
  second.pc.send("finish");
  assert.equal((await done)[0], 0);
});

test("C10 commits during snapshot acknowledgement are contiguous through a new epoch", async (t) => {
  const { app, pc, welcome, state } = await setup(t);
  const au = await open(welcome.audience);
  await au.next("welcome");
  au.send("ready");
  const first = await au.next("snapshot");
  assert.equal(first.state.epoch, 0);
  assert.equal((await pc.command(1, "start", state)).status, "executed");
  const moved = await pc.command(2, "next", state);
  assert.equal(moved.status, "executed");
  let current = first;
  while (current.seq < moved.seq) {
    const next = await au.next("update");
    assert.equal(next.seq, current.seq + 1);
    current = next;
  }
  assert.equal(current.state.epoch, 1);
  au.send("ack", { seq: first.seq, digest: first.digest });
  const back = await pc.command(3, "back", current.state);
  assert.equal(back.status, "executed");
  au.send("resync");
  const latest = await au.next("snapshot");
  assert.ok(latest.seq > back.seq && latest.state.epoch > current.state.epoch);
  assert.equal(latest.state.epoch, app.authority.state.epoch);
  assert.equal((await pc.command(4, "next", first.state)).status, "stale");
  assert.equal((await pc.command(4, "next", latest.state)).status, "conflict");
  assert.ok(!JSON.stringify(au.history).includes(canary));
});
test("C07 C15 simultaneous unauthenticated sockets are capped separately from PC control", async (t) => {
  const { app, pc, state } = await setup(t);
  const origin = app.origins.audience;
  const connect = () => new WebSocket(`${origin.replace(/^http/, "ws")}/ws`, { origin });
  const peers = [];
  t.after(() => {
    for (const ws of peers) ws.terminate();
  });
  for (let i = 0; i < 16; i++) {
    const ws = connect();
    peers.push(ws);
    await once(ws, "open");
  }
  const excess = connect();
  await assert.rejects(once(excess, "open"));
  assert.equal(app.counts().sockets, 17);
  assert.equal((await pc.command(1, "start", state)).status, "executed");
});

test("C16 CLI Preview HTTP, outbound TLS, save and forced exit recovery", {
  timeout: 45000,
}, async (t) => {
  const { spawn } = await import("node:child_process");
  const { join } = await import("node:path");
  const { readFileSync, rmSync } = await import("node:fs");
  const ca = await tls();
  t.after(() => ca.dispose());
  const launch = async (args) => {
    const child = spawn(process.execPath, [...args, "--project", "examples/network"], {
      env: {
        ...process.env,
        SIMPRESENTARY_RELAY: ca.options.relay.origin,
        SIMPRESENTARY_RELAY_KEY: ca.options.relay.secret,
        NODE_EXTRA_CA_CERTS: join(ca.dir, "ca.pem"),
        HOME: ca.dir,
        LOCALAPPDATA: ca.dir,
        USERPROFILE: ca.dir,
      },
    });
    t.after(() => {
      if (child.exitCode === null && !child.killed) child.kill();
    });
    const line = await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() => null),
    ]);
    assert.ok(line);
    return { child, url: String(line[0]).trim().split(" ").at(-1) };
  };
  const stop = async (child) => {
    const done = once(child, "exit");
    child.kill("SIGKILL");
    await done;
  };
  const preview = await launch(["packages/tools/dist/cli.js", "preview", "--port", "0"]);
  assert.equal((await fetch(preview.url)).status, 200);
  await stop(preview.child);
  const cli = "packages/tools/present/cli.mjs";
  const { child, url } = await launch([cli]);
  const file = once(child.stderr, "data");
  const pc = await open(url);
  assert.equal((await pc.next("welcome")).relay, ca.options.relay.origin);
  const { state } = await pc.ready();
  await pc.command(1, "start", state);
  while (!(await pc.next("relay")).online) {}
  pc.send("invite");
  const phone = await open((await pc.next("invite")).url, ca.ca);
  await phone.next("welcome");
  await phone.ready();
  await phone.command(1, "next", state);
  pc.send("save");
  assert.equal((await pc.next("notice")).code, "saved");
  const saved = String((await file)[0])
    .trim()
    .replace(/^Checkpoint /, "");
  assert.equal(JSON.parse(readFileSync(saved, "utf8")).state.view.scene, 1);
  t.after(() => rmSync(saved, { force: true }));
  await stop(child);
  const resumed = await launch([cli, "--restore", saved]);
  const fresh = await open(resumed.url);
  assert.equal((await fresh.next("welcome")).last, 0);
  assert.equal((await fresh.ready()).state.stateId, "Scene2_Step0");
  const done = once(resumed.child, "exit");
  fresh.send("finish");
  assert.equal((await done)[0], 0);
});

if (process.platform === "win32" && process.env.RUNNER_ENVIRONMENT === "github-hosted") {
  test("N03 real default WSS port on hosted Windows loopback", async (t) => {
    const env = await tls(443);
    t.after(() => env.dispose());
    const { pc, state } = await setup(t, env.options);
    pc.send("invite");
    const url = (await pc.next("invite")).url;
    assert.ok(new URL(url).origin === "https://127.0.0.2");
    const remote = await open(url, env.ca);
    await remote.next("welcome");
    await remote.ready();
    await pc.command(1, "start", state);
    assert.equal((await remote.command(1, "next", state)).status, "executed");
  });
}

test("Relay unavailable at startup leaves local Presenter, Audience and Back operational", async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  await env.stop();
  const app = await serve(bundle, env.options);
  t.after(() => app.close());
  assert.equal(app.counts().servers, 2);
  const pc = await open(app.presenter);
  const { audience } = await pc.next("welcome");
  const { state } = await pc.ready();
  assert.equal((await pc.next("relay")).online, false);
  const viewer = await open(audience);
  await viewer.next("welcome");
  await viewer.ready();
  await pc.command(1, "start", state);
  assert.equal((await pc.command(2, "next", state)).status, "executed");
  assert.equal((await pc.command(3, "back", { ...state, epoch: 1 })).status, "executed");
  await env.restart();
  assert.equal((await pc.next("relay")).online, true);
  pc.send("invite");
  const remote = await open((await pc.next("invite")).url, env.ca);
  await remote.next("welcome");
  assert.equal((await remote.ready()).state.stateId, "Scene1_Step0");
  assert.equal(app.authority.state.rootSeq, 2);
});

test("Preview requests are scoped to a confirmed viewer, the current epoch and live permission", async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  const { pc, state, welcome } = await setup(t, env.options);
  const audience = await open(welcome.audience);
  await audience.next("welcome");
  await audience.ready();
  const phone = async () => {
    pc.send("invite");
    const r = await open((await pc.next("invite")).url, env.ca);
    await r.next("welcome");
    await r.ready();
    return r;
  };
  const sync = async (peer) => {
    peer.send("ping", { sent: 100 });
    await peer.next("pong");
  };
  const a = await phone(),
    b = await phone();
  const request = { id: 1, epoch: 0 };
  const images = (p) => p.history.filter((m) => m.type === "preview-frame");
  a.send("preview-request", request);
  await sync(a);
  pc.send("preview-permission", { enabled: true });
  for (const r of [a, b]) assert.equal((await r.next("preview-permission")).enabled, true);
  assert.ok(!pc.history.some((m) => m.type === "preview-request"));
  a.send("preview-request", request);
  const capture = await pc.next("preview-request");
  const respond = (id) =>
    pc.send("preview-frame", { id, epoch: 0, moving: false, jpeg: "/9j/2Q==" });
  respond(capture.id);
  assert.equal((await a.next("preview-frame")).id, request.id);
  respond(capture.id);
  b.send("preview-request", request);
  const stale = await pc.next("preview-request");
  await pc.command(1, "start", state);
  await pc.command(2, "next", state);
  respond(stale.id);
  pc.send("preview-permission", { enabled: false });
  for (const r of [a, b]) assert.equal((await r.next("preview-permission")).enabled, false);
  assert.equal(images(a).length, 1);
  assert.equal(images(b).length, 0);
  await sync(audience);
  assert.ok(
    !audience.history.some((m) => m.type.startsWith("preview-") || m.type === "common-notes"),
  );
  pc.send("preview-permission", { enabled: true });
  assert.equal((await b.next("preview-permission")).enabled, true);
  pc.ws.close();
  assert.equal((await b.next("preview-permission")).enabled, false);
  assert.equal((await b.command(1, "back", { epoch: 1 })).status, "executed");
});

test("Every controller gets script references between full snapshots", async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  const { pc, state } = await setup(t, env.options);
  pc.send("invite");
  const remote = await open((await pc.next("invite")).url, env.ca);
  await remote.next("welcome");
  const first = await remote.ready();
  assert.ok(state.note.script);
  assert.deepEqual(first.state.note, state.note);
  assert.deepEqual(Object.keys(first.state).sort(), [
    "anchor",
    "c",
    "canBack",
    "epoch",
    "held",
    "note",
    "paused",
    "reason",
    "running",
    "stateId",
    "t",
  ]);
  assert.deepEqual(Object.keys(first.state.note).sort(), ["id", "script"]);
  assert.equal((await pc.command(1, "start", state)).status, "executed");
  for (const peer of [pc, remote]) {
    assert.equal((await peer.next("update")).state.note, state.note.id);
    peer.send("resync");
    assert.deepEqual((await peer.next("snapshot")).state.note, state.note);
  }
});

test("Paused hosts stay quiet, running hosts correct once a second and publish device changes immediately", async (t) => {
  let time = 0;
  const app = await serve(bundle, { now: () => time });
  t.after(() => app.close());
  const pc = await open(app.presenter);
  const { audience } = await pc.next("welcome");
  const { state } = await pc.ready();
  const other = await open(audience);
  await other.next("welcome");
  await other.ready();
  assert.equal((await pc.next("update")).state.devices.length, 2);
  const wait = () => new Promise((resolve) => setTimeout(resolve, 100));
  const before = app.authority.seq;
  time += 3_000_000;
  await wait();
  assert.equal(app.authority.seq, before);
  await pc.command(1, "start", state);
  const start = await pc.next("update");
  await other.next("update");
  time += 900_000;
  await wait();
  assert.equal(app.authority.seq, start.seq);
  time += 100_000;
  const tick = await pc.next("clock");
  assert.equal(tick.seq, start.seq + 1);
  assert.equal(tick.anchor, time);
  assert.ok(!("state" in tick));
  const audienceTick = await other.next("clock");
  assert.equal(audienceTick.anchor, time);
  assert.equal(audienceTick.seq, tick.seq);
  await pc.command(2, "stop", state);
  assert.equal((await pc.next("update")).state.running, false);
  other.ws.close();
  assert.equal((await pc.next("update")).state.devices.length, 1);
  const stopped = app.authority.seq;
  time += 3_000_000;
  await wait();
  assert.equal(app.authority.seq, stopped);
  pc.send("resync");
  assert.equal((await pc.next("snapshot")).state.t, 1_000_000);
});
