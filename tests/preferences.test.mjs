import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openStudio, recentProjects } from "../packages/tools/editor/launch.mjs";
import { workspace } from "../packages/tools/editor/workspace.mjs";
import { publicPreferences, relayPreferences } from "../packages/tools/present/preferences.mjs";

async function temp(t) {
  const home = await mkdtemp(join(tmpdir(), "studio-launch-"));
  t.after(() => rm(home, { force: true, recursive: true }));
  return home;
}
const origin = "https://remote.example.org",
  secret = randomBytes(32).toString("base64url");
test("saved credentials stay paired, clearable, protected and outside Studio responses", async (t) => {
  const home = await temp(t);
  const options = { home, env: {} },
    prefs = relayPreferences(options);
  const w = await workspace({ dir: home, preferences: prefs });
  t.after(() => w.close());
  const saved = await w.command({ op: "setRelay", version: 0, origin, secret });
  assert.equal(saved.remote.origin, origin);
  assert.ok(!JSON.stringify(saved).includes(secret));
  assert.equal(saved.undo, 0);
  const stored = await relayPreferences(options).read();
  assert.deepEqual(stored.config, { origin, secret });
  assert.ok(!JSON.stringify(publicPreferences(stored)).includes(secret));
  await assert.rejects(prefs.change("setRelay", "https://other.example.org", ""));
  await assert.rejects(prefs.change("setRelay", "http://remote.example.org", secret));
  assert.deepEqual((await prefs.read()).config, { origin, secret });
  const windows = process.platform === "win32";
  const path = join(
    home,
    windows ? "Simpresentary" : ".simpresentary-studio",
    windows ? "relay.dpapi" : "relay.json",
  );
  if (windows) assert.ok(!(await readFile(path)).includes(secret));
  else {
    assert.equal((await stat(path)).mode & 0o077, 0);
    await chmod(path, 0o644);
    assert.equal((await prefs.read()).invalid, true);
    await chmod(path, 0o600);
  }
  const env = { SIMPRESENTARY_RELAY: "https://other.example.org" };
  const custom = relayPreferences({ home, env });
  assert.equal((await custom.read()).config, undefined);
  env.SIMPRESENTARY_RELAY_KEY = secret;
  assert.equal((await custom.read()).config.origin, env.SIMPRESENTARY_RELAY);
  assert.equal((await relayPreferences({ home, env, offline: true }).read()).config, undefined);
  await assert.rejects(custom.change("clearRelay"));
  await writeFile(path, "bad");
  assert.equal((await prefs.read()).invalid, true);
  await prefs.change("clearRelay");
  assert.equal((await prefs.read()).config, undefined);
  await assert.rejects(stat(path), { code: "ENOENT" });
});
test("recent folders are scoped, ordered and capped; browser opener rejects external URLs", async (t) => {
  const home = await temp(t);
  const recent = recentProjects("a", home);
  for (let i = 0; i < 10; i++) await recent.remember(`資料 ${i}`);
  await recent.remember("資料 7");
  assert.deepEqual(await recentProjects("b", home).list(), []);
  const names = await recentProjects("a", home).list();
  assert.equal(names.length, 8);
  assert.equal(names[0], "資料 7");
  assert.equal(new Set(names).size, 8);
  await assert.rejects(recent.remember("../other"));
  assert.throws(() => openStudio("https://remote.example.org"), /studio.url/);
});

test("Windows stores device data under local app data", async () => {
  const { dataParent, studioRoot } = await import("../packages/tools/user-data.mjs");
  const home = "C:/Users/Test";
  const env = { LOCALAPPDATA: "D:/LocalData" };
  assert.equal(
    studioRoot(dataParent("win32", env, home), "win32"),
    join(env.LOCALAPPDATA, "Simpresentary"),
  );
  for (const local of [undefined, "", "relative"])
    assert.equal(
      dataParent("win32", { LOCALAPPDATA: local }, home),
      String.raw`C:\Users\Test\AppData\Local`,
    );
  assert.equal(
    studioRoot(dataParent("linux", env, home), "linux"),
    join(home, ".simpresentary-studio"),
  );
});
