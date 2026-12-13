import { mkdtempSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { parseJson } from "@simpresentary/core";
import { loadDirectory, RootReader } from "../dist/io.js";
import { decodeJsonText } from "../dist/json.js";
import { checkpointDirectory, localPath as resolve } from "../dist/windows.js";
import { serve } from "./server.mjs";

async function read(file, max = 1048576) {
  const root = await RootReader.create(dirname(resolve(file)));
  try {
    return await root.readName(basename(file), max);
  } finally {
    await root.close();
  }
}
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
  let directory, win;
  function save(value) {
    const data = JSON.stringify(value);
    if (Buffer.byteLength(data) > limit) throw Error("checkpoint.budget");
    if (process.platform === "win32") {
      try {
        win ??= checkpointDirectory(homedir());
        win.save(data);
        console.error("Checkpoint", win.file);
        return;
      } catch (e) {
        console.error("checkpoint.failed", e.code, e.message);
        throw e;
      }
    }
    directory ??= mkdtempSync(join(homedir(), ".simpresentary-"));
    const file = join(directory, "checkpoint.json");
    const temp = file + "." + crypto.randomUUID();
    try {
      writeFileSync(temp, data, { mode: 0o600, flag: "wx", flush: true });
      renameSync(temp, file);
    } catch (error) {
      try {
        unlinkSync(temp);
      } catch {}
      throw error;
    }
    console.error("Checkpoint", file);
  }
  const app = await serve(bundle, {
    save,
    onClose: () => win?.close(),
    checkpoint,
    lan: values.lan,
    port: Number(values.port ?? 8443),
    seed: Number(values.seed ?? 1),
    cert: values.cert ? await read(values.cert) : undefined,
    key: values.key ? await read(values.key) : undefined,
  });
  console.log("Presenter（本人専用・10分以内に開く）", app.presenter);
  for (const sig of ["SIGINT", "SIGTERM"])
    process.once(sig, () => {
      try {
        save(app.authority.checkpoint());
      } catch {
        console.error("checkpoint.failed");
      }
      void app.close();
    });
}
main().catch((e) => {
  console.error("発表を開始できません", e.code ?? "", e.message);
  process.exitCode = 1;
});
