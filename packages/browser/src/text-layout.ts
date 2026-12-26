import { em, type Formulas } from "./formulas.js";
import { markup } from "./markup.js";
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
