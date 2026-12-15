import { mkdir, rename, rm, unlink } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type CompiledProject, createRuntime, fail, type Json } from "@simpresentary/core";
import {
  applyPatch,
  compileProject,
  MAX_PROJECT_BYTES,
  parseProject,
  projectJson,
} from "@simpresentary/project";
import { component, directory, inputFile, localPath, publish, rootReader } from "./files.js";
import { japanese } from "./helper.js";
import { BACKUP, bytesHash, loadAssets, type loadDirectory, MANIFEST } from "./io.js";
import { decodeJsonText } from "./json.js";
export const jsonBytes = (x: unknown) => Buffer.from(JSON.stringify(x, null, 2) + "\n");
export function inspect(project: CompiledProject, seed: number, kind?: string, id?: string) {
  const d = project.definition,
    r = createRuntime(project, { seed });
  const base = {
    projectId: d.projectId,
    projectHash: project.hash,
    logicalHash: r.stateHash(),
    entryStateId: d.entryStateId,
    viewport: d.logicalViewport,
    initial: r.status(),
    diagnostics: [],
    scope: "private definitions and initial runtime",
    uninspected: ["browser readiness", "guard outcomes", "future visits"],
  };
  const graph = d.states.flatMap((s) =>
    s.transitions.map((t) => ({
      from: s.id,
      id: t.id,
      event: t.event,
      target: t.target ?? s.id,
      guarded: !!t.guard,
      priority: t.priority,
      kind: "candidate",
    })),
  );
  const lists = {
    objects: d.objects,
    animations: d.animations,
    assets: d.assets,
    states: d.states,
    camera: d.objects.filter((o) => o.kind === "camera"),
    events: d.events,
    visuals: d.visuals,
    variables: d.variables,
    notes: d.notes.map((n) => ({ id: n.id, hasScript: !!n.script })),
    graph,
  };
  if (!kind && !id)
    return {
      ...base,
      ...lists,
      states: d.states.map((s) => s.id),
      notesByState: d.states.map((s) => [s.id, s.notesRef ?? null]),
    };
  if (kind === "summary" && !id) return base;
  if (!kind || !Object.hasOwn(lists, kind)) fail("inspect.kind", "Select a collection with --kind");
  const entries = lists[kind as keyof typeof lists].filter((o) => id === undefined || o.id === id);
  if (id !== undefined && !entries.length) fail("inspect.missing", "Unknown ID in " + kind);
  return { ...base, kind, entries };
}
export async function revision(
  project: CompiledProject,
  patch: Parameters<typeof applyPatch>[1] | undefined,
  root: string,
  dryRun: boolean,
  seed = 1,
) {
  const result = (() => {
    if (patch === undefined) return { project, changes: [], dryRun };
    try {
      return applyPatch(project, patch, { dryRun });
    } catch (e) {
      const targets = Array.isArray(patch?.operations)
        ? patch.operations
            .slice(0, 500)
            .flatMap((op, i) =>
              typeof op?.id === "string" && typeof op?.collection === "string"
                ? [{ path: "/operations/" + i, collection: op.collection, entityId: op.id }]
                : [],
            )
        : [];
      throw Object.assign(e as Error, { targets });
    }
  })();
  const bundle = {
    project: result.project,
    packets: await loadAssets(result.project, rootReader(root)),
  };
  const runtime = createRuntime(result.project, { seed });
  return {
    bundle,
    report: {
      changes: result.changes,
      beforeHash: project.hash,
      afterHash: result.project.hash,
      dryRun,
      logicalHash: runtime.stateHash(),
      diagnostics: [],
      uninspected: ["browser rendering"],
    },
  };
}
export const sampleRoot = fileURLToPath(new URL("../../../examples/phase4/", import.meta.url));
// The shipped font subsets use the same bundled OFL notice.
const sampleFonts = new Set([
  japanese.sha256,
  "be613093b629b3f678cf83e0fa8d8d3420dec847b331421b685ea2627555bccb",
  "dd8ccd4f4d3fadc1917f006c412e724e9b6d4c381fe0b373439822096f382490",
]);
export async function initialize(project: CompiledProject, seed: number, fontPath?: string) {
  if (fontPath === undefined) return revision(project, undefined, sampleRoot, false, seed);
  const suffix = extname(fontPath).slice(1).toLowerCase();
  if (!["otf", "ttf", "woff2"].includes(suffix))
    fail("font.type", "Use a single OTF, TTF or WOFF2");
  const bytes = await inputFile(fontPath, 32 * 1024 * 1024),
    sha256 = bytesHash(bytes);
  const doc = projectJson(project) as Record<string, Json>;
  doc.assets = [
    {
      id: "jp",
      path: "assets/" + sha256 + "." + suffix,
      mime: "font/" + suffix,
      fontFamily: "Author JP",
      sha256,
      bytes: bytes.length,
    },
  ];
  const compiled = compileProject(doc);
  const packets = await loadAssets(compiled, {
    read: async () => bytes,
  });
  return {
    bundle: { project: compiled, packets },
    report: {
      afterHash: compiled.hash,
      logicalHash: createRuntime(compiled, { seed }).stateHash(),
      diagnostics: [],
      uninspected: ["browser rendering"],
    },
  };
}
type Bundle = Pick<Awaited<ReturnType<typeof loadDirectory>>, "project" | "packets">;

function serialize(project: CompiledProject) {
  const doc = projectJson(project);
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
  if (assets.length) {
    const path = join(root, "assets");
    try {
      await mkdir(path, { mode: 0o700 });
    } catch (e) {
      if (!exists(e)) throw e;
      await directory(path);
    }
  }
  const byId = new Map(packets.map((p) => [p.id, p]));
  const seen = new Set<string>();
  for (const a of assets) {
    const packet = byId.get(a.id);
    if (!packet || packet.sha256 !== a.sha256 || packet.mime !== a.mime)
      fail("save.asset", "Missing or inconsistent packet: " + a.id);
    if (seen.has(a.path)) continue;
    seen.add(a.path);
    const bytes = Buffer.from(packet.base64, "base64");
    if (bytes.length !== a.bytes || bytesHash(bytes) !== a.sha256)
      fail("asset.hash", "Invalid packet: " + a.id);
    try {
      await publish(join(root, a.path), bytes);
      outputs.push(a.path);
    } catch (e) {
      if (!exists(e)) throw e;
    }
  }
  if (assets.some((a) => sampleFonts.has(a.sha256))) {
    const notice = "FONT-LICENSE.txt",
      data = await inputFile(join(sampleRoot, notice));
    try {
      await publish(join(root, notice), data);
      outputs.push(notice);
    } catch (e) {
      if (!exists(e)) throw e;
      if (!(await inputFile(join(root, notice), data.length)).equals(data))
        fail("save.license", "Existing font notice differs");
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
  const temp = path + ".tmp";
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
  const data = serialize(bundle.project),
    revision = bytesHash(data);
  const fresh = expected === undefined;
  if (fresh) {
    await directory(dirname(root));
    try {
      await mkdir(root, { mode: 0o700 });
    } catch (e) {
      if (exists(e)) fail("save.exists", "Choose a new bundle directory: " + root);
      throw e;
    }
  }
  const file = join(root, MANIFEST),
    temp = file + ".tmp";
  let staged = false,
    committed = false;
  try {
    try {
      await publish(temp, data);
      staged = true;
    } catch (e) {
      if (exists(e))
        fail("save.busy", "Save already in progress or leftover temporary file: " + temp);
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
