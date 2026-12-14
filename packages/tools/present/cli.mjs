import { basename, dirname } from "node:path";
import { parseArgs } from "node:util";
import { parseJson } from "@simpresentary/core";
import { loadDirectory } from "../dist/io.js";
import { decodeJsonText } from "../dist/json.js";
import { localPath as resolve } from "../dist/windows.js";
import { settings } from "./relay.mjs";
import { serve } from "./server.mjs";
import { checkpointStore, read } from "./storage.mjs";

async function main() {
  const { values } = parseArgs({
    options: Object.fromEntries(["project", "restore", "seed"].map((k) => [k, { type: "string" }])),
  });
  if (!values.project) throw Error("options");
  const path = resolve(values.project);
  const bundle = await loadDirectory(dirname(path), basename(path));
  const limit = 128 * 1024 * 1024;
  const checkpoint = values.restore
    ? parseJson(decodeJsonText(await read(values.restore, limit)), limit, 4000000, 140)
    : undefined;
  if (values.restore && (!checkpoint?.snapshot || !Array.isArray(checkpoint.lines)))
    throw Error("checkpoint.invalid");
  const { save, onClose } = checkpointStore();
  const app = await serve(bundle, {
    save,
    onClose,
    checkpoint,
    relay: settings(),
    seed: Number(values.seed ?? 1),
  });
  for (const sig of ["SIGINT", "SIGTERM"])
    process.once(sig, () => {
      try {
        save(app.authority.checkpoint());
      } catch {
        console.error("checkpoint.failed");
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
