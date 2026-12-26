import { markup } from "./markup.js";
import { formula } from "./math.js";
export type Formulas = Map<string, HTMLImageElement>;
export const em = 96;
export async function prepareFormulas(d: import("@simpresentary/core").Project, images: Formulas) {
  const styles = new Map(d.styles.map((s) => [s.id, s.fill]));
  const needed = new Set<string>();
  for (const { objects } of [...d.scenes, ...d.layers])
    for (const o of objects) {
      if (o.kind !== "text" || !o.text?.includes("$")) continue;
      for (const line of markup(o.text))
        for (const r of line.runs)
          if (r.math && needed.size < 256)
            needed.add(
              (r.color ?? o.fill ?? styles.get(o.style ?? "") ?? "#162944") + " " + r.text,
            );
    }
  for (const key of images.keys()) if (!needed.has(key)) images.delete(key);
  let pixels = 0;
  for (const key of needed) {
    const old = images.get(key);
    if (old) {
      pixels += old.width * old.height;
      continue;
    }
    const split = key.indexOf(" "),
      math = formula(key.slice(split + 1));
    if (!math) continue;
    const el = document.createElement("span");
    el.style.cssText =
      "position:fixed;left:-20000px;top:0;white-space:nowrap;line-height:1.2;font:96px serif;color:" +
      key.slice(0, split);
    el.append(math);
    document.body.append(el);
    const w = el.offsetWidth + 6,
      h = el.offsetHeight + 6;
    el.remove();
    if (w > 8192 || h > 2048 || pixels + w * h > 16000000) continue;
    pixels += w * h;
    el.style.position = "static";
    el.style.padding = "3px";
    el.style.display = "inline-block";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(el)}</foreignObject></svg>`;
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    try {
      await image.decode();
      images.set(key, image);
    } catch {
      /* Keep the readable TeX string. */
    }
  }
}
