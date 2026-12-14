import assert from "node:assert/strict";
import { test } from "node:test";
import { hash } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import { Authority } from "../../packages/session/authority.mjs";
import { Clock, Replica } from "../../packages/session/protocol.mjs";
import { receiveFrame } from "../../packages/session/receive.mjs";
import { loadDirectory } from "../../packages/tools/dist/index.js";

const { project } = await loadDirectory("examples/phase3");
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
const audience = "http://127.0.0.1:8888/audience/" + session + "#" + token;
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
  { type: "invite", url: "https://192.168.0.12:8443/remote/" + session + "#" + token },
  { type: "audience", url: audience },
  { type: "paired" },
  { type: "notice", code: "saved" },
  { type: "notice", code: "revoked" },
  { type: "error", code: "save.failed" },
  { type: "error", code: "projection.failed" },
];
for (const msg of messages)
  test("M03 exact fields " + msg.type + " " + (msg.code ?? ""), () => {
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
test("M02 variable guards, ordered edges, unknown and no destination", () => {
  const make = (guard) =>
    new Authority(
      compileProject({
        schemaVersion: 1,
        projectId: "demo",
        entryStateId: "a",
        variables: [{ id: "x", type: "number", initial: 1 }],
        states: [
          { id: "a", transitions: [{ id: "edge", event: "next", target: "b", guard }] },
          { id: "b" },
        ],
      }),
      () => 0,
    );
  for (const [left, value, want] of [
    [{ variable: "x" }, 1, "b"],
    [{ variable: "x" }, 2, "なし"],
    [{ clock: "session" }, 0, "未確定"],
  ]) {
    const b = make({ op: "eq", left, right: { literal: value } });
    assert.equal(b.projectRoles().presenter.candidate, want);
  }
});
test("M02 sample, branch, pause, Back, no authority effects or public candidate", () => {
  const b = new Authority(project, () => 0);
  for (const [op, expected] of [
    ["start", /^focus/],
    ["pause-content", /^focus/],
    ["resume-content", /^focus/],
    ["next", /^flowing/],
    ["next", /未確定.*summary.*detour/],
    ["next", /^なし$/],
    ["back", /未確定/],
  ]) {
    const r = b.command(
      {
        op,
        epoch: b.runtime.sessionInfo().epoch,
        visit: b.runtime.status().visitUid,
        choice: "Instant",
      },
      "presenter",
    );
    assert.equal(r.status, "executed");
    const cp = b.checkpoint(),
      roles = b.projectRoles();
    assert.match(roles.presenter.candidate, expected);
    assert.ok(!("candidate" in roles.audience) && !("candidate" in roles.remote));
    assert.deepEqual(b.checkpoint(), cp);
  }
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
test("M02 automatic and pending edges never promise a future transition", () => {
  const b = new Authority(
    compileProject({
      schemaVersion: 1,
      projectId: "auto",
      entryStateId: "a",
      events: [{ id: "timeout", fields: {} }],
      states: [
        {
          id: "a",
          entry: [
            {
              op: "schedule",
              id: "timer",
              domain: "session",
              scope: "State",
              delayUs: 100,
              event: { type: "timeout", payload: {} },
            },
          ],
          transitions: [{ id: "edge", event: "timeout", target: "b" }],
        },
        { id: "b" },
      ],
    }),
    () => 0,
  );
  const before = b.runtime.stateHash();
  assert.equal(b.projectRoles().presenter.candidate, "未確定");
  assert.equal(before, b.runtime.stateHash());
});
