import { focusRegion, PROPERTY_DEFAULTS } from "@simpresentary/core";
import { publicScene } from "../../session/projection.mjs";
import { corners, roots } from "./stage.mjs";
import {
  $,
  advanced,
  button,
  choice,
  details,
  dialog,
  el,
  field,
  fresh,
  heading,
  hint,
  ids,
  item,
  op,
  read,
  row,
} from "./ui.mjs";

const glyph = { camera: "◎", text: "T", group: "▱", shape: "□", path: "∿", svg: "◇", image: "▧" };
const fonts = (def) => ids(def.assets.filter((a) => a.mime.startsWith("font/")));
const images = (def) => ids(def.assets.filter((a) => a.mime.startsWith("image/")));
export function outline(ctx) {
  const box = $("#outline"),
    list = ctx.def.objects;
  box.replaceChildren(heading("オブジェクト  ·  " + list.length));
  const tree = (parent, depth) => {
    for (const o of list
      .filter((o) => o.parentId === parent)
      .sort((a, b) => (b.order ?? 0) - (a.order ?? 0) || b.id.localeCompare(a.id))) {
      const b = item(
        glyph[o.kind],
        o.id,
        (e) => (e.shiftKey || e.ctrlKey || e.metaKey ? ctx.toggle(o.id) : ctx.select([o.id])),
        ctx.sel.includes(o.id),
        !o.initial
          ? "待機"
          : o.base.visible === false
            ? "非表示"
            : o.parentId
              ? ""
              : o.space === "screen"
                ? "S"
                : "W",
      );
      b.dataset.object = o.id;
      b.style.paddingLeft = 8 + depth * 12 + "px";
      box.append(b);
      if (o.kind === "group") tree(o.id, depth + 1);
    }
  };
  tree(undefined, 0);
}
function subtree(objects, selection) {
  const set = new Set(selection);
  for (let i = 0; i < 32; i++) for (const o of objects) if (set.has(o.parentId)) set.add(o.id);
  return objects.filter((o) => set.has(o.id));
}
export function copy(ctx) {
  if (!ctx.sel.length) return;
  const list = subtree(ctx.def.objects, ctx.sel);
  if (list.length > 500 || list.some((o) => o.kind === "camera"))
    throw Error("カメラ以外の500要素まで選択してください");
  ctx.clip = structuredClone(list);
  $("#status").textContent = list.length + " 要素をコピーしました";
}
export async function paste(ctx) {
  if (!ctx.clip) return;
  const taken = [...ctx.def.objects],
    map = new Map();
  for (const o of ctx.clip) {
    const id = fresh(taken, o.id.slice(0, 62) + "-copy");
    taken.push({ id });
    map.set(o.id, id);
  }
  const sel = [];
  const ops = structuredClone(ctx.clip).map((o) => {
    o.id = map.get(o.id);
    if (map.has(o.parentId)) o.parentId = map.get(o.parentId);
    else {
      sel.push(o.id);
      o.base.x = (o.base.x ?? 0) + 24;
      o.base.y = (o.base.y ?? 0) + 24;
    }
    if (map.has(o.pathBinding?.pathId)) o.pathBinding.pathId = map.get(o.pathBinding.pathId);
    return op("objects", o, "add");
  });
  await ctx.patch(ops);
  ctx.select(sel);
}
export async function group(ctx) {
  const list = roots(ctx.def, ctx.sel),
    first = list[0];
  if (
    !first ||
    list.some(
      (o) =>
        !o.initial ||
        o.kind === "camera" ||
        o.parentId !== first.parentId ||
        (o.space ?? "world") !== (first.space ?? "world"),
    )
  )
    throw Error("同じ親・座標系の初期要素を選んでください");
  const id = fresh(ctx.def.objects, "group");
  const g = {
    id,
    kind: "group",
    initial: true,
    base: {},
    order: Math.max(...list.map((o) => o.order ?? 0)),
    ...(first.parentId ? { parentId: first.parentId } : { space: first.space ?? "world" }),
  };
  // Identity grouping keeps key values and state actions expressed in the same coordinates.
  const changes = list.map((o) => op("objects", { ...o, parentId: id, space: undefined }));
  await ctx.patch([op("objects", g, "add"), ...changes]);
  ctx.select([id]);
}
export function remove(ctx) {
  const list = subtree(ctx.def.objects, ctx.sel);
  if (
    !list.length ||
    (list.length > ctx.sel.length && !confirm("子を含む " + list.length + " 要素を削除しますか？"))
  )
    return;
  return ctx.patch(list.map((o) => op("objects", o, "remove")));
}
export async function insert(ctx, kind, assetId) {
  if (kind === "camera") {
    const current = ctx.def.objects.find((o) => o.kind === "camera");
    if (current) {
      ctx.select([current.id]);
      return;
    }
  }
  const id = kind === "camera" ? "camera" : fresh(ctx.def.objects, kind);
  if (kind === "text" && !fonts(ctx.def).length)
    throw Error("素材パネルからフォントを登録してください");
  await ctx.send("preset", { kind, id, assetId, fontId: fonts(ctx.def)[0] });
  ctx.select([id]);
}
export function toolbar(ctx) {
  const nav = $("#tools");
  nav.replaceChildren(
    ...[
      ["Ｔ 文字", "text"],
      ["□ 図形", "rect"],
      ["→ 矢印", "arrow"],
      ["◎ カメラ", "camera"],
    ].map(([label, kind]) => button(label, () => insert(ctx, kind))),
    el("span", "divider"),
    button("グループ", () => group(ctx)),
    button("複製", () => {
      copy(ctx);
      return paste(ctx);
    }),
    button("削除", () => remove(ctx)),
  );
}
export function properties(ctx, box) {
  const d = ctx.def,
    o = d.objects.find((o) => o.id === ctx.sel[0]);
  if (!o || ctx.sel.length !== 1) {
    box.append(
      heading(o ? ctx.sel.length + " 個を選択" : "デザイン"),
      hint("クリックで選択、Shift で追加。下の丸で拡縮、上の丸で回転。Shift で比率固定・15°刻み。"),
      hint("中ボタンでパン、ホイールでズーム。キー移動は親の座標系です。"),
      hint("S は Screen、W は World。定義の初期配置を表示中。"),
    );
    return;
  }
  const commit = (changes) => ctx.patch([op("objects", { ...o, ...changes })]);
  const base = (changes) => commit({ base: { ...o.base, ...changes } });
  const paint = (changes) => commit({ paint: { ...o.paint, ...changes } });
  const prop = (label, k, options) =>
    field(
      label,
      o.base[k] ??
        (o.kind === "camera" ? ctx.stage.frame?.camera[k] : undefined) ??
        PROPERTY_DEFAULTS[k],
      (v) => base({ [k]: v }),
      { key: k, ...options },
    );
  box.append(heading(o.id), hint(o.kind + "  /  base" + (!o.initial ? " • 実行中の生成対象" : "")));
  if (o.kind === "camera") {
    box.append(
      row(prop("中心 X", "centerX"), prop("中心 Y", "centerY")),
      row(prop("倍率", "zoom"), prop("回転 °", "rotationDeg")),
      button(
        "領域にフォーカス",
        () => {
          const nodes = ctx.stage.frame.nodes.filter((n) => n.space === "world");
          const ref = choice("対象", nodes[0]?.id, ids(nodes)),
            padding = field("余白", 40);
          dialog("World の範囲", [ref, padding], () => {
            const n = nodes.find((n) => n.id === read(ref));
            if (!n) throw Error("World の対象がありません");
            const pts = corners(n, n.world),
              xs = pts.map((p) => p.x),
              ys = pts.map((p) => p.y),
              x = Math.min(...xs),
              y = Math.min(...ys);
            return base(
              focusRegion(
                d.logicalViewport,
                { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y },
                read(padding),
              ),
            );
          });
        },
        "outline",
      ),
    );
  } else {
    if (o.kind === "text")
      box.append(
        prop("テキスト", "text", { lines: 3 }),
        row(
          choice("フォント", o.paint?.fontId, fonts(d), (fontId) => paint({ fontId })),
          prop("サイズ", "fontSize"),
        ),
        row(
          choice("揃え", o.paint?.align ?? "left", ["left", "center", "right"], (align) =>
            paint({ align }),
          ),
          prop("行間", "lineHeight"),
        ),
      );
    if (o.kind === "image" || o.kind === "svg")
      box.append(
        choice("素材", o.base.assetId || o.assetId, images(d), (assetId) =>
          commit({ assetId, base: { ...o.base, assetId: undefined } }),
        ),
        choice("表示", o.paint?.fit ?? "contain", ["contain", "cover", "stretch"], (fit) =>
          paint({ fit }),
        ),
      );
    if (o.kind === "shape")
      box.append(
        row(
          choice("形状", o.paint?.shape ?? "rect", ["rect", "ellipse", "line", "arrow"], (shape) =>
            paint({ shape }),
          ),
          prop("角丸", "radius"),
        ),
      );
    box.append(
      el("h4", "", "配置と変形"),
      row(prop("X", "x"), prop("Y", "y")),
      row(prop("幅", "width"), prop("高さ", "height")),
      row(prop("倍率 X", "scaleX"), prop("倍率 Y", "scaleY")),
      row(
        prop("回転 °", "rotationDeg"),
        field("描画順", o.order ?? 0, (order) => commit({ order })),
      ),
    );
    const fill = o.paint?.fill ?? o.base.color ?? "#000000";
    const color = (v) => (o.paint?.fill ? paint({ fill: v }) : base({ color: v }));
    box.append(
      row(
        field("色", fill.slice(0, 7), color, { type: "color" }),
        field("HEX", fill, color),
        prop("不透明度", "opacity"),
      ),
      row(prop("表示", "visible"), prop("線幅", "strokeWidth")),
    );
    const blocked = ids(subtree(d.objects, [o.id]));
    const parents = ids(d.objects.filter((p) => p.kind === "group" && !blocked.includes(p.id)));
    box.append(
      row(
        choice("親（ローカル値維持）", o.parentId ?? "", ["", ...parents], (parentId) =>
          commit({
            parentId: parentId || undefined,
            space: parentId ? undefined : ctx.stage.frame?.nodes.find((n) => n.id === o.id)?.space,
          }),
        ),
        o.parentId
          ? null
          : choice("座標系", o.space ?? "world", ["world", "screen"], (space) => commit({ space })),
      ),
    );
    if (o.kind === "path" && o.paint?.path)
      box.append(field("Path", o.paint.path, (path) => paint({ path }), { lines: 3 }));
  }
  box.append(
    row(
      button("動きを設定", () => ctx.tab("動き")),
      advanced(ctx, "objects", o),
    ),
  );
}
export function assets(ctx, box) {
  box.append(
    heading("素材とフォント"),
    button(
      "＋ ファイルを登録",
      () => {
        const file = field("画像 / フォント", "", null, { type: "file" }),
          id = field("素材 ID", fresh(ctx.def.assets, "asset")),
          license = field("利用条件", "");
        file.lastElementChild.accept = ".ttf,.otf,.woff2,.png,.jpg,.jpeg,.webp,.svg";
        dialog(
          "素材を登録",
          [file, id, license, hint("利用権と投影範囲を確認してください。")],
          async () => {
            const f = file.lastElementChild.files[0];
            if (!f || f.size > 32 * 1024 * 1024) throw Error("32 MiB 以下の素材を選択してください");
            const data = await new Promise((resolve, reject) => {
              const r = new FileReader();
              r.onload = () => resolve(r.result.split(",")[1]);
              r.onerror = reject;
              r.readAsDataURL(f);
            });
            await ctx.send("asset", {
              data,
              suffix: f.name.split(".").pop().toLowerCase(),
              id: read(id),
              license: read(license),
            });
          },
        );
      },
      "outline",
    ),
    hint(
      "Ready は素材の復号結果。参照数は定義上の直接参照です。動的参照と公開可否は発表開始時にも検証します。",
    ),
  );
  let audience;
  try {
    audience = new Set(ids(publicScene(ctx.project).definition.assets));
  } catch (e) {
    box.append(hint("公開投影不可 · " + e.message));
  }
  for (const a of ctx.def.assets) {
    const refs = ctx.def.objects.filter((o) =>
      [o.assetId, o.base.assetId, o.paint?.fontId].includes(a.id),
    );
    const card = el(
      "div",
      "card",
      heading(a.id),
      hint(a.mime + " · " + a.bytes + " B · " + (ctx.ready ? "Ready" : "未準備")),
      hint((a.access ?? "public") + " / 直接参照 " + refs.length),
      hint(
        !audience ? "投影未確定" : audience.has(a.id) ? "Audience へ送信" : "Audience 送信対象外",
      ),
      details(
        "出典・SHA-256",
        hint(a.path),
        hint(a.license ?? "利用条件未記録"),
        el("code", "", a.sha256),
        ...refs.map((o) => button(o.id, () => ctx.select([o.id]))),
      ),
    );
    if (a.mime.startsWith("image/")) card.append(button("配置", () => insert(ctx, "image", a.id)));
    card.append(
      row(
        advanced(ctx, "assets", a),
        button("削除", () => ctx.patch([op("assets", a, "remove")])),
      ),
    );
    box.append(card);
  }
}
