import { fresh } from "./objects.mjs";

const keys = ["fill", "stroke", "strokeWidth", "fontSize", "fontId", "weight", "align"];
const uses = (d, id) =>
  [...d.scenes, ...d.layers].flatMap((s) => s.objects.filter((o) => o.style === id));
function assign(items, style) {
  for (const item of items) {
    if (style) {
      item.style = style.id;
      for (const k of keys) if (style[k] !== undefined) delete item[k];
    } else delete item.style;
  }
}
export function appearance({ doc, current, edit, field, button, element, p, items }) {
  const o = items[0];
  if (
    items.length === 2 &&
    items.every(
      (x) => x.kind !== "line" && !x.template && (x.space ?? "world") === (o.space ?? "world"),
    )
  ) {
    button(p, "コネクターで接続", () =>
      edit((_, s, t, [a, b]) => {
        const id = fresh(s.objects, "link");
        s.objects.unshift({
          id,
          kind: "line",
          space: a.space ?? "world",
          stroke: "#64748b",
          strokeWidth: 4,
          connection: { from: a.id, to: b.id, route: "straight" },
        });
        t.ids = [id];
      }),
    );
  }
  if (items.length === 1 && o.connection) {
    const c = o.connection;
    element(p, "h2", "コネクター");
    const candidates = current.objects
      .filter(
        (x) =>
          x.kind !== "line" &&
          !x.parent &&
          !x.template &&
          (x.space ?? "world") === (o.space ?? "world"),
      )
      .map((x) => x.id);
    for (const [k, title] of [
      ["from", "始点"],
      ["to", "終点"],
    ]) {
      const other = k === "from" ? c.to : c.from;
      field(
        title,
        c[k],
        (v, _, x) => {
          x.connection[k] = v;
        },
        [...new Set([c[k], ...candidates.filter((id) => id !== other)])],
      );
      const port = k + "Port";
      const ports = ["自動", "中心", "左", "右", "上", "下"],
        values = ["", "center", "left", "right", "top", "bottom"];
      field(
        title + "の位置",
        ports[values.indexOf(c[port] ?? "")],
        (v, _, x) => {
          if (v === "自動") delete x.connection[port];
          else x.connection[port] = values[ports.indexOf(v)];
        },
        ports,
      );
    }
    const routes = { 直線: "straight", 折れ線: "elbow", 曲線: "curve" };
    field(
      "線の種類",
      Object.keys(routes).find((k) => routes[k] === c.route),
      (v, _, x) => {
        x.connection.route = routes[v];
        delete x.connection.bend;
      },
      Object.keys(routes),
    );
    if (c.route !== "straight")
      field(
        "曲げ幅",
        c.bend ?? (c.route === "curve" ? 60 : 0),
        (v, _, x) => {
          x.connection.bend = v;
        },
        "number",
      );
  }
  if (!items.every((x) => !["group", "image"].includes(x.kind))) return;
  const styles = doc.styles;
  const style = styles.find((st) => items.every((x) => x.style === st.id));
  element(p, "h2", "共有スタイル");
  field(
    "スタイル",
    style?.id ?? "",
    (v, s, _, d, t) =>
      assign(
        s.objects.filter((x) => t.ids.includes(x.id)),
        d.styles.find((st) => st.id === v),
      ),
    ["", ...styles.map((s) => s.id)],
  );
  button(p, "選択から作成", () => {
    const id = prompt(
      "スタイル ID（英数字・ハイフン・アンダースコア）",
      fresh(styles, "style"),
    )?.trim();
    if (!id) return;
    edit((d, _, __, chosen) => {
      const first = chosen[0],
        base = d.styles.find((st) => st.id === first.style);
      const st = { id };
      for (const k of keys) {
        const value = first[k] ?? base?.[k];
        if (value !== undefined) st[k] = value;
      }
      d.styles.push(st);
      assign(chosen, st);
    });
  });
  if (!style) return;
  element(p, "small", "共有値を編集すると、個別指定のないすべての使用箇所に反映されます。");
  for (const [k, label, type] of [
    ["fill", "共有の塗り", "text"],
    ["stroke", "共有の線色", "text"],
    ["strokeWidth", "共有の線幅", "number"],
    ["fontSize", "共有の文字サイズ", "number"],
    ["weight", "共有の太さ", "number"],
    ["align", "共有の文字揃え", ["", "left", "center", "right"]],
    [
      "fontId",
      "共有フォント",
      ["", ...doc.assets.filter((a) => a.mime.startsWith("font/")).map((a) => a.id)],
    ],
  ]) {
    const input = field(
      label,
      style[k] ?? "",
      (v, _, __, d) => {
        const st = d.styles.find((x) => x.id === style.id);
        if (v === "") delete st[k];
        else st[k] = v;
      },
      type,
      false,
      true,
    );
    input.placeholder = "未指定";
  }
  button(p, "個別指定を解除", () =>
    edit((_, __, ___, chosen) => {
      for (const item of chosen) for (const k of keys) delete item[k];
    }),
  );
  button(p, "スタイルを削除", () => {
    if (!confirm("現在の見た目を各オブジェクトに残して共有スタイルを削除しますか？")) return;
    edit(
      (d) => {
        const st = d.styles.find((x) => x.id === style.id);
        for (const item of uses(d, style.id)) {
          for (const k of keys) if (st[k] !== undefined) item[k] ??= st[k];
          delete item.style;
        }
        d.styles = d.styles.filter((x) => x.id !== style.id);
      },
      { allScenes: true },
    );
  });
}
