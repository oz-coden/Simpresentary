import { join } from "node:path";
import { applyPatch, compileProject } from "@simpresentary/project";
import {
  arrow,
  assertCaptureViewport,
  assetTypes,
  bytesHash,
  camera,
  component,
  flow,
  focus,
  image,
  inputFile,
  loadAssets,
  loadBackup,
  loadDirectory,
  minimal,
  motion,
  rect,
  renderCapture,
  reveal,
  rootReader,
  sampleRoot,
  saveCapture,
  saveProject,
  text,
} from "../dist/index.js";
import { operations, origin } from "../dist/plan.js";

import { serve } from "../present/server.mjs";
import { checkpointStore } from "../present/storage.mjs";
import { autosave, clearDraft, draftPath, recovery } from "./recovery.mjs";

const MB = 1024 * 1024;
const size = (x) => Buffer.byteLength(JSON.stringify(x));
const revision = (b) => ({ ...b, size: size(b.project) });
async function blank(options) {
  const project = compileProject(minimal(options));
  return { project, packets: await loadAssets(project, rootReader(sampleRoot)) };
}
function preset(def, { kind, id, target, property, from, to, durationUs, assetId, fontId }) {
  const { width, height } = def.logicalViewport,
    x = width * 0.32,
    y = height * 0.42;
  const factory = {
    rect: () => rect(id, x, y, width * 0.28, height * 0.2, "#4169e1"),
    arrow: () => arrow(id, x, y, width * 0.2, "#4169e1"),
    text: () => text(id, "テキスト", x, y, width * 0.48, 42, "#15294a", fontId),
    camera: () => camera(width / 2, height / 2),
    image: () =>
      image(
        id,
        assetId,
        { x, y, width: 320, height: 180 },
        def.assets.find((a) => a.id === assetId)?.mime === "image/svg+xml" ? "svg" : "image",
      ),
    reveal: () => reveal(id, target, durationUs),
    focus: () => ({ ...focus(id, from, to, durationUs), targetId: target }),
    flow: () => flow(id, target, from, to, durationUs),
    motion: () => motion(id, target, property, from, to, durationUs),
  };
  if (!Object.hasOwn(factory, kind)) throw Error("preset.unknown");
  const value = factory[kind]();
  const collection = value.tracks ? "animations" : "objects";
  if (collection === "objects" && kind !== "camera") {
    value.space = "screen";
    value.order = def.objects.reduce((n, o) => Math.max(n, o.order ?? 0), 0) + 1;
  }
  return { op: "add", collection, id: value.id, value };
}
function assetOp({ suffix, data, id, license }) {
  if (suffix === "jpeg") suffix = "jpg";
  const mime = assetTypes.get(suffix);
  if (!mime) throw Error("asset.type");
  const bytes = Buffer.from(data, "base64"),
    sha256 = bytesHash(bytes);
  if (bytes.length > 32 * MB) throw Error("asset.budget");
  const value = {
    id,
    path: "assets/" + sha256 + "." + suffix,
    mime,
    bytes: bytes.length,
    sha256,
    license,
    ...(mime.startsWith("font/") ? { fontFamily: "Studio " + id } : {}),
  };
  return { bytes, operation: { op: "add", collection: "assets", id, value } };
}
async function packetsFor(current, project, extra) {
  if (
    JSON.stringify(current.project.definition.assets) === JSON.stringify(project.definition.assets)
  )
    return current.packets;
  const bytes = new Map(current.packets.map((p) => [p.sha256, p.base64]));
  const paths = new Map(project.definition.assets.map((a) => [a.path, a.sha256]));
  if (extra) bytes.set(bytesHash(extra), extra.toString("base64"));
  const validated = await loadAssets(project, {
    read: async (path) => {
      const data = bytes.get(paths.get(path));
      if (!data) throw Error("先に素材を読み込んでください");
      return Buffer.from(data, "base64");
    },
  });
  const previous = new Map(current.packets.map((p) => [p.id, p]));
  return validated.map((p) => {
    const prior = previous.get(p.id);
    return prior?.sha256 === p.sha256 && prior.mime === p.mime && prior.fontFamily === p.fontFamily
      ? prior
      : p;
  });
}
// Revisions share immutable asset packets. Bound historical payload separately from the open project.
function trim(current, past, future) {
  let sum = 0;
  const seen = new Set(current.packets);
  const stack = past.length ? past : future;
  for (const item of [...past, ...future]) {
    sum += item.size;
    for (const p of item.packets)
      if (!seen.has(p)) {
        seen.add(p);
        sum += size(p);
      }
  }
  if (past.length + future.length > 80 || sum > 64 * MB) {
    stack.shift();
    trim(current, past, future);
  }
}
export async function workspace({ dir, name, presentation = {} }) {
  let current = revision(name ? await loadDirectory(join(dir, component(name))) : await blank());
  let saved = name ? current.project.hash : null,
    disk = current.revision,
    draft = await recovery(dir, name, disk),
    version = 0,
    live,
    liveHash,
    store;
  const lifetime = new AbortController();
  let active, closing;
  const past = [],
    future = [];
  async function stop() {
    if (live) {
      await live.close();
      live = undefined;
      liveHash = undefined;
    }
  }
  async function routeInput(r) {
    if (!["seed", "log", "snapshot"].includes(r.kind) || r.timeUs > 86400000000)
      throw Error("route.invalid");
    const source = await origin(
      r.kind === "seed" ? { seed: String(r.seed) } : { [r.kind]: join(dir, component(r.file)) },
    );
    return {
      source,
      input: {
        ...source,
        operations: operations(r.operations),
        timeUs: r.timeUs,
        logicalOnly: !!r.logicalOnly,
        throughRoot: r.throughRoot,
        maxVisits: 256,
        review: true,
      },
    };
  }
  // Studio owns SIGINT/SIGTERM. Playwright must not exit the process mid-drain.
  const render = (input) => renderCapture(current, input, { handleSignals: false });
  async function command(q) {
    const { project } = current,
      hash = project.hash;
    if (q.op !== "read" && q.version !== version)
      throw Error("別のタブで更新されました。再読込してください");
    if (q.projectHash !== undefined && hash !== q.projectHash) throw Error("editor.revision");
    const previousPackets = current.packets;
    let result = {};
    switch (q.op) {
      case "read":
        break;
      case "discardDraft": {
        if (!draft.pending) throw Error("復旧待ちの下書きがありません");
        await clearDraft(draft.path, draft.pending);
        draft.pending = undefined;
        if (saved !== hash) await autosave(draft, current);
        break;
      }
      case "open":
      case "new":
      case "recover": {
        if (saved !== hash && !q.discard) throw Error("未保存の変更があります");
        const recovering = q.op === "recover";
        const source = q.op === "new" ? null : recovering && !q.name ? null : component(q.name);
        const fromDraft = recovering && q.source === "draft";
        const fresh = fromDraft
          ? await loadDirectory(draftPath(dir, source))
          : source
            ? await (recovering ? loadBackup : loadDirectory)(join(dir, source))
            : q.op === "new"
              ? await blank(q.options)
              : null;
        if (!fresh) throw Error("バックアップ元のフォルダー名が必要です");
        const base = fromDraft
          ? (await inputFile(join(draftPath(dir, source), "base.sha256"), 64)).toString()
          : undefined;
        // Retire our own discarded draft only after the replacement opened.
        if (!recovering && q.discard) await autosave(draft, null);
        // Only an already-open project has a trusted baseline for Ctrl+S.
        if (!recovering || source !== (name ?? null)) {
          name = recovering ? null : source;
          disk = name ? fresh.revision : undefined;
          saved = name ? fresh.project.hash : null;
          draft = await recovery(dir, name, disk);
        }
        if (fromDraft && draft.path === draftPath(dir, source)) {
          draft.base = base;
          draft.pending = undefined;
          draft.revision = fresh.revision;
          draft.warning = undefined;
        }
        current = revision(fresh);
        past.length = future.length = 0;
        break;
      }
      case "patch":
      case "preset":
      case "asset": {
        const asset = q.op === "asset" ? assetOp(q) : null;
        const patch =
          q.op === "patch"
            ? q.patch
            : { baseHash: hash, operations: [asset?.operation ?? preset(project.definition, q)] };
        const next = applyPatch(project, patch).project;
        if (next.hash === hash) break;
        const packets = await packetsFor(current, next, asset?.bytes);
        const candidate = revision({ project: next, packets });
        future.length = 0;
        past.push(current);
        current = candidate;
        break;
      }
      case "undo":
      case "redo": {
        const [source, dest] = q.op === "undo" ? [past, future] : [future, past];
        if (!source.length) throw Error("履歴がありません");
        dest.push(current);
        current = source.pop();
        break;
      }
      case "save": {
        const create = q.name !== undefined;
        const target = component(create ? q.name : name);
        const path = join(dir, target);
        if (!create && draft.base !== disk)
          throw Object.assign(
            new Error("競合 • 下書きの作成後に本体が変更されました。名前を付けて保存してください"),
            { code: "save.conflict" },
          );
        let output;
        try {
          output = await saveProject(current, path, create ? undefined : disk);
        } catch (cause) {
          if (create) throw cause;
          throw Object.assign(
            new Error(
              "上書きできません。競合や素材を確認し、必要なら名前を付けて保存してください。 " +
                cause.message,
              { cause },
            ),
            { code: cause.code },
          );
        }
        disk = output.revision;
        saved = hash;
        await autosave(draft, null);
        draft.base = disk;
        if (create) {
          name = target;
          draft = await recovery(dir, name, disk);
        }
        break;
      }
      case "route":
        return { origin: (await routeInput(q.route)).source };
      case "capture": {
        if (typeof q.name !== "string" || !q.name.endsWith(".png")) throw Error("PNG 名が必要です");
        const path = join(dir, component(q.name));
        assertCaptureViewport(q.options);
        const { source, input } = await routeInput(q.route);
        if (source.originHash !== q.route.origin?.originHash) throw Error("route.conflict");
        const { png, metadata } = await render({ ...input, options: q.options });
        await saveCapture(path, png, metadata);
        return { metadata };
      }
      case "start": {
        if (live?.ended) await stop();
        if (live) throw Error("既に発表中です");
        lifetime.signal.throwIfAborted();
        store = { ...checkpointStore(), ...presentation, signal: lifetime.signal };
        const candidate = await serve(current, store);
        if (lifetime.signal.aborted) {
          await candidate.close();
          lifetime.signal.throwIfAborted();
        }
        live = candidate;
        liveHash = hash;
        result = { presenter: live.presenter };
        break;
      }
      case "stop":
        await stop();
        break;
      default:
        throw Error("editor.command");
    }
    if (["patch", "preset", "asset", "undo", "redo", "new", "recover"].includes(q.op))
      await autosave(draft, saved === current.project.hash ? null : current);
    if (q.op !== "read") version++;
    trim(current, past, future);
    return {
      version,
      project: current.project,
      packets: q.op === "read" || current.packets !== previousPackets ? current.packets : undefined,
      name,
      pendingDraft: !!draft.pending,
      draftWarning: draft.warning,
      autosaved: !!draft.revision && !draft.warning,
      dirty: saved !== current.project.hash,
      undo: past.length,
      redo: future.length,
      liveHash: live?.ended ? undefined : liveHash,
      ...result,
    };
  }
  return {
    async command(q) {
      lifetime.signal.throwIfAborted();
      if (active) throw Error("editor.busy");
      active = command(q);
      try {
        return await active;
      } finally {
        active = undefined;
      }
    },
    stop,
    close() {
      if (!closing) {
        lifetime.abort(Error("editor.closed"));
        closing = drain();
      }
      return closing;
    },
  };
  async function drain() {
    // The caller observes command errors. Always release the live Session as well.
    await active?.catch(() => {});
    if (live) {
      try {
        if (!live.ended) store.save(live.authority.checkpoint());
      } finally {
        await stop();
      }
    }
  }
}
