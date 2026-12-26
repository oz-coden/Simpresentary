import { compileRevision, parseProject } from "@simpresentary/project";
import { applyChange } from "../../project/edits.mjs";
import { assetTypes, bytesHash, loadAssets, validatePacketFonts } from "../dist/index.js";

const MB = 1024 * 1024;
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
    current.project.definition.assets === project.definition.assets ||
    JSON.stringify(current.project.definition.assets) === JSON.stringify(project.definition.assets)
  ) {
    const old = current.project.definition,
      d = project.definition;
    if (old.styles === d.styles && old.layers === d.layers) {
      const scenes = d.scenes.filter((s, i) => s.objects !== old.scenes[i]?.objects);
      if (scenes.length && current.packets.some((p) => p.glyphs))
        validatePacketFonts({ definition: { ...d, scenes, layers: [] } }, current.packets);
    } else validatePacketFonts(project, current.packets);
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

export async function editedBundle(current, q) {
  const { project } = current;
  const asset = q.op === "asset" ? assetOp(q) : null;
  const next = asset
    ? compileRevision({
        ...project.definition,
        assets: [...project.definition.assets, asset.value],
      })
    : q.change !== undefined
      ? compileRevision(applyChange(project.definition, q.change), project)
      : parseProject(q.json);
  if (next.hash === project.hash) return current;
  const packets = await packetsFor(current, next, asset?.bytes);
  return { project: next, packets };
}
