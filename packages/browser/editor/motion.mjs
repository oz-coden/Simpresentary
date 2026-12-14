import { defaultTimePolicy, PROPERTY_DEFAULTS, PROPERTY_TYPES } from "@simpresentary/core";
import {
  $,
  advanced,
  button,
  choice,
  dialog,
  el,
  field,
  fresh,
  heading,
  hint,
  ids,
  op,
  read,
  row,
} from "./ui.mjs";

const easing = ["linear", "hold", "ease-in", "ease-out", "ease-in-out"];
const numeric = Object.keys(PROPERTY_TYPES).filter((k) => PROPERTY_TYPES[k] === "number");
function create(ctx) {
  const d = ctx.def,
    target = choice("対象", ctx.sel[0] ?? d.objects[0]?.id, ids(d.objects)),
    id = field("動き ID", fresh(d.animations, "motion")),
    kind = choice("プリセット", "reveal", ["reveal", "motion", "focus", "flow"]),
    property = choice("motion の属性", "x", numeric),
    from = field("始点", 0),
    to = field("終点", 320),
    duration = field("長さ ms", 600);
  dialog(
    "動きを追加",
    [
      id,
      target,
      kind,
      hint("reveal はフェード、focus はカメラ中心 X、flow は X の反復です。"),
      property,
      row(from, to),
      duration,
    ],
    async () => {
      if (read(kind) === "focus" && d.objects.find((o) => o.id === read(target))?.kind !== "camera")
        throw Error("カメラを選択してください");
      await ctx.send("preset", {
        kind: read(kind),
        target: read(target),
        id: read(id),
        property: read(property),
        from: read(from),
        to: read(to),
        durationUs: Math.round(read(duration) * 1000),
      });
      ctx.motion = read(id);
      ctx.track = 0;
      ctx.render();
    },
  );
}
function editKey(a, t, k, update) {
  const offset = field("位置 ms", (k?.offsetUs ?? Math.round(a.durationUs / 2)) / 1000);
  const value = field("値", k?.value ?? t.keys[0].value);
  const curve = choice(
    "イージング",
    Array.isArray(k?.easing) ? "custom" : (k?.easing ?? "linear"),
    [...easing, "custom"],
  );
  const bezier = field(
    "custom • 制御点",
    Array.isArray(k?.easing) ? k.easing.join(",") : "0.42,0,0.58,1",
  );
  dialog("キーフレーム", [offset, value, curve, bezier], () => {
    const next = {
      offsetUs: Math.round(read(offset) * 1000),
      value: read(value),
      easing: read(curve) === "custom" ? read(bezier).split(",").map(Number) : read(curve),
    };
    return update({
      keys: [...t.keys.filter((x) => x !== k), next].sort((x, y) => x.offsetUs - y.offsetUs),
    });
  });
}
export function animation(ctx, box) {
  const d = ctx.def,
    list = d.animations,
    a =
      list.find((x) => x.id === ctx.motion) ??
      list.find((x) => ctx.sel.includes(x.targetId)) ??
      list[0];
  box.append(
    row(
      heading("アニメーション"),
      button("＋ 追加", () => create(ctx)),
    ),
  );
  if (!a) {
    box.append(hint("対象を選び、プリセットから動きを作成します。"));
    return;
  }
  const commit = (part) => ctx.patch([op("animations", { ...a, ...part })]);
  const index = Math.min(ctx.track ?? 0, a.tracks.length - 1),
    t = a.tracks[index];
  const update = (part) =>
    commit({ tracks: a.tracks.map((v, i) => (i === index ? { ...v, ...part } : v)) });
  const select = (i) => {
    ctx.track = i;
    ctx.render();
  };
  box.append(
    choice("定義", a.id, ids(list), (id) => {
      ctx.motion = id;
      select(0);
    }),
    choice("対象", a.targetId, ids(d.objects), (targetId) => commit({ targetId })),
    row(
      field("長さ ms", a.durationUs / 1000, (ms) => {
        const durationUs = Math.round(ms * 1000);
        return commit({
          durationUs,
          tracks: a.tracks.map((t) => ({
            ...t,
            keys: t.keys.map((k) => ({
              ...k,
              offsetUs: Math.round((k.offsetUs / a.durationUs) * durationUs),
            })),
          })),
        });
      }),
      field("反復（0 無限）", a.count ?? 0, (n) => commit({ count: n || null })),
    ),
    row(
      choice("scope", a.scope, ["State", "Session", "Object", "Manual"], (scope) =>
        commit({ scope }),
      ),
      choice("Back 時間", a.historyTimePolicy ?? "", ["", "continue", "restore", "restart"], (v) =>
        commit({ historyTimePolicy: v || undefined }),
      ),
    ),
    hint("— は scope 既定値 " + defaultTimePolicy(a.scope)),
    row(
      choice("方向", a.direction, ["normal", "reverse"], (direction) => commit({ direction })),
      choice("終了", a.fill, ["hold", "restore"], (fill) => commit({ fill })),
      field("往復", a.alternate, (alternate) => commit({ alternate })),
    ),
    heading("トラック"),
    row(
      choice(
        "属性",
        index,
        a.tracks.map((v, i) => i + " · " + v.property),
        (v) => select(Number.parseInt(v, 10)),
      ),
      button("＋ Track", () => {
        const attr = choice("属性", "y", Object.keys(PROPERTY_TYPES));
        dialog("トラックを追加", [attr], async () => {
          const property = read(attr),
            value =
              d.objects.find((o) => o.id === a.targetId)?.base[property] ??
              PROPERTY_DEFAULTS[property];
          await commit({
            tracks: [
              ...a.tracks,
              {
                property,
                priority: 0,
                composition: "Replace",
                keys: [0, a.durationUs].map((offsetUs) => ({ offsetUs, value, easing: "linear" })),
              },
            ],
          });
          select(a.tracks.length);
        });
      }),
    ),
    row(
      choice(
        "合成",
        t.composition,
        PROPERTY_TYPES[t.property] === "number" ? ["Replace", "Add", "Multiply"] : ["Replace"],
        (composition) => update({ composition }),
      ),
      field("優先度", t.priority, (priority) => update({ priority })),
    ),
    row(
      button("Track 削除", () => commit({ tracks: a.tracks.filter((v) => v !== t) })),
      advanced(ctx, "animations", a),
    ),
    hint("開始する状態を左で選択して entry に登録します。"),
    row(
      ...["start", "retarget"].map((action) =>
        button(action + " @ " + ctx.state.id, () =>
          ctx.patch([
            op("states", { ...ctx.state, entry: [...ctx.state.entry, { op: action, id: a.id }] }),
          ]),
        ),
      ),
    ),
    button("定義を削除", () => ctx.patch([op("animations", a, "remove")])),
  );
  box.querySelector('[aria-label="属性"]').selectedIndex = index;
  const strip = $("#strip"),
    lower = $("#lower");
  strip.replaceChildren(
    heading(t.property + " · " + a.id),
    el("span", "spacer"),
    button("＋ キー", () => editKey(a, t, null, update), "outline"),
    button("原稿", () => ctx.tab("属性")),
  );
  const line = el("div", "track"),
    buttons = row();
  for (const k of t.keys) {
    const label = k.offsetUs / 1000 + " ms · " + k.value + " / " + k.easing;
    const open = () => editKey(a, t, k, update),
      mark = button("◆", open, "", label);
    mark.style.left = (k.offsetUs / a.durationUs) * 100 + "%";
    line.append(mark);
    buttons.append(button(label, open));
    if (k !== t.keys[0] && k !== t.keys.at(-1))
      buttons.append(button("×", () => update({ keys: t.keys.filter((v) => v !== k) })));
  }
  lower.replaceChildren(line, buttons);
}
