import { appearance } from "./appearance.mjs";
import { $ } from "./dom.mjs";
import { fieldValue, optionsFor, panelRows } from "./panel.mjs";
export function renderProperties({ doc, scene, pos, edit, preview, act, items }) {
  const p = $("props"),
    o = items[0];
  const { element, button, finish } = panelRows(p);
  function field(label, value, update, kind = "text", half = false, clearable = false) {
    const color = ["背景色", "塗り", "線の色", "共有の塗り", "共有の線色"].includes(label);
    const wrap = element(p, "label", label, color ? "color-value" : half ? "half" : "");
    const el = element(
      wrap,
      Array.isArray(kind) ? "select" : kind === "area" ? "textarea" : "input",
    );
    if (Array.isArray(kind))
      optionsFor(
        el,
        kind.map((option) => [option, option || "標準"]),
      );
    else if (kind !== "area") {
      if (el.type !== kind) el.type = kind;
      if (kind === "number") el.step = "any";
    }
    fieldValue(el, value);
    el.setAttribute("aria-label", label);
    el.onchange = () => {
      if (kind === "number" && !el.value && !clearable) {
        el.value = value;
        return;
      }
      const v = kind === "number" && el.value ? Number(el.value) : el.value;
      edit((d, s, t, chosen) => update(v, s, chosen[0], d, t));
    };
    if (color) {
      const picker = element(p, "input");
      picker.type = "color";
      picker.value = value?.slice(0, 7) || "#162944";
      picker.setAttribute("aria-label", `${label}の選択`);
      picker.onchange = () => {
        el.value = picker.value + (value?.slice(7) ?? "");
        el.dispatchEvent(new Event("change"));
      };
    }
    return el;
  }
  if (!o) {
    const s = scene();
    field("シーン ID", s.id, (v, s) => {
      s.id = v;
    });
    if (pos.step)
      field("ステップ名", s.steps[pos.step - 1].name, (v, s, _, _d, t) => {
        s.steps[t.step - 1].name = v;
      });
    field("背景色", s.background ?? "#ffffff", (v, s) => {
      s.background = v;
    });
    element(p, "h2", "発表カメラ");
    for (const [k, label, def] of [
      ["x", "中心 X", doc().viewport.width / 2],
      ["y", "中心 Y", doc().viewport.height / 2],
      ["scale", "倍率", 1],
    ]) {
      field(
        label,
        s.camera?.[k] ?? def,
        (v, s) => {
          s.camera = { ...s.camera, [k]: v };
        },
        "number",
        k !== "scale",
      );
    }
    element(
      p,
      "small",
      preview()
        ? "試写中。図形を編集するには初期表示に戻ります。"
        : "図形を選択して位置や見た目を編集。文字はダブルクリックで入力できます。",
    );
    return finish();
  }
  element(p, "b", items.length === 1 ? o.id : `${items.length} 個を選択`);
  if (items.length === 1) {
    const style = doc().styles.find((s) => s.id === o.style) ?? {};
    function prop(k, label, def, type = "number") {
      field(
        label,
        o[k] ?? style[k] ?? def,
        (v, _, item) => {
          if (v === "") delete item[k];
          else item[k] = v;
        },
        type,
        type === "number",
      );
    }
    if (o.kind === "text")
      field(
        "テキスト",
        o.text,
        (v, _, item) => {
          item.text = v;
        },
        "area",
      );
    if (!o.connection) {
      prop("x", "X", 0);
      prop("y", "Y", 0);
      if (o.width) {
        prop("width", "幅", o.width);
        prop("height", "高さ", o.height);
      }
      prop("scale", "拡大率", 1);
      prop("rotation", "回転 °", 0);
    }
    prop("opacity", "不透明度", 1);
    if (o.kind === "rect") prop("radius", "角丸", 0);
    if (o.kind === "text") {
      prop("fontSize", "文字サイズ", 40);
      prop("weight", "太さ", 400);
      prop("align", "文字揃え", "left", ["left", "center", "right"]);
      prop("fontId", "フォント", "", [
        "",
        ...doc()
          .assets.filter((a) => a.mime.startsWith("font/"))
          .map((a) => a.id),
      ]);
    }
    if (!["image", "group"].includes(o.kind)) {
      if (o.kind !== "line") prop("fill", "塗り", "#162944", "text");
      if (o.kind !== "text") {
        prop("stroke", "線の色", "", "text");
        prop("strokeWidth", "線幅", 2);
      }
    }
    if (!o.connection) prop("space", "座標系", "world", ["world", "screen"]);
    if (o.kind === "group")
      for (const child of scene().objects.filter((c) => c.parent === o.id && c.kind === "text")) {
        field(
          child.id,
          child.text,
          (v, s) => {
            s.objects.find((c) => c.id === child.id).text = v;
          },
          "area",
        );
      }
  }
  appearance({ doc: doc(), current: scene(), edit, field, button, element, p, items });
  const nav = element(p, "nav");
  for (const [label, action] of [
    ["複製", "duplicate"],
    ["前面", "front"],
    ["背面", "back"],
    ["削除", "delete"],
    ["ロック", "lock"],
  ])
    button(nav, label, () => act(action));
  if (items.length === 1) {
    button(nav, o.opacity === 0 ? "表示" : "非表示", () => act("hide"));
    if (o.kind === "group") button(nav, "グループ解除", () => act("ungroup"));
  } else {
    if (!items.some((x) => x.connection)) button(nav, "グループ化", () => act("group"));
    for (const [label, action] of [
      ["左揃え", "leftX"],
      ["上揃え", "topY"],
      ["横中央", "centerX"],
      ["縦中央", "centerY"],
      ["横等間隔", "spaceX"],
      ["縦等間隔", "spaceY"],
    ])
      if (!items.some((x) => x.connection))
        button(nav, label, () => act(action), action.startsWith("space") && items.length < 3);
  }
  finish();
}
