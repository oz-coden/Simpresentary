import { lstat, opendir } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileProject, parseProject } from "@simpresentary/project";
import { applyChange, difference } from "../../project/edits.mjs";
import { handout } from "../dist/handout.js";
import {
  assetTypes,
  bytesHash,
  component,
  inputFile,
  loadAssets,
  loadBackup,
  loadDirectory,
  localPath,
  MANIFEST,
  saveProject,
  validatePacketFonts,
} from "../dist/index.js";
import { publicPreferences } from "../present/preferences.mjs";
import { serve } from "../present/server.mjs";
import { checkpointStore } from "../present/storage.mjs";
import { autosave, clearDraft, draftPath, recovery } from "./recovery.mjs";

const MB = 1024 * 1024;
const size = (x) => Buffer.byteLength(JSON.stringify(x));
const revision = (b) => ({ ...b, size: size(b.project) });
async function blank() {
  return {
    project: compileProject({
      projectId: "presentation",
      scenes: [
        {
          id: "intro",
          objects: [{ id: "title", kind: "text", text: "タイトル", x: 120, y: 400, fontSize: 80 }],
          steps: [],
          notes: "",
        },
      ],
    }),
    packets: [],
  };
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
    path: `assets/${sha256}.${suffix}`,
    mime,
    bytes: bytes.length,
    sha256,
    ...(license ? { license } : {}),
    ...(mime.startsWith("font/") ? { fontFamily: `Studio ${id}` } : {}),
  };
  return { bytes, value };
}
async function packetsFor(current, project, extra) {
  if (
    JSON.stringify(current.project.definition.assets) === JSON.stringify(project.definition.assets)
  ) {
    validatePacketFonts(project, current.packets);
    return current.packets;
  }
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
export async function workspace({ dir, name, presentation = {}, preferences, launcher }) {
  let current = revision(name ? await loadDirectory(join(dir, component(name))) : await blank());
  let prefs = await preferences?.read();
  let recent = launcher?.recent;
  let names = await recent?.list();
  async function remember() {
    if (recent && name) names = await recent.remember(name).catch(() => names);
  }
  await remember();
  let saved = current.project.hash,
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
  const activePresentation = () => (live?.ended ? undefined : liveHash);
  async function stop() {
    if (live) {
      await live.close();
      live = undefined;
      liveHash = undefined;
    }
  }
  async function command(q) {
    const { project } = current,
      hash = project.hash;
    if (q.op !== "read" && q.version !== version)
      throw Error("別のタブで更新されました。再読込してください");
    if (q.projectHash !== undefined && hash !== q.projectHash) throw Error("editor.revision");
    if (
      q.change !== undefined &&
      (q.op !== "edit" || q.json !== undefined || q.projectHash !== hash)
    )
      throw Error("editor.change");
    const previousPackets = current.packets;
    let result = {};
    switch (q.op) {
      case "listProjects": {
        const projects = [];
        for await (const entry of await opendir(dir)) {
          if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
          try {
            const path = join(dir, component(entry.name), "project.simpresentary.json");
            if ((await lstat(path)).isFile()) projects.push(entry.name);
          } catch {
            // An unrelated, inaccessible or incomplete folder is not a project.
          }
        }
        return {
          folder: dir,
          projects: projects.sort(new Intl.Collator("ja", { numeric: true }).compare),
        };
      }
      case "handout":
        return handout(current);
      case "read":
        break;
      case "setRelay":
      case "clearRelay": {
        if (!preferences) throw Error("設定は利用できません");
        if (live && !live.ended) throw Error("発表終了後に接続設定を変更してください");
        prefs = await preferences.change(q.op, q.origin, q.secret);
        break;
      }
      case "discardDraft": {
        if (!draft.pending) throw Error("復旧待ちの下書きがありません");
        await clearDraft(draft.path, draft.pending);
        draft.pending = undefined;
        if (saved !== hash) await autosave(draft, current);
        break;
      }
      case "pickFile":
      case "open":
      case "new":
      case "recover": {
        if (saved !== hash && !q.discard) throw Error("未保存の変更があります");
        const recovering = q.op === "recover";
        let nextDir = dir;
        let selected;
        if (q.op === "pickFile") {
          if (!launcher?.pick) throw Error("この環境ではファイル選択を利用できません");
          const file = await launcher.pick(dir, lifetime.signal);
          lifetime.signal.throwIfAborted();
          if (!file) return { cancelled: true };
          if (!isAbsolute(file) || basename(file).toLowerCase() !== MANIFEST)
            throw Error("project.simpresentary.json を選択してください");
          const root = dirname(localPath(file));
          selected = component(basename(root));
          nextDir = dirname(root);
        }
        const source =
          selected ?? (q.op === "new" ? null : recovering && !q.name ? null : component(q.name));
        const fromDraft = recovering && q.source === "draft";
        const fresh = fromDraft
          ? await loadDirectory(draftPath(dir, source))
          : source
            ? await (recovering ? loadBackup : loadDirectory)(join(nextDir, source))
            : q.op === "new"
              ? q.example === true
                ? await loadDirectory(
                    fileURLToPath(new URL("../../../examples/network", import.meta.url)),
                  )
                : await blank()
              : null;
        if (!fresh) throw Error("バックアップ元のフォルダー名が必要です");
        const base = fromDraft
          ? (await inputFile(join(draftPath(dir, source), "base.sha256"), 64)).toString()
          : undefined;
        if (dir !== nextDir) {
          const nextRecent = launcher.recentFor(nextDir);
          names = await nextRecent.list();
          recent = nextRecent;
          dir = nextDir;
        }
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
      case "edit":
      case "asset": {
        const asset = q.op === "asset" ? assetOp(q) : null;
        const next = asset
          ? compileProject({
              ...project.definition,
              assets: [...project.definition.assets, asset.value],
            })
          : q.change !== undefined
            ? compileProject(applyChange(project.definition, q.change))
            : parseProject(q.json);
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
      case "start": {
        if (live?.ended) await stop();
        if (live) throw Error("既に発表中です");
        lifetime.signal.throwIfAborted();
        if (preferences) prefs = await preferences.read();
        store = {
          ...checkpointStore(),
          ...presentation,
          ...(prefs ? { relay: prefs.config } : {}),
          signal: lifetime.signal,
        };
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
    if (["edit", "asset", "undo", "redo", "new", "recover"].includes(q.op))
      await autosave(draft, saved === current.project.hash ? null : current);
    if (q.op !== "read") version++;
    if (q.op === "pickFile" || q.op === "open" || q.op === "save") await remember();
    trim(current, past, future);
    const compact =
      q.compact === true &&
      q.projectHash === hash &&
      !["read", "new", "open", "pickFile", "recover"].includes(q.op) &&
      q.json === undefined;
    return {
      version,
      ...(prefs ? { remote: publicPreferences(prefs) } : {}),
      ...(launcher
        ? { home: launcher.home, nativePicker: !!launcher.pick, recent: names, folder: dir }
        : {}),
      ...(compact
        ? {
            hash: current.project.hash,
            change: difference(project.definition, current.project.definition) ?? {},
          }
        : { project: current.project }),
      packets: q.op === "read" || current.packets !== previousPackets ? current.packets : undefined,
      name,
      pendingDraft: !!draft.pending,
      draftWarning: draft.warning,
      autosaved: !!draft.revision && !draft.warning,
      dirty: saved !== current.project.hash,
      undo: past.length,
      redo: future.length,
      liveHash: activePresentation(),
      ...result,
    };
  }
  return {
    get presenting() {
      return !!activePresentation();
    },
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
