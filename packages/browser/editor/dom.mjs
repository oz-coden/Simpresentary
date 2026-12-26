export const $ = (id) => document.getElementById(id);
export function element(parent, tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text ?? "";
  el.className = cls ?? "";
  parent.append(el);
  return el;
}
export function button(parent, label, handler, disabled = false, active = false) {
  const b = element(parent, "button", label, active ? "active" : "");
  b.type = "button";
  b.title = label;
  b.onclick = handler;
  b.disabled = disabled;
  return b;
}
