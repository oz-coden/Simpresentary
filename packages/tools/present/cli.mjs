import { parseArgs } from "node:util";
import { parseJson } from "@simpresentary/core";
import { inputFile } from "../dist/files.js";
import { openProject } from "../dist/io.js";
import { decodeJsonText } from "../dist/json.js";
import { relayPreferences } from "./preferences.mjs";
import { serve } from "./server.mjs";
import { checkpointStore } from "./storage.mjs";

async function main() {
  const { values } = parseArgs({
    options: {
      project: { type: "string" },
      restore: { type: "string" },
      offline: { type: "boolean" },
    },
  });
  if (!values.project) throw Error("--project にバンドルフォルダーを指定してください");
  const bundle = await openProject(values.project);
  const limit = 128 * 1024 * 1024;
  const checkpoint = values.restore
    ? parseJson(decodeJsonText(await inputFile(values.restore, limit)), limit, 4000000, 140)
    : undefined;
  const { save } = checkpointStore();
  const prefs = await relayPreferences({ offline: values.offline }).read();
  if (prefs.invalid) console.warn("Relay 設定を読み込めません。PC 単独で動作します。");
  const app = await serve(bundle, {
    save,

    checkpoint,
    relay: prefs.config,
  });
  for (const sig of ["SIGINT", "SIGTERM"])
    process.once(sig, () => {
      try {
        save(app.authority.checkpoint());
      } catch (e) {
        console.error("checkpoint.failed", e.code ?? "", e.message);
        process.exitCode = 1;
      }
      void app.close();
    });
  console.log("Presenter（本人専用・10分以内に開く）", app.presenter);
}
main().catch((e) => {
  console.error("発表を開始できません", e.code ?? "", e.message);
  process.exitCode = 1;
});
