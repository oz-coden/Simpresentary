import { markup } from "./markup.js";
import { formula } from "./math.js";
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
