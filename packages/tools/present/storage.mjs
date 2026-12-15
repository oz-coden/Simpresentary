import { lstatSync, mkdirSync, mkdtempSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataParent, studioRoot } from "../user-data.mjs";
export function checkpointStore() {
  const limit = 128 * 1024 * 1024;
  let directory;
  function save(value) {
    const data = JSON.stringify(value);
    if (Buffer.byteLength(data) > limit) throw Error("checkpoint.budget");
    if (!directory) {
      const windows = process.platform === "win32";
      const root = windows ? studioRoot() : dataParent();
      if (windows) {
        mkdirSync(root, { recursive: true, mode: 0o700 });
        if (!lstatSync(root).isDirectory()) throw Error("checkpoint.directory");
      }
      directory = mkdtempSync(join(root, windows ? "session-" : ".simpresentary-"));
    }
    const file = join(directory, "checkpoint.json");
    const temp = file + "." + crypto.randomUUID();
    try {
      writeFileSync(temp, data, { mode: 0o600, flag: "wx", flush: true });
      renameSync(temp, file);
    } catch (error) {
      try {
        unlinkSync(temp);
      } catch (e) {
        if (e.code !== "ENOENT") console.error("cleanup.failed", e.code, e.message);
      }
      throw error;
    }
    console.error("Checkpoint", file);
  }
  return { save };
}
