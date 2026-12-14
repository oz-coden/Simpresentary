import { parseJson } from "@simpresentary/core";
export const $ = (s) => document.querySelector(s);
export function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children.filter((x) => x !== undefined && x !== null));
  return e;
}
export const row = (...items) => el("div", "row", ...items);
export const hint = (s) => el("p", "hint", s);
export const heading = (s) => el("h3", "", s);
export const details = (s, ...items) => el("details", "", el("summary", "", s), ...items);
export function error(e, owner) {
  // Only the form that started an operation owns its eventual error.
  const local = owner && $("dialog").open && $("form").onsubmit === owner;
  const box = local ? $("#problem") : $("#error");
  box.hidden = false;
  box.textContent = String(e?.message ?? e).slice(0, 600);
}
export const act =
  (fn) =>
  async (...args) => {
    const owner = args[0]?.currentTarget?.closest?.("dialog") ? $("form").onsubmit : null;
    try {
      await fn(...args);
    } catch (e) {
      error(e, owner);
    }
  };
export function button(label, fn, cls = "", title = label) {
  const b = el("button", cls, label);
  b.type = "button";
  b.title = title;
  b.onclick = act(fn);
  return b;
}
export function item(icon, name, fn, active = false, meta = "") {
  const b = button("", fn, "item" + (active ? " active" : ""), name);
  b.append(el("i", "", icon), el("span", "", name), el("small", "", meta));
  return b;
}
export function field(label, value, fn, options = {}) {
  const {
    choices,
    lines,
    type = typeof value === "number" ? "number" : typeof value === "boolean" ? "checkbox" : "text",
    key = label,
  } = options;
  const control = el(choices ? "select" : lines ? "textarea" : "input");
  if (choices) for (const v of choices) control.add(new Option(v || "—", v));
  else if (lines) control.rows = lines;
  else {
    control.type = type;
    if (type === "number") control.step = "any";
  }
  control.name = key;
  control.setAttribute("aria-label", label);
  if (type === "checkbox") control.checked = value;
  else control.value = value ?? "";
  control.read = () => {
    if (type === "number" && !Number.isFinite(control.valueAsNumber))
      throw Error(label + " の数値が必要です");
    return type === "number"
      ? control.valueAsNumber
      : type === "checkbox"
        ? control.checked
        : control.value;
  };
  control.commit = fn;
  if (fn) control.onchange = act(() => fn(control.read()));
  return el("label", "", label, control);
}
export const choice = (label, value, choices, fn) => field(label, value, fn, { choices });
export const read = (label) => label.lastElementChild.read();
export function dialog(title, items, fn, submit = "適用") {
  const d = $("dialog");
  // A late completion must not replace another form, its handlers or its errors.
  if (d.open) return false;
  const revision = $("#hash").title;
  d.oncancel = (e) => {
    if ($("#submit").disabled) e.preventDefault();
  };
  $("dialog h2").textContent = title;
  $("#fields").replaceChildren(...items);
  $("#submit").textContent = submit;
  $("#problem").textContent = "";
  $("#cancel").onclick = () => d.close();
  $("form").onsubmit = act(async (e) => {
    e.preventDefault();
    $("#problem").textContent = "";
    if ($("#submit").disabled) return;
    if ($("#hash").title !== revision)
      throw Error("編集中に版が変わりました。入力をコピーして開き直してください");
    $("#submit").disabled = true;
    $("#cancel").disabled = true;
    $("#fields").inert = true;
    try {
      await fn();
      d.close();
    } finally {
      $("#fields").inert = false;
      $("#cancel").disabled = false;
      $("#submit").disabled = false;
    }
  });
  d.showModal();
  return true;
}
export const ids = (items) => items.map((o) => o.id);
export function fresh(items, prefix) {
  const taken = new Set(ids(items));
  let n = 1;
  while (taken.has(prefix + "-" + n)) n++;
  return prefix + "-" + n;
}
export const op = (collection, value, action = "set") => ({
  collection,
  op: action,
  id: value.id,
  ...(action === "remove" ? {} : { value }),
});
export const json = (s) => parseJson(s, 4 * 1024 * 1024, 300000, 120);
export function advanced(ctx, collection, value) {
  return button("詳細 JSON", () => {
    const box = field(collection, JSON.stringify(value, null, 2), null, { lines: 15 });
    dialog(value.id, [box], () => ctx.patch([op(collection, json(read(box)))]));
  });
}
export const modify = (obj, fn) => {
  const copy = structuredClone(obj);
  fn(copy);
  return copy;
};
