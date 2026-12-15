import { mkdir, rename, rm, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { MAX_PROJECT_BYTES } from "@simpresentary/project";
import {
  bytesHash,
  component,
  directory,
  inputFile,
  MANIFEST,
  publish,
  saveProject,
} from "../dist/index.js";

// The Studio HTTP origin changes on restart. Keep recovery data in private
// user storage, separate from the directory shared with collaborators.
export function draftPath(dir, name) {
  const path = resolve(dir, name ? component(name) : ".");
  const key = process.platform === "win32" ? path.toLowerCase() : path;
  return join(
    homedir(),
    ".simpresentary-studio",
    bytesHash(Buffer.from(key + (name ? "/project" : "/new"))),
  );
}
async function digest(path) {
  return bytesHash(await inputFile(join(path, MANIFEST), MAX_PROJECT_BYTES));
}
export async function recovery(dir, name, disk) {
  const path = draftPath(dir, name);
  const state = { path, base: disk ?? "new" };
  try {
    state.pending = await digest(path);
  } catch (e) {
    if (e.code !== "ENOENT") state.warning = e.message;
  }
  return state;
}

export async function autosave(state, bundle) {
  if (state.pending) return;
  try {
    if (!bundle) {
      if (state.revision) await clearDraft(state.path, state.revision);
      state.revision = undefined;
    } else {
      const parent = dirname(state.path);
      await directory(dirname(parent));
      await mkdir(parent, { mode: 0o700 }).catch((e) => {
        if (e.code !== "EEXIST") throw e;
      });
      const saved = await saveProject(bundle, state.path, state.revision, state.base);
      state.revision = saved.revision;
    }
    state.warning = undefined;
  } catch (e) {
    // Never roll back an accepted edit or report a committed main save as failed.
    state.warning = [e.code, e.message].filter(Boolean).join(" ");
  }
}

// Only retire the matching application-owned cache. Never delete project assets.
export async function clearDraft(path, expected) {
  const lock = join(path, MANIFEST + ".tmp");
  await publish(lock, Buffer.alloc(0));
  const retired = path + "." + crypto.randomUUID();
  try {
    if ((await digest(path)) !== expected) throw Error("復旧用の下書きが変更されました");
    await rename(path, retired);
  } catch (e) {
    await unlink(lock).catch((err) => console.error("cleanup.failed", err));
    throw e;
  }
  await rm(retired, { recursive: true });
}
