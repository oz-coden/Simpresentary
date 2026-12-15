import { mkdir, rename, rm } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type CompiledProject, createRuntime, fail, type Json } from "@simpresentary/core";
import { applyPatch, compileProject, loadProject, projectJson } from "@simpresentary/project";
import { component, directory, inputFile, localPath, publish, rootReader } from "./files.js";
import { japanese } from "./helper.js";
import { bytesHash, loadAssets, type loadDirectory, MANIFEST } from "./io.js";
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
export async function serialize(project: CompiledProject, split: boolean) {
  const manifest = projectJson(project) as Record<string, Json>;
  const files = new Map<string, string>();

  if (split)
    for (const key of [
      "objects",
      "states",
      "animations",
      "variables",
      "events",
      "visuals",
      "notes",
      "assets",
    ]) {
      const entries = manifest[key];
      if (!Array.isArray(entries) || !entries.length) continue;
      const names: string[] = [];
      let chunk: string[] = [],
        bytes = 2;
      function flush() {
        const name = key + "-" + names.length + ".json";
        names.push(name);
        files.set(name, "[" + chunk.join(",") + "]");
        chunk = [];
        bytes = 2;
      }
      for (const entity of entries) {
        const line = JSON.stringify(entity),
          size = Buffer.byteLength(line) + 1;
        if (bytes + size > 4 * 1024 * 1024 && chunk.length) flush();
        chunk.push(line);
        bytes += size;
      }
      flush();
      manifest[key] = { files: names };
    }
  const text = JSON.stringify(manifest, null, 2) + "\n";
  const loaded = await loadProject(
    text,
    async (p) => files.get(p) ?? fail("save.part", "Missing part"),
  );
  if (loaded.hash !== project.hash) fail("save.hash", "Serialization changed meaning");
  return { text, files };
}
// A newly reserved directory belongs to this save. Publish its manifest last.
export async function saveProject(
  bundle: Awaited<ReturnType<typeof loadDirectory>>,
  path: string,
  split = false,
) {
  const root = localPath(path);
  component(basename(root));
  if (basename(root) === MANIFEST) fail("save.name", "Select a new bundle directory");
  await directory(dirname(root));
  const { files, text } = await serialize(bundle.project, split);
  const outputs: string[] = [];
  try {
    await mkdir(root, { mode: 0o700 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST")
      fail("save.exists", "Choose a new bundle directory: " + root);
    throw e;
  }
  try {
    const write = async (name: string, data: Buffer) => {
      await publish(join(root, name), data);
      outputs.push(name);
    };
    const packets = new Map(bundle.packets.map((p) => [p.id, p]));
    const written = new Set<string>();
    if (bundle.project.definition.assets.length) await mkdir(join(root, "assets"), { mode: 0o700 });
    for (const a of bundle.project.definition.assets) {
      const packet = packets.get(a.id);
      if (!packet || packet.sha256 !== a.sha256 || packet.mime !== a.mime)
        fail("save.asset", "Missing or inconsistent packet: " + a.id);
      if (written.has(a.path)) continue;
      const bytes = Buffer.from(packet.base64, "base64");
      if (bytes.length !== a.bytes || bytesHash(bytes) !== a.sha256)
        fail("asset.hash", "Invalid packet: " + a.id);
      await write(a.path, bytes);
      written.add(a.path);
    }
    if (bundle.project.definition.assets.some((a) => sampleFonts.has(a.sha256)))
      await write("FONT-LICENSE.txt", await inputFile(join(sampleRoot, "FONT-LICENSE.txt")));
    for (const [key, value] of files) await write(key, Buffer.from(value));
    await loadAssets(bundle.project, rootReader(root));
    const temp = join(root, MANIFEST + ".tmp");
    await publish(temp, Buffer.from(text));
    await rename(temp, join(root, MANIFEST));
    return [...outputs, MANIFEST];
  } catch (error) {
    await rm(root, { recursive: true, force: true }).catch((e) =>
      console.error("cleanup.failed", e.code, e.message),
    );
    throw error;
  }
}
