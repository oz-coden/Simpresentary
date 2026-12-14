import { mkdtempSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { RootReader } from "../dist/io.js";
import { checkpointDirectory, localPath as resolve } from "../dist/windows.js";
export async function read(file, max = 1048576) {
  const root = await RootReader.create(dirname(resolve(file)));
  try {
    return await root.readName(basename(file), max);
  } finally {
    await root.close();
  }
}
export function checkpointStore() {
  const limit = 128 * 1024 * 1024;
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
  return { save, onClose: () => win?.close() };
}
