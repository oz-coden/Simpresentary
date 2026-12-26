import hl from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import cpp from "highlight.js/lib/languages/cpp";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import python from "highlight.js/lib/languages/python";
import typescript from "highlight.js/lib/languages/typescript";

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
