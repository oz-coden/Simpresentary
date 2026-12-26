import assert from "node:assert/strict";
import { test } from "node:test";
import { hash } from "@simpresentary/core";
import { Authority } from "../../packages/session/authority.mjs";
import { Clock, Replica } from "../../packages/session/protocol.mjs";
import { receiveFrame } from "../../packages/session/receive.mjs";
import { loadDirectory } from "../../packages/tools/dist/index.js";

const { project } = await loadDirectory("examples/network");
const session = "S".repeat(43),
  connection = "C".repeat(43),
  token = "T".repeat(43);
const ctx = {
  role: "presenter",
  session,
  connection,
  ready: true,
  synced: true,
  pending: 3,
  op: "next",
  relay: "https://192.168.0.12:8443",
};
const decode = (part, changes = {}) =>
  receiveFrame(JSON.stringify({ v: 1, session, connection, ...part }), { ...ctx, ...changes });
const a = new Authority(project, () => 0);
ctx.scene = a.scene.definition;
const audience = `http://127.0.0.1:8888/audience/${session}#${token}`;
const welcome = {
  type: "welcome",
  role: "presenter",
  token,
  client: token,
  last: 0,
  identity: a.scene.identity,
  scene: a.scene.definition,
  media: token,
  relay: "https://192.168.0.12:8443",
  audience,
};
const state = { ...a.projectRoles().presenter, devices: [] };
const snapshot = { type: "snapshot", state, seq: 1, digest: hash(state) };
const result = {
  type: "result",
  status: "executed",
  id: 3,
  seq: 2,
  rootSeq: 1,
  commitSeq: 2,
  t: 42,
  display: "Instant",
  atCommitted: false,
};
const messages = [
  welcome,
  snapshot,
  { ...snapshot, type: "update", seq: 2 },
  result,
  { type: "pong", sent: 1, received: 3, returned: 4 },
  { type: "invite", expiresAt: 90000, url: `https://192.168.0.12:8443/remote/${session}#${token}` },
  { type: "audience", url: audience },
  { type: "paired" },
  { type: "notice", code: "saved" },
  { type: "notice", code: "revoked" },
  { type: "error", code: "save.failed" },
  { type: "error", code: "projection.failed" },
];
for (const msg of messages)
  test(`M03 exact fields ${msg.type} ${msg.code ?? ""}`, () => {
    const context = msg === welcome ? { connection: undefined } : {};
    assert.equal(decode(msg, context).type, msg.type);
    for (const key of Object.keys(msg))
      assert.throws(() => decode({ ...msg, [key]: undefined }, context));
    for (const invalid of [
      { v: 2 },
      { type: "unsupported" },
      { session: token },
      { connection: msg === welcome ? "" : token },
      { extra: null },
    ])
      assert.throws(() => decode({ ...msg, ...invalid }, context));
  });
