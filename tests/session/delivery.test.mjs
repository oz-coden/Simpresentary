import assert from "node:assert/strict";
import { test } from "node:test";
import { hash } from "@simpresentary/core";
import { createDelivery } from "../../packages/session/delivery.mjs";
import { createAccess } from "../../packages/tools/present/access.mjs";

const full = { anchor: 0, note: { id: "a", script: "hello" } };
const digestFor = (_, state) => hash(state);
const features = { tools: true, clock: true, noteRefs: true };
test("A delayed snapshot acknowledgement initializes reading tools once and gaps restore a full note", () => {
  const d = createDelivery("presenter");
  assert.equal(d.prepare(features), true);
  assert.equal(d.prepare({}), false);
  const first = d.frame(full, 1, true, false, digestFor);
  assert.equal(d.frame(full, 2, false, true, digestFor).type, "update");
  assert.equal(d.acknowledge(first.payload), "initialize");
  assert.equal(d.acknowledge(first.payload), "accepted");
  assert.equal(d.frame(full, 3, false, true, digestFor).type, "clock");
  assert.equal(d.acknowledge({ seq: 4, digest: "bad" }), "invalid");
  assert.equal(d.acknowledge({ seq: 3, digest: "bad" }), "resync");
  const repair = d.frame(full, 4, true, false, digestFor);
  assert.equal(d.confirmed, false);
  assert.equal(repair.payload.state.note, full.note);
  d.acknowledge(first.payload);
  assert.equal(d.confirmed, false);
  assert.equal(d.acknowledge(repair.payload), "accepted");
  assert.equal(d.confirmed, true);
  d.disconnect();
  assert.ok(!d.ready && !d.initialized && !d.confirmed);
});

test("Remote negotiates notes without clock-only frames and Audience has no reading tools", () => {
  for (const role of ["remote", "audience"]) {
    const d = createDelivery(role);
    d.prepare(features);
    const data = role === "remote" ? full : { anchor: 0 };
    const start = d.frame(data, 1, true, false, digestFor);
    d.acknowledge(start.payload);
    const next = d.frame(data, 2, false, true, digestFor);
    assert.equal(d.initialized, role === "remote");
    if (role === "remote") {
      assert.equal(next.type, "update");
      assert.equal(next.payload.state.note, "a");
    } else {
      assert.equal(next.type, "clock");
      assert.equal(d.tools, false);
    }
  }
});

test("A reconnect replaces only the socket and media grant while keeping the command ledger", () => {
  let time = 0;
  const access = createAccess(() => time);
  const original = { role: "presenter" },
    other = { role: "presenter" };
  const ticket = access.issue("presenter"),
    first = access.claim(original, ticket);
  assert.equal(access.claim(other, ticket).error, 4003);
  let n = 0;
  const cmd = { id: 1, op: "start", epoch: 0, visit: "v1", choice: "" };
  assert.equal(
    access.execute(original, cmd, () => ++n),
    1,
  );
  const next = access.claim(other, first.token);
  assert.equal(next.replaced, original);
  access.detach(original);
  assert.ok(!access.active(original) && access.active(other));
  assert.equal(
    access.execute(other, cmd, () => ++n),
    1,
  );
  assert.equal(n, 1);
  assert.equal(access.consumeMedia(other, "Bearer " + first.media), false);
  assert.equal(access.consumeMedia(other, "Bearer " + next.media), true);
  assert.equal(access.consumeMedia(other, "Bearer " + next.media), false);
  const phone = { role: "remote" };
  const pair = access.claim(phone, access.issue("remote"));
  assert.equal(pair.pairing, true);
  assert.equal(access.consumeMedia(phone, "Bearer undefined"), false);
  assert.deepEqual(access.revoke(), [phone]);
  assert.equal(access.claim(phone, pair.token).error, 4003);
  time = 8 * 3600 * 1000000;
  assert.equal(access.active(other), false);
  assert.deepEqual(access.expire(time), [other]);
  assert.deepEqual(access.counts(), { tickets: 0, leases: 0 });
});
