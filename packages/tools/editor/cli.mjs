import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { bundleRoot, localPath } from "../dist/index.js";
import { relayPreferences } from "../present/preferences.mjs";
import { openStudio, pickWindowsProject, recentProjects } from "./launch.mjs";
import { editor } from "./server.mjs";

const { values: v } = parseArgs({
  options: {
    dir: { type: "string" },
    project: { type: "string" },
    home: { type: "boolean" },
    "no-browser": { type: "boolean" },
    offline: { type: "boolean" },
  },
});
if (v.dir && v.project) throw Error("options");
const path = v.project && bundleRoot(v.project);
const defaultHome = v.home && !path && v.dir === undefined;
const dir = path
  ? dirname(path)
  : localPath(
      v.dir ?? (defaultHome ? join(homedir(), "Simpresentary", "projects") : process.cwd()),
    );
if (defaultHome) await mkdir(dir, { recursive: true, mode: 0o700 });
const app = await editor({
  dir,
  name: path && basename(path),
  preferences: relayPreferences({ offline: v.offline }),
  launcher: {
    home: !!v.home && !path,
    recent: recentProjects(dir),
    pick: process.platform === "win32" ? pickWindowsProject : undefined,
    recentFor: recentProjects,
  },
});
console.log("作業フォルダー", dir);
console.log("編集 URL（本人専用・共有不可）", app.url);
if (v.home && !v["no-browser"]) openStudio(app.url);
function shutdown() {
  app.close().catch((e) => {
    console.error("Studio 終了時の保存または解放に失敗しました", e.code ?? "", e.message);
    process.exitCode = 1;
  });
}
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, shutdown);