test("M03 role, preparation barrier, shape, result and canonical digest", () => {
  for (const [msg, context] of [
    [welcome, {}],
    [welcome, { connection: undefined, role: "remote" }],
    [snapshot, { ready: false }],
    [snapshot, { role: "audience" }],
    [{ ...snapshot, type: "update" }, { synced: false }],
    [result, { pending: 4 }],
    [result, { role: "audience" }],
    [result, { op: "start" }],
    [{ type: "notice", code: "saved" }, { role: "remote" }],
  ])
    assert.throws(() => decode(msg, context));
  for (const m of [
    { type: "notice", code: "unknown" },
    { type: "error", code: "revoked" },
    { type: "pong", sent: 1, received: 3, returned: 2 },
    { ...result, commitSeq: -1 },
    { ...result, display: "wrong" },
    { ...result, status: "done" },
    { ...snapshot, digest: "0" },
    { ...snapshot, seq: 1.5 },
    { ...snapshot, state: { ...state, anchor: -1 } },
    { ...snapshot, state: { ...state, visit: "v0" } },
    { ...snapshot, state: { ...state, devices: [null] } },
    { type: "invite", url: audience },
  ])
    assert.throws(() => decode(m));
  const r = new Replica();
  assert.equal(r.accept(decode({ ...snapshot, digest: "0".repeat(64) })), "resync");
  assert.equal(r.state, null);
  assert.equal(r.accept(decode(snapshot)), "applied");
  for (const data of [
    '{"type":"pong","type":"pong"}',
    " ".repeat(1048577),
    null,
    new ArrayBuffer(1),
  ])
    assert.throws(() => receiveFrame(data, ctx));
});
test("M03 clock correlates once, rejects invalid samples, keeps last offset", () => {
  const c = new Clock();
  assert.ok(c.ping(101));
  assert.deepEqual(c.pong(101, 97, 102, 118), { rtt: 12, offset: -10 });
  assert.equal(c.pong(101, 501, 502, 119), undefined);
  assert.equal(c.pong(200, 201, 202, 204), undefined);
  for (const bad of [undefined, null, NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
    for (let i = 0; i < 4; i++) {
      const values = [101, 97, 102, 118];
      values[i] = bad;
      assert.equal(c.sample(...values), undefined);
    }
  c.ping(200);
  c.ping(300);
  c.pong(300, 290, 291, 301);
  assert.equal(c.pong(200, 201, 202, 210), undefined);
  assert.equal(c.offset, -10);
  assert.equal(c.samples.length, 2);
});
test("M03 representative receive + full replacement digest cost", () => {
  const frames = Array.from({ length: 50 }, (_, i) =>
    JSON.stringify({
      ...snapshot,
      type: i ? "update" : "snapshot",
      seq: i + 1,
      v: 1,
      session,
      connection,
    }),
  );
  const replica = new Replica(),
    ms = [];
  for (const data of frames) {
    const start = performance.now();
    assert.equal(replica.accept(receiveFrame(data, ctx)), "applied");
    ms.push(performance.now() - start);
  }
  console.log(
    JSON.stringify({
      measurement: "receive and apply",
      platform: process.platform,
      bytes: Buffer.byteLength(frames[0]),
      n: ms.length,
      p95: ms.sort((a, b) => a - b)[47],
    }),
  );
});

test("Reading tools validate role, size, position and strict envelopes", () => {
  const remote = { role: "remote" };
  const notes = { type: "common-notes", text: "private answer" };
  const request = { type: "preview-request", epoch: 0, id: 7 };
  const image = { ...request, type: "preview-frame", jpeg: "/9j/2Q==", moving: false };
  const permission = { type: "preview-permission", enabled: true };
  for (const [msg, context] of [
    [notes, remote],
    [notes, {}],
    [request, {}],
    [image, remote],
    [permission, remote],
  ]) {
    assert.equal(decode(msg, context).type, msg.type);
    assert.throws(() => decode(msg, { role: "audience" }));
    assert.throws(() => decode({ ...msg, extra: true }, context));
    assert.throws(() => decode(msg, { ...context, synced: false }));
  }
  assert.throws(() => decode(image));
  assert.throws(() => decode(request, remote));
  assert.throws(() => decode({ ...notes, text: "x".repeat(100001) }, remote));
  for (const changes of [
    { id: 0 },
    { epoch: -1 },
    { jpeg: "file:///x" },
    { jpeg: "/9j/" + "x".repeat(56 * 1024) },
    { moving: 1 },
  ])
    assert.throws(() => decode({ ...image, ...changes }, remote));
});

test("Script references require negotiation, a matching prior note and contiguous updates", () => {
  const replica = new Replica();
  const update = (seq, id = state.note.id) => {
    const projected = { ...state, note: id };
    return { type: "update", seq, state: projected, digest: hash(projected) };
  };
  const options = { noteRefs: true };
  assert.throws(() => decode(update(2)));
  assert.throws(() => decode({ ...update(2), type: "snapshot" }, options));
  assert.throws(() => decode(update(2), { ...options, role: "audience" }));
  assert.equal(replica.accept(decode(update(2), options)), "resync");
  assert.equal(replica.accept(snapshot), "applied");
  const ref = decode(update(2), options);
  assert.equal(replica.accept(ref), "applied");
  assert.equal(replica.state.note, state.note);
  assert.equal(ref.state.note, state.note.id);
  assert.equal(replica.accept(update(3, "other")), "resync");
  assert.equal(replica.seq, 2);
  assert.equal(replica.accept({ ...snapshot, seq: 4 }), "applied");
  assert.equal(replica.accept(update(6)), "resync");
  assert.equal(replica.accept({ ...snapshot, seq: 7 }), "applied");
  assert.equal(replica.accept({ ...update(8), digest: snapshot.digest }), "resync");
});

test("Negotiated clock corrections preserve role projections and require an intact baseline", () => {
  for (const role of ["presenter", "audience"])
    for (const paused of [false, true]) {
      const host = new Authority(project, () => 100);
      host.running = true;
      host.state.paused = paused;
      const client = new Replica();
      const state = host.projectRoles()[role];
      const snapshot = { type: "snapshot", seq: 1, state, digest: hash(state) };
      assert.equal(client.accept(snapshot), "applied");
      host.advance(1000100);
      const expected = host.projectRoles()[role];
      const wire = expected.note ? { ...expected, note: expected.note.id } : expected;
      const frame = { type: "clock", seq: 2, digest: hash(wire), anchor: host.anchor };
      const opts = { role, clock: true, noteRefs: role === "presenter" };
      assert.throws(() => decode(frame, { role }));
      assert.throws(() => decode(frame, { ...opts, role: "remote" }));
      assert.throws(() => decode({ ...frame, anchor: -1 }, opts));
      assert.throws(() => decode({ ...frame, state }, opts));
      assert.equal(client.accept(decode(frame, opts)), "applied");
      assert.deepEqual(client.state, expected);
      assert.equal(client.accept(frame), "old");
      for (const delta of [{ seq: 4 }, { seq: 3, digest: hash({}) }, { seq: 3, anchor: 1 }]) {
        assert.equal(client.accept({ ...frame, ...delta }), "resync");
        assert.deepEqual(client.state, expected);
        assert.equal(
          client.accept({ ...snapshot, seq: 2, state: expected, digest: hash(expected) }),
          "applied",
        );
      }
    }
});
