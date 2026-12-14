import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { get } from "node:https";
import { test } from "node:test";
import { WebSocket } from "ws";
import { channel } from "../../packages/session/channel.mjs";
import { settings } from "../../packages/tools/present/relay.mjs";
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
  const connect = (path, options) =>
    new WebSocket(origin.replace("https", "wss") + path, { ca, ...options });
  const denied = async (path, options) => assert.rejects(once(connect(path, options), "open"));
  const host = "/host/" + id,
    phone = "/phone/" + id;
  await denied(host, {});
  await denied(host, { headers: { Authorization: "Bearer " + token() } });
  await denied(host, { headers, origin });
  await denied(phone, { origin });
  const control = connect(host, { headers });
  await once(control, "open");
  await denied(host, { headers });
  await denied(phone, { origin: "https://elsewhere.invalid" });
  await denied(phone, {});
  const guests = [];
  for (let i = 0; i < 12; i++) {
    const guest = connect(phone, { origin });
    await once(guest, "open");
    guests.push(guest);
  }
  await denied(phone, { origin });
  const closed = Promise.all(guests.map((g) => once(g, "close")));
  control.close(4000);
  assert.ok((await closed).every(([code]) => code === 4000));
});
