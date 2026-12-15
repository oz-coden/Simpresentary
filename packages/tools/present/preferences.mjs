import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { directory, inputFile, publish } from "../dist/index.js";
import { dataParent, studioRoot } from "../user-data.mjs";
import { settings } from "./relay.mjs";

// Keep both fields in a single encrypted record. PowerShell receives the
// payload on stdin, never as command text, arguments or environment variables.
function protect(data, write) {
  const method = write ? "Protect" : "Unprotect";
  const program = String.raw`
 $ErrorActionPreference='Stop'
 Add-Type -AssemblyName System.Security
 $data=[Convert]::FromBase64String([Console]::In.ReadToEnd())
 $result=[System.Security.Cryptography.ProtectedData]::METHOD($data,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)
 [Console]::Out.Write([Convert]::ToBase64String($result))
 `.replace("METHOD", method);
  return new Promise((resolve, reject) => {
    const fail = () => reject(Error("Windows のユーザー保護を利用できません"));
    const child = execFile(
      join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", program],
      { timeout: 12000, windowsHide: true, maxBuffer: 32768 },
      (error, result) => {
        if (error || !result.trim()) return fail();
        resolve(Buffer.from(result.trim(), "base64"));
      },
    );
    child.stdin.on("error", fail);
    child.stdin.end(data.toString("base64"));
  });
}
const windows = process.platform === "win32";
function validate(origin, secret) {
  if (typeof origin !== "string" || typeof secret !== "string" || secret.length !== 43) return;
  return settings(origin, secret);
}
export function relayPreferences({ home = dataParent(), env = process.env, offline = false } = {}) {
  const root = studioRoot(home);
  const file = join(root, windows ? "relay.dpapi" : "relay.json");
  const external =
    env.SIMPRESENTARY_RELAY !== undefined || env.SIMPRESENTARY_RELAY_KEY !== undefined;
  const source = offline ? "offline" : external ? "environment" : "device";
  const info = { source, storage: windows ? "dpapi" : "private-file" };
  async function read() {
    if (offline) return { ...info };
    if (external) {
      const config = validate(env.SIMPRESENTARY_RELAY, env.SIMPRESENTARY_RELAY_KEY);
      return { ...info, config, invalid: !config };
    }
    try {
      const data = await inputFile(file, 16384);
      if (!windows) {
        const stat = await lstat(file);
        if ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid())
          throw Error("private file required");
      }
      const pair = JSON.parse((windows ? await protect(data, false) : data).toString("utf8"));
      const config = validate(pair.origin, pair.secret);
      if (!config) throw Error("invalid settings");
      return { ...info, config };
    } catch (error) {
      return { ...info, invalid: error.code !== "ENOENT" };
    }
  }
  async function change(op, origin, secret) {
    if (source !== "device")
      throw Error("起動オプションまたは環境変数の指定を解除して再起動してください");
    if (op === "clearRelay") {
      try {
        await directory(root);
        await unlink(file);
      } catch (e) {
        if (e.code !== "ENOENT") throw Error("接続設定を削除できません");
      }
      return { ...info };
    }
    const config = validate(origin, secret);
    if (!config) throw Error("HTTPS の接続先と 43 文字の登録鍵を両方入力してください");
    const plain = Buffer.from(JSON.stringify(config));
    const data = windows ? await protect(plain, true) : plain;
    const tmp = join(root, `${randomUUID()}.tmp`);
    await directory(home);
    await mkdir(root, { mode: 0o700 }).catch((e) => {
      if (e.code !== "EEXIST") throw e;
    });
    await directory(root);
    await publish(tmp, data);
    try {
      await rename(tmp, file);
    } catch (e) {
      await unlink(tmp).catch(() => {});
      throw e;
    }
    return { ...info, config };
  }
  return { read, change };
}
export function publicPreferences({ source, storage, invalid, config }) {
  return { source, storage, invalid: !!invalid, origin: config?.origin };
}
