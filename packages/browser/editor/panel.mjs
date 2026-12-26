// Each parent has its own cursor. Reuse controls in place and trim only
// obsolete children, so a commit in one field does not blur the next.
export function panelRows(...roots) {
  const cursor = new Map(roots.map((root) => [root, 0]));
  function element(parent, tag, text, cls) {
    const index = cursor.get(parent) ?? 0;
    cursor.set(parent, index + 1);
    let el = parent.children[index];
    if (el?.localName !== tag || (tag === "label" && el.firstChild?.nodeValue !== text)) {
      el = document.createElement(tag);
      parent.insertBefore(el, parent.children[index] ?? null);
    }
    if (tag === "label" && !el.firstChild) el.append(document.createTextNode(text));
    else if (tag !== "label" && text && text !== el.textContent) el.textContent = text;
    if (cls !== undefined && el.className !== cls) el.className = cls;
    if (["label", "nav", "i", "button"].includes(tag)) cursor.set(el, 0);
    return el;
  }
  function button(parent, label, handler, disabled = false) {
    const b = element(parent, "button", label);
    if (b.type !== "button") b.type = "button";
    if (b.title !== label) b.title = label;
    if (b.disabled !== disabled) b.disabled = disabled;
    b.onclick = handler;
    return b;
  }
  function finish() {
    for (const [parent, used] of cursor)
      while (parent.childElementCount > used) parent.lastElementChild.remove();
    cursor.clear();
  }
  return { element, button, finish };
}

export function optionsFor(select, choices) {
  for (const [i, [value, label]] of choices.entries()) {
    let option = select.options[i];
    if (!option) {
      option = document.createElement("option");
      select.append(option);
    }
    if (option.textContent !== label) option.textContent = label;
    if (option.value !== String(value)) option.value = value;
  }
  while (select.options.length > choices.length) select.lastElementChild.remove();
}

const typing = new WeakSet();
export function fieldValue(el, value) {
  const text = String(value ?? "");
  if (el.value !== text && !(el === document.activeElement && typing.has(el))) el.value = text;
  if (el.localName !== "select") {
    el.oninput = () => typing.add(el);
    el.onblur = () => typing.delete(el);
  }
}
