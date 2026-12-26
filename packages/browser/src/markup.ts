import hl from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import cpp from "highlight.js/lib/languages/cpp";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import python from "highlight.js/lib/languages/python";
import typescript from "highlight.js/lib/languages/typescript";
import katex from "katex";

for (const [name, language] of Object.entries({ javascript, typescript, python, cpp, json, bash }))
  hl.registerLanguage(name, language);
type Run = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  code?: boolean;
  math?: boolean;
};
type Line = { runs: Run[]; scale: number; rule?: boolean; table?: number };
const cache = new Map<string, Line[]>();
let cachedLength = 0;
const palette: Record<string, string> = {
  keyword: "#805ad5",
  string: "#128365",
  number: "#d36420",
  comment: "#738099",
  title: "#3574d0",
  literal: "#cd4877",
  built_in: "#3574d0",
};
function code(source: string, language: string): Run[][] {
  const plain = () => source.split("\n").map((text) => [{ text, code: true }]);
  if (!language || !hl.getLanguage(language) || source.length > 16000) return plain();
  try {
    const xml = new DOMParser().parseFromString(
      "<code>" + hl.highlight(source, { language, ignoreIllegals: true }).value + "</code>",
      "application/xml",
    );
    if (xml.querySelector("parsererror")) return plain();
    const lines: Run[][] = [[]];
    function walk(n: Node, color: string) {
      if (n.nodeType === 3) {
        (n.textContent ?? "").split("\n").forEach((text, i) => {
          if (i) lines.push([]);
          if (text) lines.at(-1)?.push({ text, color, code: true });
        });
      } else {
        const key = (n as Element).getAttribute("class")?.split(" ")[0]?.slice(5) ?? "";
        n.childNodes.forEach((c) => {
          walk(c, palette[key] ?? color);
        });
      }
    }
    walk(xml.documentElement, "");
    return lines;
  } catch {
    return plain();
  }
}
function inline(source: string, heading: boolean): Run[] {
  const runs: Run[] = [];
  const stack: { end: string; style: Partial<Run> }[] = [];
  let style: Partial<Run> = { bold: heading },
    last = 0;
  const token =
    /\\[\\`*$<>]|`[^`]*`|\$\$[^$]+\$\$|\$[^$\n]+\$|\*\*|\*|<\/?[bi]>|<color #[\da-fA-F]{6}>|<\/color>/g;
  const add = (text: string) => {
    if (text) runs.push({ ...style, text });
  };
  for (const match of source.matchAll(token)) {
    const t = match[0];
    add(source.slice(last, match.index));
    last = match.index + t.length;
    if (t.startsWith("\\")) add(t.slice(1));
    else if (t.startsWith("`")) runs.push({ text: t.slice(1, -1), code: true });
    else if (t.startsWith("$")) {
      const n = t.startsWith("$$") ? 2 : 1;
      runs.push({ ...style, text: t.slice(n, -n), math: true });
    } else if (t === stack.at(-1)?.end) style = stack.pop()?.style ?? {};
    else {
      const end = t.startsWith("<color ")
        ? "</color>"
        : t === "<i>"
          ? "</i>"
          : t === "<b>"
            ? "</b>"
            : t;
      if (t.startsWith("</") || stack.length >= 12 || !source.includes(end, last)) {
        add(t);
        continue;
      }
      stack.push({ end, style });
      style = {
        ...style,
        ...(end === "</color>"
          ? { color: t.slice(7, -1) }
          : end === "*" || end === "</i>"
            ? { italic: true }
            : { bold: true }),
      };
    }
  }
  add(source.slice(last));
  return runs;
}
function cells(line: string) {
  const t = line.trim();
  return t.startsWith("|") && t.endsWith("|")
    ? t
        .slice(1, -1)
        .split("|")
        .map((s) => s.trim())
    : [];
}
export function markup(source: string, remember = true) {
  const hit = cache.get(source);
  if (hit) return hit;
  const lines: Line[] = [],
    raw = source.replaceAll("\r\n", "\n").split("\n");
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i] ?? "",
      fence = /^```([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const start = ++i;
      while (i < raw.length && !/^```\s*$/.test(raw[i] ?? "")) i++;
      for (const runs of code(raw.slice(start, i).join("\n"), fence[1] ?? ""))
        lines.push({ runs, scale: 0.9 });
      continue;
    }
    if (/^\s*(?:---|<hr\s*\/?>)\s*$/.test(line)) {
      lines.push({ runs: [], scale: 1, rule: true });
      continue;
    }
    if (line.trimStart().startsWith("|")) {
      const head = cells(line),
        sep = cells(raw[i + 1] ?? "");
      if (
        head.length >= 2 &&
        head.length === sep.length &&
        sep.every((v) => /^:?-{3,}:?$/.test(v))
      ) {
        const table = i++;
        lines.push({ runs: head.map((text) => ({ text, bold: true })), scale: 1, table });
        while (i + 1 < raw.length) {
          const row = cells(raw[i + 1] ?? "");
          if (row.length !== head.length) break;
          lines.push({ runs: row.map((text) => ({ text })), scale: 1, table });
          i++;
        }
        continue;
      }
    }
    const h = /^(#{1,3})\s+/.exec(line);
    const text = line.slice(h?.[0].length ?? 0).replace(/^[-*] /, "• ");
    lines.push({
      runs: inline(text, !!h),
      scale: h ? ([1, 1.5, 1.3, 1.15][h[1]?.length ?? 0] ?? 1) : 1,
    });
  }
  if (!remember) return lines;
  if (cache.size >= 256 || cachedLength + source.length > 240000) {
    cache.clear();
    cachedLength = 0;
  }
  cachedLength += source.length;
  cache.set(source, lines);
  return lines;
}
// Only copy mathematical elements. The source and the KaTeX annotation never become HTML.
function formula(source: string) {
  if (!source || source.length > 2048) return;
  try {
    const out = katex.renderToString(source, {
      output: "mathml",
      trust: false,
      strict: "error",
      maxExpand: 200,
      maxSize: 10,
    });
    const xml = new DOMParser().parseFromString(out, "application/xml");
    const root = xml.querySelector("math");
    if (!root) return;
    root.querySelector("annotation")?.remove();
    const ns = "http://www.w3.org/1998/Math/MathML";
    for (const e of [root, ...Array.from(root.querySelectorAll("*"))]) {
      if (e.namespaceURI !== ns || !/^m[a-z]+$|^semantics$/.test(e.localName)) return;
      for (const attr of Array.from(e.attributes))
        if (
          !/^(xmlns|mathvariant|displaystyle|stretchy|linethickness|scriptlevel|columnalign|rowspacing|columnspacing|accent|fence|lspace|rspace|width|height|depth)$/.test(
            attr.name,
          )
        )
          e.removeAttribute(attr.name);
    }
    return document.importNode(root, true);
  } catch {
    return;
  }
}
export function renderNotes(parent: HTMLElement, source: string) {
  const fragment = document.createDocumentFragment();
  let marker = 0;
  let table: HTMLTableElement | undefined, tableId: number | undefined;
  let mathCount = 0;
  for (const [i, line] of markup(source, false).entries()) {
    if (line.table !== undefined) {
      if (!table || tableId !== line.table) {
        table = document.createElement("table");
        tableId = line.table;
        fragment.append(table);
      }
      const row = table.insertRow();
      for (const r of line.runs) {
        const cell = document.createElement(r.bold ? "th" : "td");
        cell.textContent = r.text;
        row.append(cell);
      }
      continue;
    }
    if (i) fragment.append("\n");
    if (line.rule) {
      const hr = document.createElement("hr");
      hr.dataset.step = String(++marker);
      fragment.append(hr);
      continue;
    }
    for (const r of line.runs) {
      const el = document.createElement(r.code ? "code" : "span");
      const math = r.math && ++mathCount <= 256 ? formula(r.text) : undefined;
      if (math) el.append(math);
      else el.textContent = r.text;
      if (r.bold) el.style.fontWeight = "700";
      if (r.italic) el.style.fontStyle = "italic";
      if (r.color) el.style.color = r.color;
      if (line.scale !== 1) el.style.fontSize = line.scale + "em";
      fragment.append(el);
    }
  }
  parent.replaceChildren(fragment);
}
export type Formulas = Map<string, HTMLImageElement>;
const em = 96;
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
export function layoutText(
  ctx: CanvasRenderingContext2D,
  source: string,
  size: number,
  family: string,
  weight: number,
  align: string,
  fill: string,
  images: Formulas,
  draw = false,
) {
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const tables = new Map<number, number[]>();
  const rows = markup(source).map((line) => {
    const px = size * line.scale;
    let width = 0,
      height = px * 1.3;
    const items = line.runs.map((r) => {
      const font = `${r.italic ? "italic " : ""}${r.bold ? 700 : weight} ${px}px ${r.code ? "monospace" : family}`;
      ctx.font = font;
      const image = r.math ? images.get((r.color ?? fill) + " " + r.text) : undefined;
      const metrics = image ? undefined : ctx.measureText(r.text);
      const w = image ? (image.width * px) / em : (metrics?.width ?? 0);
      const h = image ? (image.height * px) / em : px;
      height = Math.max(height, h);
      width += w;
      return { r, image, w, h, font, metrics };
    });
    let columns: number[] | undefined;
    if (line.table !== undefined) {
      const widths = tables.get(line.table) ?? [];
      items.forEach(({ w }, i) => {
        widths[i] = Math.max(widths[i] ?? 0, w + size);
      });
      tables.set(line.table, widths);
      columns = widths;
    }
    return { items, width, height, rule: line.rule, columns };
  });
  rows.forEach((row) => {
    if (row.columns) row.width = row.columns.reduce((a, b) => a + b, 0);
  });
  const w = rows.reduce((v, r) => Math.max(v, r.width), 12);
  const offset = (width: number) =>
    align === "right" ? -width : align === "center" ? -width / 2 : 0;
  const top = -(rows[0]?.height ?? size) / 2;
  // The selection rectangle uses advances. Damage tracking also needs the
  // ink outside those advances (italic runs, accents and fallback fonts).
  let y = top,
    left = offset(w),
    right = left + w,
    upper = top,
    lower = top;
  for (const row of rows) {
    let x = offset(row.width);
    if (draw) {
      const center = y + row.height / 2;
      if (row.rule) {
        ctx.fillStyle = fill;
        ctx.fillRect(offset(w), center, w, Math.max(1, size / 24));
      }
      if (row.columns) {
        ctx.fillStyle = fill;
        ctx.fillRect(x, center + row.height / 2, row.width, size / 40);
        x += size / 2;
      }
      for (const [index, { r, image, w, h, font, metrics }] of row.items.entries()) {
        if (metrics) {
          left = Math.min(left, x - metrics.actualBoundingBoxLeft);
          right = Math.max(right, x + metrics.actualBoundingBoxRight);
          upper = Math.min(upper, center - metrics.actualBoundingBoxAscent);
          lower = Math.max(lower, center + metrics.actualBoundingBoxDescent);
        }
        ctx.font = font;
        ctx.fillStyle = r.color || fill;
        if (image) ctx.drawImage(image, x, center - h / 2, w, h);
        else ctx.fillText(r.text, x, center);
        x += row.columns?.[index] ?? w;
      }
    }
    y += row.height;
  }
  const margin = 2 + size / 20;
  return {
    x: offset(w),
    y: top,
    w,
    h: y - top,
    ink: {
      x: left - margin,
      y: upper - margin,
      w: right - left + 2 * margin,
      h: Math.max(lower, y) - upper + 2 * margin,
    },
  };
}
