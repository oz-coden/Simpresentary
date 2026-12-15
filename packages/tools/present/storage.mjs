import { mkdtempSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
export function checkpointStore() {
  const limit = 128 * 1024 * 1024;
  let directory;
  function save(value) {
    const data = JSON.stringify(value);
    if (Buffer.byteLength(data) > limit) throw Error("checkpoint.budget");
    directory ??= mkdtempSync(join(homedir(), ".simpresentary-"));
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
