import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { AssetPacket } from "@simpresentary/browser";
import type { CompiledProject, Element, Scene } from "@simpresentary/core";
import { visibleContent } from "@simpresentary/core";
import { validatePacketFonts } from "./io.js";

type Bundle = { project: CompiledProject; packets: AssetPacket[] };
// Keep only playback inputs. Resolve style references before collecting the public media.
export function handoutData({ project: { definition: d }, packets }: Bundle) {
  const styles = new Map(d.styles.map((s) => [s.id, s]));
  const media = new Map<string, string>();
  function use(id: string) {
    if (!media.has(id)) media.set(id, "a" + media.size);
    return media.get(id)!;
  }
  function projectObjects(objects: Element[], steps: Scene["steps"]) {
    const visible = objects;
    const ids = new Map(visible.map((o, i) => [o.id, "o" + i]));
    const id = (name: string) => ids.get(name)!;
    const output = visible.map((o) => {
      const { style, ...own } = o;
      const result: Element = { ...styles.get(style ?? ""), ...own, id: id(o.id) };
      if (o.parent) result.parent = id(o.parent);
      if (o.connection)
        result.connection = {
          ...o.connection,
          from: id(o.connection.from),
          to: id(o.connection.to),
        };
      if (o.asset) result.asset = use(o.asset);
      if (result.fontId && o.kind === "text") result.fontId = use(result.fontId);
      else delete result.fontId;
      return result;
    });
    const tracks = steps.map(({ animations }) => ({
      animations: animations.map((a) =>
        a.target === "camera" ? a : { ...a, target: id(a.target) },
      ),
    }));
    return { objects: output, steps: tracks };
  }
  const { layers: included, scenes: publicScenes } = visibleContent(d);
  const layers = included.map((l, i) => ({
    id: "l" + i,
    placement: l.placement,
    visible: l.visible ?? true,
    objects: projectObjects(l.objects, []).objects,
  }));
  const scenes = publicScenes.map((s, i) => ({
    id: "s" + i,
    camera: s.camera,
    background: s.background,
    ...projectObjects(s.objects, s.steps),
    layers: included.flatMap((l, j) => {
      const override = s.layers?.find((v) => v.id === l.id);
      return override ? [{ id: "l" + j, visible: override.visible }] : [];
    }),
  }));
  const byId = new Map(packets.map((p) => [p.id, p]));
  const assets = [],
    files = [];
  for (const a of d.assets) {
    const key = media.get(a.id);
    if (!key) continue;
    const p = byId.get(a.id);
    if (!p || p.sha256 !== a.sha256 || p.mime !== a.mime) throw Error("handout.media");
    const descriptor = {
      id: key,
      mime: a.mime,
      sha256: a.sha256,
      ...(a.fontFamily ? { fontFamily: key } : {}),
    };
    assets.push({ ...descriptor, bytes: a.bytes });
    files.push({ ...descriptor, base64: p.base64 });
  }
  return {
    definition: { viewport: d.viewport, styles: [], assets, scenes, layers },
    packets: files,
  };
}
export async function handout(bundle: Bundle) {
  validatePacketFonts(bundle.project, bundle.packets);
  const [html, js] = await Promise.all(
    ["handout/index.html", "dist/handout.js"].map((path) =>
      readFile(new URL("../../browser/" + path, import.meta.url), "utf8"),
    ),
  );
  if (!html || !js || /<\/script/i.test(js)) throw Error("handout.runtime");
  const script = js.replaceAll("\r\n", "\n");
  const digest = createHash("sha256").update(script).digest("base64");
  const data = JSON.stringify(handoutData(bundle)).replaceAll("<", "\\u003c");
  return Buffer.from(
    html
      .replace("SCRIPT_HASH", digest)
      .replace("/*PLAYER*/", () => script)
      .replace("HANDOUT_DATA", () => data),
  );
}
