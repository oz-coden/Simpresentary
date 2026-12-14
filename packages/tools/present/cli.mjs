import { basename, dirname } from "node:path";
import { parseArgs } from "node:util";
import { parseJson } from "@simpresentary/core";
import { loadDirectory } from "../dist/io.js";
import { decodeJsonText } from "../dist/json.js";
import { localPath as resolve } from "../dist/windows.js";
import { serve } from "./server.mjs";
import { checkpointStore, read } from "./storage.mjs";

async function main() {
  const { values } = parseArgs({
    options: Object.fromEntries(
      ["project", "lan", "port", "key", "cert", "restore", "seed"].map((k) => [
        k,
        { type: "string" },
      ]),
    ),
  });
  if (!values.project || (!values.lan && values.port)) throw Error("options");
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
    lan: values.lan,
    port: Number(values.port ?? 8443),
    seed: Number(values.seed ?? 1),
    cert: values.cert ? await read(values.cert) : undefined,
    key: values.key ? await read(values.key) : undefined,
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
