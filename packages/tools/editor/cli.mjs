import { basename, dirname } from "node:path";
import { parseArgs } from "node:util";
import { localPath } from "../dist/windows.js";
import { read } from "../present/storage.mjs";
import { editor } from "./server.mjs";

const { values: v } = parseArgs({
  options: Object.fromEntries(
    ["dir", "project", "lan", "cert", "key", "port"].map((k) => [k, { type: "string" }]),
  ),
});
if ((v.dir && v.project) || (!v.lan && (v.key || v.cert || v.port))) throw Error("options");
const path = v.project && localPath(v.project);
const dir = path ? dirname(path) : localPath(v.dir ?? process.cwd());
const app = await editor({
  dir,
  name: path && basename(path),
  presentation: {
    lan: v.lan,
    port: Number(v.port ?? 8443),
    cert: v.cert && (await read(v.cert)),
    key: v.key && (await read(v.key)),
  },
});
console.log("作業フォルダー", dir);
console.log("編集 URL（本人専用・共有不可）", app.url);
function shutdown() {
  app.close().catch(() => {
    console.error("Studio 終了時の保存または解放に失敗しました");
    process.exitCode = 1;
  });
}
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, shutdown);
