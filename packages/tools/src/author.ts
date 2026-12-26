import { mkdir, rename, rm, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { type CompiledProject, canonical, fail } from "@simpresentary/core";
import { MAX_PROJECT_BYTES, parseProject, revisionText } from "@simpresentary/project";
import { component, directory, inputFile, localPath, publish } from "./files.js";

import { BACKUP, bytesHash, MANIFEST } from "./io.js";
import { decodeJsonText } from "./json.js";
import { type Bundle, ensureAssets } from "./save-assets.js";
export const jsonBytes = (x: unknown) => Buffer.from(`${JSON.stringify(x, null, 2)}\n`);

function serialize(project: CompiledProject) {
  const validated = revisionText(project);
  const data = Buffer.from(validated ?? canonical(project.definition, MAX_PROJECT_BYTES));
  const revision = bytesHash(data);
  if (
    revision !== project.hash ||
    (!validated && parseProject(data.toString()).hash !== project.hash)
  )
    fail("save.hash", "Serialization changed meaning");
  return { data, revision };
}

const exists = (e: unknown) => (e as NodeJS.ErrnoException).code === "EEXIST";
async function checkRevision(path: string, expected: string) {
  const bytes = await inputFile(path, MAX_PROJECT_BYTES);
  if (bytesHash(bytes) !== expected) fail("save.conflict", "Project changed on disk");
  return bytes;
}

async function backup(root: string, previous: Buffer) {
  const path = join(root, BACKUP);
  try {
    // Refuse links and unrelated contents in the reserved backup slot.
    parseProject(decodeJsonText(await inputFile(path, MAX_PROJECT_BYTES)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const temp = `${path}.tmp`;
  await publish(temp, previous);
  try {
    await rename(temp, path);
  } catch (e) {
    await unlink(temp).catch((err) => console.error("cleanup.failed", err));
    throw e;
  }
}

// Only a newly reserved directory may be removed on failure. The exclusive
// manifest temp serializes cooperating writers until rename commits the save.
export async function saveProject(
  bundle: Bundle,
  path: string,
  expected?: string,
  draftBase?: string,
) {
  const root = localPath(path);
  component(basename(root));
  if (basename(root) === MANIFEST) fail("save.name", "Select a bundle directory");
  const { data, revision } = serialize(bundle.project);
  const fresh = expected === undefined;
  if (fresh) {
    await directory(dirname(root));
    try {
      await mkdir(root, { mode: 0o700 });
    } catch (e) {
      if (exists(e)) fail("save.exists", `Choose a new bundle directory: ${root}`);
      throw e;
    }
  }
  const file = join(root, MANIFEST),
    temp = `${file}.tmp`;
  let staged = false,
    committed = false;
  try {
    try {
      // Keep the exclusive reservation even when no replacement is needed.
      await publish(temp, expected === revision ? Buffer.alloc(0) : data);
      staged = true;
    } catch (e) {
      if (exists(e))
        fail("save.busy", `Save already in progress or leftover temporary file: ${temp}`);
      throw e;
    }
    if (fresh && draftBase) await publish(join(root, "base.sha256"), Buffer.from(draftBase));
    const previous = fresh ? undefined : await checkRevision(file, expected);
    const old =
      previous && !draftBase
        ? previous.equals(data)
          ? bundle.project
          : parseProject(decodeJsonText(previous))
        : undefined;
    const outputs = await ensureAssets(root, bundle, old);
    if (!fresh) {
      await checkRevision(file, expected);
      // Preserve external formatting and the backup when the content is unchanged.
      if (old?.hash === bundle.project.hash || previous?.equals(data))
        return { outputs, revision: expected };
    }
    if (expected === revision) fail("save.conflict", "Project bytes differ");
    if (!fresh && previous && !draftBase) {
      await backup(root, previous);
      await checkRevision(file, expected);
    }
    await rename(temp, file);
    committed = true;
    return { outputs: [...outputs, MANIFEST], revision };
  } finally {
    if (staged && !committed) await unlink(temp).catch((e) => console.error("cleanup.failed", e));
    if (fresh && !committed)
      await rm(root, { recursive: true, force: true }).catch((e) =>
        console.error("cleanup.failed", e),
      );
  }
}
