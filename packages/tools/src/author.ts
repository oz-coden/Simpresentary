import { mkdir, rename, rm, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { type CompiledProject, fail } from "@simpresentary/core";
import { MAX_PROJECT_BYTES, parseProject, revisionText } from "@simpresentary/project";
import { component, directory, inputFile, localPath, publish, rootReader } from "./files.js";

import { BACKUP, bytesHash, loadAssets, type loadDirectory, MANIFEST } from "./io.js";
import { decodeJsonText } from "./json.js";
export const jsonBytes = (x: unknown) => Buffer.from(`${JSON.stringify(x, null, 2)}\n`);
type Bundle = Pick<Awaited<ReturnType<typeof loadDirectory>>, "project" | "packets">;

function serialize(project: CompiledProject) {
  const doc = project.definition;
  const pretty = jsonBytes(doc);
  const data = pretty.length <= MAX_PROJECT_BYTES ? pretty : Buffer.from(JSON.stringify(doc));
  if (parseProject(data.toString()).hash !== project.hash)
    fail("save.hash", "Serialization changed meaning");
  return data;
}

const exists = (e: unknown) => (e as NodeJS.ErrnoException).code === "EEXIST";
async function ensureAssets(root: string, { project, packets }: Bundle) {
  const outputs: string[] = [];
  const assets = project.definition.assets;
  if (!assets.length) return outputs;
  const path = join(root, "assets");
  try {
    await mkdir(path, { mode: 0o700 });
  } catch (e) {
    if (!exists(e)) throw e;
    await directory(path);
  }
  const byId = new Map(packets.map((p) => [p.id, p]));
  const seen = new Set<string>();
  for (const a of assets) {
    const packet = byId.get(a.id);
    if (!packet || packet.sha256 !== a.sha256 || packet.mime !== a.mime)
      fail("save.asset", `Missing or inconsistent packet: ${a.id}`);
    if (seen.has(a.path)) continue;
    seen.add(a.path);
    const bytes = Buffer.from(packet.base64, "base64");
    if (bytes.length !== a.bytes || bytesHash(bytes) !== a.sha256)
      fail("asset.hash", `Invalid packet: ${a.id}`);
    try {
      await publish(join(root, a.path), bytes);
      outputs.push(a.path);
    } catch (e) {
      if (!exists(e)) throw e;
    }
  }
  // Includes existing, previously unused files. Never replace or prune assets.
  await loadAssets(project, rootReader(root));
  return outputs;
}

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
  // Only Studio's immutable, validated snapshots carry their canonical
  // bytes. Manual saves and all external inputs still round-trip the file.
  const draft = draftBase ? revisionText(bundle.project) : undefined;
  const data = draft ? Buffer.from(draft) : serialize(bundle.project),
    revision = bytesHash(data);
  if (draft && revision !== bundle.project.hash) fail("save.hash", "Draft hash mismatch");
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
      await publish(temp, data);
      staged = true;
    } catch (e) {
      if (exists(e))
        fail("save.busy", `Save already in progress or leftover temporary file: ${temp}`);
      throw e;
    }
    if (fresh && draftBase) await publish(join(root, "base.sha256"), Buffer.from(draftBase));
    const previous = fresh ? undefined : await checkRevision(file, expected);
    if (previous && !draftBase)
      await loadAssets(parseProject(decodeJsonText(previous)), rootReader(root));
    const outputs = await ensureAssets(root, bundle);
    if (!fresh) await checkRevision(file, expected);
    if (previous?.equals(data)) return { outputs, revision };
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
