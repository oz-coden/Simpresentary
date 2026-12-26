import { arrange, fresh, group, paste, remove, subtree, ungroup } from "./objects.mjs";
// Local editing state follows the open document. Only an edit callback
// may change its objects, so actions share the same undo transaction.
export function objectActions({
  scene,
  selection: readSelection,
  preview,
  select,
  edit,
  center: readCenter,
  boxes,
  confirmDelete,
}) {
  let clipboard = [];
  const locks = new Set(),
    priorOpacity = new Map();
  const key = (id) => `${scene().id}/${id}`;
  function add(kind, asset) {
    if (preview()) return;
    const center = readCenter();
    edit((_, s, t) => {
      const id = fresh(s.objects, kind),
        o = { id, kind, x: Math.round(center.x - 110), y: Math.round(center.y - 60) };
      if (kind === "text")
        Object.assign(o, { text: "テキスト", fontSize: 42, y: Math.round(center.y) });
      else if (kind === "line")
        Object.assign(o, {
          points: [
            { x: 0, y: 0 },
            { x: 220, y: 120 },
          ],
          stroke: "#5546cf",
          strokeWidth: 6,
        });
      else
        Object.assign(o, { width: 220, height: 120, ...(asset ? { asset } : { fill: "#796ae8" }) });
      s.objects.push(o);
      t.ids = [id];
    });
  }
  function act(action) {
    const selection = readSelection();
    if (preview() || (!selection.length && action !== "paste")) return;
    if (action === "group" && selection.length < 2) return;
    if (
      action === "ungroup" &&
      (selection.length !== 1 ||
        scene().objects.find((o) => o.id === selection[0])?.kind !== "group")
    )
      return;
    if (action === "copy") {
      clipboard = structuredClone(subtree(scene().objects, selection));
      return;
    }
    if (action === "lock") {
      for (const id of selection) locks.add(key(id));
      select([]);
      return;
    }
    if (action === "delete") {
      const ids = new Set(subtree(scene().objects, selection).map((o) => o.id));
      if (
        scene().steps.some((s) => s.animations.some((a) => ids.has(a.target))) &&
        !confirmDelete()
      )
        return;
    }
    edit((_, s, t, items) => {
      if (action === "paste" || action === "duplicate") {
        const source = action === "paste" ? clipboard : subtree(s.objects, t.ids);
        if (!source.length) return false;
        t.ids = paste(s.objects, source);
      } else if (action === "delete") {
        remove(s, t.ids);
        t.ids = [];
      } else if (action === "group") t.ids = group(s, items);
      else if (action === "ungroup") t.ids = ungroup(s, items[0]);
      else if (action === "hide") {
        const obj = items[0],
          id = key(obj.id);
        if (obj.opacity === 0) obj.opacity = priorOpacity.get(id) ?? 1;
        else {
          priorOpacity.set(id, obj.opacity ?? 1);
          obj.opacity = 0;
        }
      } else if (action === "front" || action === "back") {
        const rest = s.objects.filter((o) => !t.ids.includes(o.id));
        s.objects = action === "front" ? [...rest, ...items] : [...items, ...rest];
      } else arrange(items, boxes(), action);
    });
  }

  return {
    add,
    act,
    locked: (id) => locks.has(key(id)),
    unlock: (id) => locks.delete(key(id)),
    reset() {
      locks.clear();
      priorOpacity.clear();
      clipboard = [];
    },
  };
}
