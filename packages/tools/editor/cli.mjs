import { basename, dirname } from "node:path";
import { parseArgs } from "node:util";
import { localPath } from "../dist/windows.js";
import { settings } from "../present/relay.mjs";
import { editor } from "./server.mjs";

const { values: v } = parseArgs({
  options: Object.fromEntries(["dir", "project"].map((k) => [k, { type: "string" }])),
});
if (v.dir && v.project) throw Error("options");
const path = v.project && localPath(v.project);
const dir = path ? dirname(path) : localPath(v.dir ?? process.cwd());
const app = await editor({
  dir,
  name: path && basename(path),
  presentation: {
    relay: settings(),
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
