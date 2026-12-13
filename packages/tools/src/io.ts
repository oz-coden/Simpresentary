import { createHash } from "node:crypto";
import { type AssetPacket, validateSvg } from "@simpresentary/browser";
import { type CompiledProject, fail } from "@simpresentary/core";
import { loadProject } from "@simpresentary/project";
import * as fontkit from "fontkit";
import { decodeJsonText } from "./json.js";
import { LinuxReader } from "./linux-reader.js";
import { localPath, WindowsReader } from "./windows.js";

export interface RootReader {
  readonly path: string;
  read(path: string, maxBytes?: number): Promise<Buffer>;
  close(): Promise<void>;
}
export const RootReader = {
  async create(path: string) {
    return process.platform === "win32"
      ? new WindowsReader(localPath(path))
      : LinuxReader.create(path);
  },
};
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
    const text = decodeJsonText(await reader.readName(manifest, 4 * 1024 * 1024));
    const project = await loadProject(text, async (path) =>
      decodeJsonText(await reader.read(path, 4 * 1024 * 1024)),
    );
    return { project, packets: await loadAssets(project, reader) };
  } finally {
    await reader.close();
  }
}
