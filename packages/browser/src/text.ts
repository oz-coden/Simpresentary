import type { RenderDiagnostic, ResolvedNode } from "@simpresentary/core";
import { fontFor, type PreparedResources } from "./resources.js";

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
const noStart =
  /^[、。，．・：；？！ー々ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ）〕］｝〉》」』】’”!?.,:;%)]/u;
const noEnd = /[（〔［｛〈《「『【‘“([]$/u;
export interface GlyphRun {
  text: string;
  index: number;
  font: string;
  color: string;
  size: number;
  width: number;
}
export interface TextLine {
  runs: GlyphRun[];
  width: number;
  height: number;
}
export function layoutText(
  ctx: CanvasRenderingContext2D,
  node: ResolvedNode,
  resources: PreparedResources,
): { lines: TextLine[]; height: number; diagnostics: RenderDiagnostic[] } {
  const p = node.properties,
    paint = node.definition.paint,
    text = String(p.text),
    boxWidth = p.width as number,
    fontSize = p.fontSize as number,
    lineHeight = p.lineHeight as number;
  const runs: GlyphRun[] = [];
  for (const { segment: original, index } of segmenter.segment(text)) {
    const segment = /^(?:\r\n|\r|\n)$/.test(original) ? "\n" : original;
    const span = paint?.spans?.find((s) => index >= s.start && index < s.end),
      size = span?.size ?? fontSize,
      weight = span?.weight ?? paint?.fontWeight ?? 400,
      family = fontFor(resources, paint?.fontId, segment);
    const font = `${weight} ${size}px "${family}"`;
    ctx.font = font;
    runs.push({
      text: segment,
      index,
      font,
      color: span?.color ?? String(p.color),
      size,
      width: segment === "\n" ? 0 : ctx.measureText(segment).width,
    });
  }
  const lines: TextLine[] = [],
    diagnostics: RenderDiagnostic[] = [];
  let line: GlyphRun[] = [];
  const emit = () => {
    const height = Math.max(fontSize, ...line.map((r) => r.size)) * lineHeight;
    lines.push({ runs: line, width: line.reduce((s, r) => s + r.width, 0), height });
    line = [];
  };
  for (const run of runs) {
    if (run.text === "\n") {
      emit();
      continue;
    }
    const width = line.reduce((s, r) => s + r.width, 0);
    if (line.length && width + run.width > boxWidth) {
      if (noStart.test(run.text)) {
        line.push(run);
        emit();
        continue;
      }
      const last = line.at(-1);
      if (last && noEnd.test(last.text) && line.length > 1) {
        line.pop();
        emit();
        line.push(last);
      } else emit();
    }
    line.push(run);
  }
  if (line.length || !lines.length || /[\r\n]$/.test(text)) emit();
  const height = lines.reduce((s, l) => s + l.height, 0);
  if (height > (p.height as number) || lines.some((l) => l.width > boxWidth))
    diagnostics.push({
      code: "text.overflow",
      objectId: node.id,
      severity: "warning",
      message: "Text exceeds its explicit box at this capture",
    });
  return { lines, height, diagnostics };
}
export function drawText(
  ctx: CanvasRenderingContext2D,
  node: ResolvedNode,
  resources: PreparedResources,
): RenderDiagnostic[] {
  const layout = layoutText(ctx, node, resources),
    w = node.properties.width as number,
    h = node.properties.height as number;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  let y = 0;
  for (const line of layout.lines) {
    let x =
      node.definition.paint?.align === "center"
        ? (w - line.width) / 2
        : node.definition.paint?.align === "right"
          ? w - line.width
          : 0;
    const ascent =
      Math.max(...line.runs.map((r) => r.size), node.properties.fontSize as number) * 0.85;
    for (const run of line.runs) {
      ctx.font = run.font;
      ctx.fillStyle = run.color;
      ctx.fillText(run.text, x, y + ascent);
      x += run.width;
    }
    y += line.height;
  }
  ctx.restore();
  return layout.diagnostics;
}
