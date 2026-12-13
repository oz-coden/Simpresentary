import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { resolve } from "node:path";
import { type AssetPacket, validateSvg } from "@simpresentary/browser";
import { type CompiledProject, fail } from "@simpresentary/core";
import { loadProject, safeRelativePath } from "@simpresentary/project";
import * as fontkit from "fontkit";

/** Linux/WSL directory-descriptor capability. Each child is opened without following links. */
export class RootReader {
  private constructor(
    private root: FileHandle,
    readonly path: string,
  ) {}
  static async create(path: string): Promise<RootReader> {
    if (process.platform !== "linux")
      fail("io.platform", "The descriptor-anchored local adapter currently requires Linux or WSL");
    const selected = resolve(path);
    let root = await open("/", constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      for (const part of selected.split("/").filter(Boolean)) {
        const next = await open(
          `/proc/self/fd/${root.fd}/${part}`,
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        );
        await root.close();
        root = next;
      }
      return new RootReader(root, selected);
    } catch (error) {
      await root.close();
      throw error;
    }
  }
  async read(path: string, maxBytes = 32 * 1024 * 1024): Promise<Buffer> {
    safeRelativePath(path);
    const parts = path.split("/"),
      handles: FileHandle[] = [];
    let parent = this.root;
    try {
      for (const part of parts.slice(0, -1)) {
        const dir = await open(
          `/proc/self/fd/${parent.fd}/${part}`,
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        );
        handles.push(dir);
        parent = dir;
      }
      const file = await open(
        `/proc/self/fd/${parent.fd}/${parts.at(-1)}`,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      handles.push(file);
      const before = await file.stat({ bigint: true });
      if (!before.isFile() || before.nlink !== 1n)
        fail("path.link", "Only regular files without hard links are allowed");
      if (before.size > BigInt(maxBytes)) fail("io.budget", "File exceeds byte limit");
      const buffer = Buffer.alloc(Number(before.size) + 1);
      let read = 0;
      while (read < buffer.length) {
        const part = await file.read(buffer, read, buffer.length - read, null);
        if (!part.bytesRead) break;
        read += part.bytesRead;
      }
      const bytes = buffer.subarray(0, read);
      const after = await file.stat({ bigint: true });
      if (
        before.dev !== after.dev ||
        before.ino !== after.ino ||
        before.size !== after.size ||
        before.mtimeNs !== after.mtimeNs ||
        before.ctimeNs !== after.ctimeNs ||
        BigInt(bytes.length) !== before.size
      )
        fail("io.changed", "File changed while reading");
      return bytes;
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        ["ELOOP", "ENOTDIR"].includes(String(error.code))
      )
        fail("path.link", "Links and replaced path components are forbidden");
      throw error;
    } finally {
      for (const h of handles.reverse()) await h.close();
    }
  }
  async close() {
    await this.root.close();
  }
}
export function bytesHash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
const supported = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
  "font/ttf",
  "font/otf",
  "font/woff2",
]);
function assertMime(bytes: Buffer, mime: string) {
  const matches =
    mime === "image/png"
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : mime === "image/jpeg"
        ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : mime === "image/webp"
          ? bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
          : mime === "font/woff2"
            ? bytes.toString("ascii", 0, 4) === "wOF2"
            : mime === "font/otf"
              ? bytes.toString("ascii", 0, 4) === "OTTO"
              : mime === "font/ttf"
                ? bytes.subarray(0, 4).equals(Buffer.from([0, 1, 0, 0]))
                : mime === "image/svg+xml";
  if (!supported.has(mime) || !matches) fail("asset.mime", "Unsupported or mismatched asset MIME");
  if (
    mime === "image/png" &&
    bytes.length >= 24 &&
    bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 16000000
  )
    fail("asset.pixels", "Image pixel budget exceeded");
}
export async function loadAssets(
  project: CompiledProject,
  reader: RootReader,
): Promise<AssetPacket[]> {
  const packets: AssetPacket[] = [];
  let total = 0;
  for (const a of project.definition.assets) {
    const bytes = await reader.read(a.path);
    total += bytes.length;
    if (total > 256 * 1024 * 1024) fail("asset.budget", "Project asset byte budget exceeded");
    if (bytes.length !== a.bytes) fail("asset.bytes", "Asset length differs");
    if (bytesHash(bytes) !== a.sha256) fail("asset.hash", "Asset digest differs");
    assertMime(bytes, a.mime);
    if (a.mime === "image/svg+xml")
      validateSvg(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const packet: AssetPacket = {
      id: a.id,
      mime: a.mime,
      base64: bytes.toString("base64"),
      sha256: a.sha256,
    };
    if (a.mime.startsWith("font/")) {
      if (!a.fontFamily) fail("font.descriptor", "Font family required");
      try {
        const font = fontkit.create(bytes);
        if (!("characterSet" in font))
          fail("font.collection", "Use a single font rather than a collection");
        packet.glyphs = [...font.characterSet];
        packet.fontFamily = a.fontFamily;
      } catch (error) {
        if (error instanceof Error && "code" in error) throw error;
        fail("font.decode", "Font could not be decoded");
      }
    }
    packets.push(packet);
  }
  return packets;
}
export async function loadDirectory(
  root: string,
  manifest = "project.json",
): Promise<{ project: CompiledProject; packets: AssetPacket[] }> {
  const reader = await RootReader.create(root);
  try {
    const text = (await reader.read(manifest, 4 * 1024 * 1024)).toString("utf8");
    const project = await loadProject(text, async (path) =>
      (await reader.read(path, 4 * 1024 * 1024)).toString("utf8"),
    );
    return { project, packets: await loadAssets(project, reader) };
  } finally {
    await reader.close();
  }
}
