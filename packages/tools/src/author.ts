import { randomUUID } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type CompiledProject, createRuntime, fail, type Json } from "@simpresentary/core";
import { applyPatch, loadProject, projectJson, safeRelativePath } from "@simpresentary/project";
import { japanese } from "./helper.js";
import { bytesHash, loadAssets, loadDirectory, RootReader } from "./io.js";
import { LinuxReader } from "./linux-reader.js";
import { renderCapture } from "./render.js";
import { component, localPath, WindowsReader } from "./windows.js";

export async function directory(path: string) {
  return process.platform === "win32"
    ? new WindowsReader(localPath(path))
    : LinuxReader.create(path);
}
export async function inputFile(path: string, max = 128 * 1024 * 1024) {
  const file = localPath(path),
    dir = await RootReader.create(dirname(file));
  try {
    return await dir.read(basename(file), max);
  } finally {
    await dir.close();
  }
}
export const jsonBytes = (x: unknown) => Buffer.from(JSON.stringify(x, null, 2) + "\n");
export async function publish(path: string, data: Buffer) {
  const file = localPath(path),
    dir = await directory(dirname(file));
  try {
    await dir.publish(component(basename(file)), data);
  } finally {
    await dir.close();
  }
}
export async function openProject(path: string) {
  const file = localPath(path);
  return loadDirectory(dirname(file), basename(file));
}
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
  const result =
    patch === undefined ? { project, changes: [], dryRun } : applyPatch(project, patch, { dryRun });
  const reader = await RootReader.create(root);
  try {
    const bundle = { project: result.project, packets: await loadAssets(result.project, reader) };
    const { metadata } = await renderCapture(bundle, {
      seed,
      timeUs: 0,
      options: { width: 960, height: 540, dpr: 1 },
    });
    return {
      bundle,
      report: {
        changes: result.changes,
        beforeHash: project.hash,
        afterHash: result.project.hash,
        dryRun,
        diagnostics: metadata.diagnostics,
        uninspected: metadata.uninspected,
      },
    };
  } finally {
    await reader.close();
  }
}
export const sampleRoot = fileURLToPath(new URL("../../../examples/phase4/", import.meta.url));
export async function initialize(project: CompiledProject, seed: number) {
  return revision(project, undefined, sampleRoot, false, seed);
}
export async function serialize(project: CompiledProject, split: boolean) {
  const manifest = projectJson(project) as Record<string, Json>;
  const files = new Map<string, string>();
  const tag = randomUUID();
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
        const name = tag + "-" + key + "-" + names.length + ".json";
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
  const text = JSON.stringify(manifest) + "\n";
  const loaded = await loadProject(
    text,
    async (p) => files.get(p) ?? fail("save.part", "Missing part"),
  );
  if (loaded.hash !== project.hash) fail("save.hash", "Serialization changed meaning");
  return { text, files };
}
// Immutable revisions. Only the manifest makes parts reachable. Dependencies may be shared.
export async function saveProject(
  bundle: Awaited<ReturnType<typeof loadDirectory>>,
  path: string,
  split = false,
) {
  const file = localPath(path),
    root = dirname(file),
    name = component(safeRelativePath(basename(file)));
  if (!name.endsWith(".json")) fail("save.name", "Use a new .json manifest");
  const { files, text } = await serialize(bundle.project, split);
  const dir = await directory(root),
    outputs: string[] = [];
  async function ensure(folder: typeof dir, key: string, data: Buffer) {
    try {
      await folder.publish(key, data);
      outputs.push(folder.path === root ? key : "assets/" + key);
    } catch (error) {
      const existing = await folder.read(key);
      if (!existing.equals(data)) throw error;
    }
  }
  try {
    if (bundle.packets.length) {
      await dir.assets();
      const assets = await directory(join(root, "assets"));
      try {
        for (const asset of bundle.project.definition.assets) {
          const packet = bundle.packets.find((p) => p.id === asset.id);
          if (!packet) fail("save.asset", "Missing packet");
          const data = Buffer.from(packet.base64, "base64");
          if (bytesHash(data) !== asset.sha256) fail("asset.hash", "Invalid packet");
          await ensure(assets, basename(asset.path), data);
          if (asset.sha256 === japanese.sha256)
            await ensure(
              dir,
              "FONT-LICENSE.txt",
              await inputFile(join(sampleRoot, "FONT-LICENSE.txt")),
            );
        }
      } finally {
        await assets.close();
      }
    }
    for (const [key, value] of files) {
      await dir.publish(key, Buffer.from(value));
      outputs.push(key);
    }
    const checked = await loadProject(text, async (p) =>
      (await dir.read(p, 4 * 1024 * 1024)).toString(),
    );
    if (checked.hash !== bundle.project.hash) fail("save.hash", "Staged revision changed");
    await loadAssets(checked, dir);
    await dir.publish(name, Buffer.from(text));
    return [...outputs, name];
  } catch (error) {
    throw Object.assign(error as Error, { outputs });
  } finally {
    await dir.close();
  }
}
