import { type CompiledProject, fail } from "@simpresentary/core";
import { create as decodeFont } from "fontkit";
import { type Formulas, prepareFormulas } from "./formulas.js";
import { validateSvg } from "./svg.js";
export interface AssetPacket {
  id: string;
  mime: string;
  base64: string;
  sha256: string;
  glyphs?: number[];
  fontFamily?: string;
}
export interface PreparedResources {
  images: Map<string, HTMLImageElement>;
  fonts: Map<string, { family: string; glyphs: Set<number> }>;
  formulas: Formulas;
  ready: boolean;
  dispose(): void;
}
export async function prepareResources(
  project: CompiledProject,
  packets: AssetPacket[],
): Promise<PreparedResources> {
  const images = new Map<string, HTMLImageElement>(),
    fonts = new Map<string, { family: string; glyphs: Set<number> }>(),
    urls: string[] = [],
    faces: FontFace[] = [];
  const formulas: Formulas = new Map();
  let ready = false;
  const dispose = () => {
    ready = false;
    for (const image of images.values()) image.src = "";
    formulas.clear();
    images.clear();
    fonts.clear();
    for (const f of faces) document.fonts.delete(f);
    faces.length = 0;
    for (const u of urls) URL.revokeObjectURL(u);
    urls.length = 0;
  };
  try {
    const byId = new Map(packets.map((p) => [p.id, p]));
    if (byId.size !== packets.length) fail("asset.duplicate", "Repeated resource packet");
    for (const a of project.definition.assets) {
      const p = byId.get(a.id);
      if (!p || p.sha256 !== a.sha256 || p.mime !== a.mime)
        fail("asset.missing", "Asset packet/descriptor mismatch");
      const bytes = Uint8Array.from(atob(p.base64), (c) => c.charCodeAt(0));
      if (bytes.length !== a.bytes) fail("asset.bytes", "Asset byte length differs");
      // Byte authentication is repeated at the browser trust boundary; no resource URL is accepted.
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
      if (digest !== a.sha256) fail("asset.hash", "Browser asset hash differs");
      if (a.mime.startsWith("font/")) {
        if (!p.fontFamily || p.fontFamily !== a.fontFamily)
          fail("font.descriptor", "Font family and cmap required");
        const family = "Simpresentary_" + a.id;
        const face = new FontFace(family, bytes);
        await face.load();
        document.fonts.add(face);
        faces.push(face);
        const decoded = decodeFont(bytes as Parameters<typeof decodeFont>[0]);
        if (!("characterSet" in decoded)) fail("font.collection", "Use a single font");
        fonts.set(a.id, { family, glyphs: new Set(decoded.characterSet) });
      } else {
        if (a.mime === "image/svg+xml")
          validateSvg(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
        const url = URL.createObjectURL(new Blob([bytes], { type: a.mime }));
        urls.push(url);
        const image = new Image();
        image.src = url;
        try {
          await image.decode();
        } catch {
          fail("asset.decode", "Image could not be decoded");
        }
        if (
          image.naturalWidth <= 0 ||
          image.naturalHeight <= 0 ||
          image.naturalWidth * image.naturalHeight > 16000000
        )
          fail("asset.pixels", "Decoded image budget exceeded");
        images.set(a.id, image);
      }
    }
    // Test all explicit font choices before the ready barrier. Studio may hold
    // additional unused fonts that are deliberately absent from public media.
    validateTextFonts(project, (id) => fonts.get(id)?.glyphs);
    await document.fonts.ready;
    await prepareFormulas(project.definition, formulas);
    ready = true;
    return {
      images,
      formulas,
      fonts,
      get ready() {
        return ready;
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
type GlyphLookup = (id: string) => ReadonlySet<number> | undefined;
export function validateTextFonts(project: CompiledProject, resolve: GlyphLookup) {
  const { styles, scenes, layers } = project.definition;
  const families = new Map(styles.map((s) => [s.id, s.fontId]));
  for (const { objects } of [...scenes, ...layers])
    for (const o of objects) {
      const fontId = o.fontId ?? families.get(o.style ?? "");
      if (o.kind === "text" && fontId) checkGlyphs(resolve, fontId, o.text ?? "");
    }
}
function checkGlyphs(resolve: GlyphLookup, id: string, text: string) {
  const glyphs = resolve(id) ?? fail("font.missing", "Font not prepared: " + id);
  for (const c of text) {
    const cp = c.codePointAt(0) as number;
    if (![10, 13, 9, 0x200d, 0xfe0e, 0xfe0f].includes(cp) && !glyphs.has(cp))
      fail("font.glyph", "Missing U+" + cp.toString(16) + " in " + id);
  }
}
