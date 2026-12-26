import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { type CompiledProject, fail } from "@simpresentary/core";
import { directory, publish, rootReader } from "./files.js";
import { bytesHash, type loadDirectory, validatePacketFonts, verifyAssets } from "./io.js";
export type Bundle = Pick<Awaited<ReturnType<typeof loadDirectory>>, "project" | "packets">;

const exists = (e: unknown) => (e as NodeJS.ErrnoException).code === "EEXIST";
type Packet = Bundle["packets"][number];
// Only reuse verification of immutable string data. Always read the file
// from disk, including a file already present under its content hash.
const checked = new WeakMap<Packet, { base64: string; hash: string; size: number }>();
export async function ensureAssets(
  root: string,
  { project, packets }: Bundle,
  previous?: CompiledProject,
) {
  // Identical descriptors refer to the same files in both versions. Check
  // them once, disallow repairs, and validate text against both font sets.
  const shared =
    previous &&
    (project === previous ||
      JSON.stringify(previous.definition.assets) === JSON.stringify(project.definition.assets));
  const disk = rootReader(root);
  if (previous && !shared) await verifyAssets(previous, disk);
  const outputs: string[] = [];
  const assets = project.definition.assets;
  if (!assets.length) return outputs;
  const byId = new Map(packets.map((p) => [p.id, p]));
  const byPath = new Map<string, Packet>();
  for (const a of assets) {
    const packet = byId.get(a.id);
    if (!packet || packet.sha256 !== a.sha256 || packet.mime !== a.mime)
      fail("save.asset", "Missing or inconsistent packet: " + a.id);
    if (!byPath.has(a.path)) byPath.set(a.path, packet);
  }
  const verified = await verifyAssets(project, {
    async read(file, limit) {
      const packet = byPath.get(file) ?? fail("save.asset", "Missing packet");
      const cached = checked.get(packet);
      let source: Buffer | undefined;
      if (
        !cached ||
        cached.base64 !== packet.base64 ||
        cached.hash !== packet.sha256 ||
        cached.size !== limit
      ) {
        source = Buffer.from(packet.base64, "base64");
        if (source.length !== limit || bytesHash(source) !== packet.sha256)
          fail("asset.hash", "Invalid packet: " + packet.id);
        checked.set(packet, { base64: packet.base64, hash: packet.sha256, size: source.length });
      }
      try {
        return await disk.read(file, limit);
      } catch (e) {
        if (shared || (e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
      const path = join(root, "assets");
      try {
        await mkdir(path, { mode: 0o700 });
      } catch (e) {
        if (!exists(e)) throw e;
        await directory(path);
      }
      try {
        await publish(join(root, file), source ?? Buffer.from(packet.base64, "base64"));
        outputs.push(file);
      } catch (e) {
        if (!exists(e)) throw e;
      }
      return disk.read(file, limit);
    },
  });
  if (previous && shared && previous.hash !== project.hash) validatePacketFonts(previous, verified);
  return outputs;
}
