import { createHash } from "node:crypto";
import { basename, dirname } from "node:path";
import { type AssetPacket, validateSvg, validateTextFonts } from "@simpresentary/browser";
import { type CompiledProject, fail } from "@simpresentary/core";
import { MAX_PROJECT_BYTES, parseProject } from "@simpresentary/project";
import * as fontkit from "fontkit";
import { localPath, rootReader } from "./files.js";
import { decodeJsonText } from "./json.js";

export const MANIFEST = "project.simpresentary.json";
export function bundleRoot(path: string) {
  const full = localPath(path);
  return basename(full) === MANIFEST ? dirname(full) : full;
}
export function bytesHash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
export const assetTypes = new Map([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["webp", "image/webp"],
  ["svg", "image/svg+xml"],
  ["ttf", "font/ttf"],
  ["otf", "font/otf"],
  ["woff2", "font/woff2"],
]);
function assertMime(bytes: Buffer, mime: string) {
  const matches =
    mime === "image/png"
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : mime === "image/jpeg"
        ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : mime === "image/webp"
          ? bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP"
          : mime === "font/woff2"
            ? bytes.toString("latin1", 0, 4) === "wOF2"
            : mime === "font/otf"
              ? bytes.toString("latin1", 0, 4) === "OTTO"
              : mime === "font/ttf"
                ? bytes.subarray(0, 4).equals(Buffer.from([0, 1, 0, 0]))
                : mime === "image/svg+xml";
  if (!matches) fail("asset.mime", "Unsupported or mismatched asset MIME");
  if (
    mime === "image/png" &&
    bytes.length >= 24 &&
    bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 16000000
  )
    fail("asset.pixels", "Image pixel budget exceeded");
}
type Reader = ReturnType<typeof rootReader>;
type Metadata = Omit<AssetPacket, "base64">;

export function loadAssets(project: CompiledProject, reader: Reader): Promise<AssetPacket[]> {
  return scanAssets(project, reader, (bytes) => ({ base64: bytes.toString("base64") }));
}

// On save, check each file and its glyph coverage without allocating a
// second base64 copy of the entire bundle.
export async function verifyAssets(project: CompiledProject, reader: Reader) {
  return scanAssets(project, reader, () => ({}));
}

async function scanAssets<T extends object>(
  project: CompiledProject,
  reader: Reader,
  prepare: (bytes: Buffer) => T,
): Promise<(Metadata & T)[]> {
  const packets: (Metadata & T)[] = [];
  const assets = project.definition.assets;
  if (assets.length > 1024 || assets.reduce((sum, a) => sum + a.bytes, 0) > 256 * 1024 * 1024)
    fail("asset.budget", "Project exceeds 1024 assets or 256 MiB");
  const verified = new Map<string, { length: number; packet: Metadata & T }>();
  for (const a of project.definition.assets) {
    const suffix = a.path.split(".").at(-1) ?? "";
    if (assetTypes.get(suffix) !== a.mime)
      fail("asset.mime", "Invalid type or extension for asset " + a.id);
    if (a.mime.startsWith("font/") && !a.fontFamily)
      fail("font.descriptor", "Font family required");
    const cached = verified.get(a.path);
    if (cached) {
      if (cached.length !== a.bytes) fail("asset.bytes", "Asset length differs: " + a.id);
      packets.push({
        ...cached.packet,
        id: a.id,
        ...(a.fontFamily ? { fontFamily: a.fontFamily } : {}),
      });
      continue;
    }
    const bytes = await reader.read(a.path, a.bytes);
    if (bytes.length !== a.bytes) fail("asset.bytes", "Asset length differs: " + a.id);
    if (bytesHash(bytes) !== a.sha256) fail("asset.hash", "Asset digest differs: " + a.id);
    assertMime(bytes, a.mime);
    if (a.mime === "image/svg+xml")
      validateSvg(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const packet: Metadata & T = {
      id: a.id,
      mime: a.mime,
      ...prepare(bytes),
      sha256: a.sha256,
    };
    if (a.mime.startsWith("font/")) {
      try {
        const font = fontkit.create(bytes);
        if (!("characterSet" in font))
          fail("font.collection", "Use a single font rather than a collection");
        packet.glyphs = [...font.characterSet];
        if (a.fontFamily) packet.fontFamily = a.fontFamily;
      } catch (error) {
        if (error instanceof Error && "code" in error) throw error;
        fail("font.decode", "Font could not be decoded");
      }
    }
    verified.set(a.path, { length: bytes.length, packet });
    packets.push(packet);
  }
  validatePacketFonts(project, packets);
  return packets;
}
export const BACKUP = MANIFEST + ".bak";
async function loadBundle(root: string, file: typeof MANIFEST | typeof BACKUP) {
  const reader = rootReader(localPath(root));
  const bytes = await reader.read(file, MAX_PROJECT_BYTES);
  const project = parseProject(decodeJsonText(bytes));
  return { project, packets: await loadAssets(project, reader), revision: bytesHash(bytes) };
}
export function loadDirectory(root: string) {
  return loadBundle(root, MANIFEST);
}
export function loadBackup(root: string) {
  return loadBundle(root, BACKUP);
}
export function openProject(path: string) {
  return loadDirectory(bundleRoot(path));
}

const glyphCache = new WeakMap<Metadata, Set<number>>();
export function validatePacketFonts(project: CompiledProject, packets: Metadata[]) {
  const map = new Map(packets.map((p) => [p.id, p]));
  validateTextFonts(project, (id) => {
    const p = map.get(id);
    if (!p?.glyphs) return;
    let glyphs = glyphCache.get(p);
    if (!glyphs) {
      glyphs = new Set(p.glyphs);
      glyphCache.set(p, glyphs);
    }
    return glyphs;
  });
}
