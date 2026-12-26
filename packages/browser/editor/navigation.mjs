import { $, button, element } from "./dom.mjs";
import { fresh } from "./objects.mjs";

function actions(id, index, count, fn, first = false) {
  const nav = $(id);
  nav.replaceChildren();
  button(nav, "←", () => fn("earlier"), first || index <= 0).title = "前へ移動";
  button(nav, "→", () => fn("later"), first || index >= count - 1).title = "後へ移動";
  button(nav, "複製", () => fn("duplicate"), first);
  button(nav, "削除", () => fn("remove"), first || (id === "sceneActions" && count === 1));
}

// Keep focus and scroll position on rows that survive an edit. Stable IDs
// also let us move existing rows when the scene or object order changes.
function rows(panel, entries, update) {
  const existing = new Map(Array.from(panel.children, (node) => [node.dataset.row, node]));
  let index = 0;
  for (const entry of entries) {
    const key = String(entry.id);
    let node = existing.get(key);
    if (!node) {
      node = document.createElement("button");
      node.type = "button";
      node.dataset.row = key;
    }
    existing.delete(key);
    if (panel.children[index] !== node) panel.insertBefore(node, panel.children[index] ?? null);
    update(node, entry, index++);
  }
  for (const node of existing.values()) node.remove();
}
function label(node, text, active, handler) {
  if (node.textContent !== text) node.textContent = text;
  node.classList.toggle("active", active);
  node.onclick = handler;
}

export function navigation({ edit, jump, select, toggle, locked, unlock, add }) {
  function listChange(type, op) {
    if (op === "remove" && !confirm(`${type === "scene" ? "シーン" : "ステップ"}を削除しますか？`))
      return;
    edit((d, s, t) => {
      const isScene = type === "scene",
        list = isScene ? d.scenes : s.steps;
      let i = isScene ? t.scene : t.step - 1;
      if (op === "remove") {
        const [removed] = list.splice(i, 1);
        if (!isScene) {
          const released = new Set(
            removed.animations.filter((a) => a.cloneEveryMs).map((a) => a.target),
          );
          for (const step of s.steps) for (const a of step.animations) released.delete(a.target);
          for (const item of s.objects) if (released.has(item.id)) delete item.template;
        }
        i = Math.min(i, list.length - 1);
      } else if (op === "new" || op === "duplicate") {
        const copy =
          op === "duplicate"
            ? structuredClone(list[i])
            : isScene
              ? { objects: [], steps: [] }
              : { animations: [] };
        if (isScene) copy.id = fresh(list, "scene");
        list.splice(++i, 0, copy);
      } else {
        const [item] = list.splice(i, 1);
        i += op === "earlier" ? -1 : 1;
        list.splice(i, 0, item);
      }
      t.scene = isScene ? i : t.scene;
      t.step = isScene ? 0 : i + 1;
      t.ids = [];
    });
  }
  $("addScene").onclick = () => listChange("scene", "new");
  $("addStep").onclick = () => listChange("step", "new");

  function objects(scene, selection, preview) {
    const ids = new Set(selection);
    rows($("objects"), scene.objects.filter((o) => !o.parent).reverse(), (b, o) => {
      const prefix = locked(o.id) ? "🔒 " : o.opacity === 0 ? "◌ " : "";
      label(b, prefix + (o.text?.split("\n")[0] || o.id), ids.has(o.id), (e) => {
        unlock(o.id);
        if (e.shiftKey) toggle(o.id);
        else select([o.id]);
      });
      b.disabled = preview;
      b.title = locked(o.id) ? "ロック解除 " + o.id : o.id + " · " + o.kind;
      b.dataset.object = o.id;
    });
  }
  let last;
  function refresh(d, pos, previewing) {
    const s = d.scenes[pos.scene];
    if (last?.scenes !== d.scenes || last.scene !== pos.scene) {
      rows($("scenes"), d.scenes, (b, item, i) => {
        label(b, String(i + 1).padStart(2, "0") + "　" + item.id, i === pos.scene, () => jump(i));
        b.title = b.textContent;
      });
    }
    if (last?.scene !== pos.scene || last.scenes.length !== d.scenes.length)
      actions("sceneActions", pos.scene, d.scenes.length, (op) => listChange("scene", op));
    if (last?.steps !== s.steps || last.step !== pos.step || last.scene !== pos.scene) {
      rows(
        $("steps"),
        Array.from({ length: s.steps.length + 1 }, (_, id) => ({ id })),
        (b, { id: i }) => {
          label(b, i ? s.steps[i - 1].name || "Step " + i : "初期表示", i === pos.step, () =>
            jump(pos.scene, i),
          );
          b.title = b.textContent;
        },
      );
      $("steps").querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      actions(
        "stepActions",
        pos.step - 1,
        s.steps.length,
        (op) => listChange("step", op),
        !pos.step,
      );
    }
    $("position").textContent = pos.ended ? "終了" : s.id + " / Step " + pos.step;
    if (last?.preview !== previewing) {
      $("editBase").hidden = !previewing;
      for (const el of document.querySelectorAll("[data-add]")) el.disabled = previewing;
    }
    if (last?.layers !== d.layers || last.overrides !== s.layers || last.scene !== pos.scene) {
      $("layers").replaceChildren();
      for (const l of d.layers) {
        const label = element($("layers"), "label"),
          c = element(label, "input");
        c.type = "checkbox";
        c.checked = s.layers?.find((x) => x.id === l.id)?.visible ?? l.visible ?? true;
        label.append(` ${l.id}`);
        c.onchange = () =>
          edit((_, s) => {
            s.layers = [
              ...(s.layers ?? []).filter((x) => x.id !== l.id),
              { id: l.id, visible: c.checked },
            ];
          });
      }
      if (!d.layers.length) element($("layers"), "small", "共有レイヤーなし");
    }
    if (last?.assets !== d.assets || last.preview !== previewing) {
      $("assets").replaceChildren();
      for (const a of d.assets)
        button(
          $("assets"),
          a.id,
          () => add("image", a.id),
          previewing || !a.mime.startsWith("image/"),
        );
    }
    last = {
      scenes: d.scenes,
      scene: pos.scene,
      step: pos.step,
      steps: s.steps,
      layers: d.layers,
      overrides: s.layers,
      assets: d.assets,
      preview: previewing,
    };
  }
  return {
    refresh,
    objects,
    invalidate() {
      last = undefined;
    },
  };
}
