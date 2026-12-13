import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fail } from "@simpresentary/core";
import { decodeJsonText } from "./json.js";

type Handle = object;
interface Native {
  volume(letter: string): Handle;
  directory(h: Handle, name: string): Handle;
  privateDir(h: Handle, name: string): Handle;
  close(h: Handle): void;
  read(h: Handle, name: string, limit: number): Buffer;
  capture(h: Handle, name: string, png: Buffer, metadata: Buffer): void;
  save(h: Handle, name: string, data: Buffer): void;
  publish(h: Handle, temp: string, data: Buffer, name: string): void;
  handles(): number;
}
let addon: Native | undefined;
export function native(): Native {
  if (addon) return addon;
  if (process.platform !== "win32" || process.arch !== "x64")
    fail("io.platform", "Windows x64 required");
  const dir = fileURLToPath(new URL("../native/", import.meta.url));
  const binary = join(dir, "win32-x64/ntfs.node");
  const hash = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
  try {
    const meta = JSON.parse(decodeJsonText(readFileSync(join(dir, "win32-x64/manifest.json"))));
    if (
      meta.napi !== 8 ||
      meta.source !== hash(join(dir, "ntfs.cc")) ||
      meta.binary !== hash(binary)
    )
      throw Error("native digest");
    addon = createRequire(import.meta.url)(binary) as Native;
    return addon;
  } catch {
    fail("io.native", "Install matching verified win32-x64 artifact (docs/present.md)");
  }
}
export function component(name: string) {
  const stem = name.split(".")[0]?.trimEnd();
  if (
    !name ||
    name.length > 255 ||
    /[\\/:*?"<>|. ]$/.test(name) ||
    /[\\/:*?"<>|]/.test(name) ||
    Array.from(name).some(
      (c) =>
        c.charCodeAt(0) < 32 ||
        (c.length === 1 && c.charCodeAt(0) >= 0xd800 && c.charCodeAt(0) <= 0xdfff),
    ) ||
    /^(con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³])$/i.test(stem ?? "")
  )
    fail("path.invalid", "Unsupported NTFS component");
  return name;
}
export function localPath(path: string) {
  if (process.platform === "win32") {
    if (!path || /^[\\/]|^[a-z]:(?![\\/])/i.test(path))
      fail("path.invalid", "Use a local drive path");
    for (const x of path.replace(/^[a-z]:[\\/]/i, "").split(/[\\/]/)) {
      if (x && x !== ".") component(x);
    }
  }
  return resolve(path);
}
function directory(path: string) {
  const api = native(),
    resolved = localPath(path);
  if (!/^[a-z]:\\/i.test(resolved)) fail("path.drive", "Local NTFS drive required");
  let h = api.volume(resolved.charAt(0).toUpperCase());
  try {
    for (const x of resolved.slice(3).split("\\").filter(Boolean)) {
      const next = api.directory(h, component(x));
      api.close(h);
      h = next;
    }
    return h;
  } catch (e) {
    api.close(h);
    throw e;
  }
}
export class WindowsReader {
  private root: Handle;
  constructor(
    readonly path: string,
    handle?: Handle,
  ) {
    this.root = handle ?? directory(path);
  }
  async readName(name: string, max?: number) {
    return this.read(component(name), max);
  }
  async read(path: string, max = 32 * 1024 * 1024) {
    const api = native(),
      parts = path.split("/").map(component);
    let h = this.root;
    try {
      for (const x of parts.slice(0, -1)) {
        const next = api.directory(h, x);
        if (h !== this.root) api.close(h);
        h = next;
      }
      return api.read(h, parts.at(-1) ?? "", max);
    } finally {
      if (h !== this.root) api.close(h);
    }
  }
  async publish(name: string, data: Buffer) {
    native().publish(this.root, randomUUID() + ".tmp", data, component(name));
  }
  async assets() {
    const api = native();
    let h: Handle;
    try {
      h = api.directory(this.root, "assets");
    } catch {
      h = api.privateDir(this.root, "assets");
    }
    return new WindowsReader(join(this.path, "assets"), h);
  }
  async close() {
    native().close(this.root);
  }
}
export function checkpointDirectory(home: string) {
  const api = native(),
    parent = directory(home);
  try {
    const name = ".simpresentary-" + randomUUID(),
      root = api.privateDir(parent, name);
    return {
      file: join(home, name, "checkpoint.json"),
      save: (data: string) => api.save(root, randomUUID() + ".tmp", Buffer.from(data)),
      close: () => api.close(root),
    };
  } finally {
    api.close(parent);
  }
}
export function capture(path: string, png: Uint8Array, metadata: unknown) {
  const file = localPath(path),
    parent = directory(dirname(file));
  try {
    native().capture(
      parent,
      component(basename(file)),
      Buffer.from(png),
      Buffer.from(JSON.stringify(metadata, null, 2) + "\n"),
    );
  } finally {
    native().close(parent);
  }
}
