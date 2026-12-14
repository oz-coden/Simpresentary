import { PROPERTY_TYPES } from "@simpresentary/core";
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
  json,
  op,
  read,
  row,
} from "./ui.mjs";

const stateOp = (s) => op("states", s);
const literal = (s, type) => (type === "string" ? s : json(s));
function create(ctx, link) {
  const d = ctx.def,
    s = ctx.state,
    id = field("状態 ID", fresh(d.states, "state"));
  dialog(
    link ? "次の状態を追加" : "独立した状態を追加",
    [id, hint(link ? "選択中の状態に next 遷移を追加します。" : "分岐から参照できます。")],
    async () => {
      const target = read(id),
        ops = [op("states", { id: target }, "add")];
      if (link)
        ops.push(
          stateOp({
            ...s,
            transitions: [
              ...s.transitions,
              { id: fresh(s.transitions, "next"), target, event: "next", priority: 0, actions: [] },
            ],
          }),
        );
      await ctx.patch(ops);
      ctx.stateId = target;
      ctx.render();
    },
  );
}
export function sequence(ctx) {
  const d = ctx.def,
    box = $("#sequence"),
    seen = new Set(),
    queue = [d.entryStateId],
    map = new Map(d.states.map((s) => [s.id, s]));
  box.replaceChildren(
    row(
      heading("進行"),
      button("＋ 次へ", () => create(ctx, true)),
    ),
  );
  for (const start of [d.entryStateId, ...ids(d.states)]) {
    if (seen.has(start)) continue;
    if (start !== d.entryStateId) queue.push(start);
    for (let i = 0; i < queue.length; i++) {
      const s = map.get(queue[i]);
      if (!s || seen.has(s.id)) continue;
      seen.add(s.id);
      const b = item(
        String(seen.size).padStart(2, "0"),
        s.id,
        () => {
          ctx.stateId = s.id;
          ctx.render();
        },
        ctx.stateId === s.id,
        s.transitions.length > 1 ? "⑂" : s.transitions.length ? "→" : "",
      );
      b.dataset.state = s.id;
      box.append(b);
      for (const t of [...s.transitions].sort(
        (a, b) => Number(b.event === "next") - Number(a.event === "next"),
      ))
        if (t.target) queue.push(t.target);
    }
    queue.length = 0;
  }
}
export function notes(ctx) {
  const s = ctx.state,
    n = ctx.def.notes.find((n) => n.id === s.notesRef),
    tab = ctx.noteTab ?? "script";
  const bar = $("#strip");
  bar.replaceChildren(
    ...[
      ["原稿", "script"],
      ["補足", "supplement"],
      ["指示", "instructions"],
    ].map(([label, k]) =>
      button(
        label,
        () => {
          ctx.noteTab = k;
          ctx.render();
        },
        k === tab ? "active" : "",
      ),
    ),
    el("span", "spacer"),
    el("small", "", s.id + "  /  " + (n?.id ?? "新規") + " · 発表者専用"),
  );
  const area = field(
    " ",
    n?.[tab] ?? "",
    (value) => {
      if (n) return ctx.patch([op("notes", { ...n, [tab]: value })]);
      const id = fresh(ctx.def.notes, "notes");
      return ctx.patch([
        op("notes", { id, script: "", [tab]: value }, "add"),
        stateOp({ ...s, notesRef: id }),
      ]);
    },
    { key: "notes", lines: 4 },
  );
  area.lastElementChild.setAttribute("aria-label", "発表者原稿");
  area.lastElementChild.placeholder = "この状態で話すことを入力…";
  $("#lower").replaceChildren(area);
}
function transition(ctx, t) {
  const d = ctx.def,
    s = ctx.state,
    id = field("遷移 ID", t?.id ?? fresh(s.transitions, "edge")),
    event = choice("イベント", t?.event ?? "next", ids(d.events)),
    target = choice(
      "遷移先",
      t ? (t.target ?? "") : (ids(d.states).find((v) => v !== s.id) ?? s.id),
      ["", ...ids(d.states)],
    );
  id.lastElementChild.disabled = !!t;
  const priority = field("優先度", t?.priority ?? 0),
    variable = choice("条件の変数", "", ["", ...ids(d.variables)]),
    cmp = choice("比較", "eq", ["eq", "lt", "gt"]),
    rhs = field("右辺", "0"),
    guard = field(
      "条件式 JSON（変数選択時は置換）",
      t?.guard ? JSON.stringify(t.guard) : "",
      null,
      { lines: 3 },
    );
  dialog(
    "遷移と分岐",
    [row(id, priority), row(event, target), row(variable, cmp, rhs), guard],
    () => {
      const v = d.variables.find((v) => v.id === read(variable)),
        dest = read(target);
      const next = {
        ...t,
        id: read(id),
        priority: read(priority),
        event: read(event),
        target: dest || undefined,
        reenter: dest === s.id || undefined,
        guard: v
          ? {
              op: read(cmp),
              left: { variable: v.id },
              right: { literal: literal(read(rhs), v.type) },
            }
          : read(guard)
            ? json(read(guard))
            : undefined,
      };
      return ctx.patch([
        stateOp({
          ...s,
          transitions: t
            ? s.transitions.map((x) => (x === t ? next : x))
            : [...s.transitions, next],
        }),
      ]);
    },
  );
}
function action(ctx, add) {
  const d = ctx.def,
    kind = choice("Action", "set-object", ["set-object", "start", "retarget", "set"]),
    obj = choice("オブジェクト", ctx.sel[0] ?? d.objects[0]?.id, ids(d.objects)),
    property = choice("属性", "visible", Object.keys(PROPERTY_TYPES)),
    value = field("値（文字はそのまま）", "true"),
    anim = choice("動き", d.animations[0]?.id, ids(d.animations)),
    variable = choice("変数", d.variables[0]?.id, ids(d.variables));
  dialog("Action を追加", [kind, row(obj, property), value, anim, variable], () => {
    const op = read(kind);
    if (op === "set-object")
      return add({
        op,
        id: read(obj),
        property: read(property),
        value: { literal: literal(read(value), PROPERTY_TYPES[read(property)]) },
      });
    if (op === "set")
      return add({
        op,
        variable: read(variable),
        value: {
          literal: literal(read(value), d.variables.find((v) => v.id === read(variable))?.type),
        },
      });
    return add({ op, id: read(anim) });
  });
}
function actions(ctx, title, list, save) {
  return el(
    "div",
    "",
    row(
      heading(title),
      button("＋ Action", () => action(ctx, (a) => save([...list, a]))),
    ),
    ...list.map((a, i) =>
      row(
        el("small", "", a.op + " " + a.id + " " + (a.property ?? "")),
        button("×", () => save(list.filter((_, j) => j !== i))),
      ),
    ),
  );
}
function define(ctx, k) {
  const id = field("ID", fresh(ctx.def[k], k.slice(0, -1))),
    type = choice("型", "number", ["number", "string", "boolean"]),
    value = field("初期値", "0"),
    fields = field("payload 型 JSON", "{}");
  dialog("定義を追加", [id, ...(k === "events" ? [fields] : [type, value])], () =>
    ctx.patch([
      op(
        k,
        {
          id: read(id),
          ...(k === "events"
            ? { fields: json(read(fields)) }
            : { type: read(type), initial: literal(read(value), read(type)) }),
        },
        "add",
      ),
    ]),
  );
}
export function graph(ctx, box) {
  const d = ctx.def,
    s = ctx.state,
    save = (part) => ctx.patch([stateOp({ ...s, ...part })]);
  box.append(
    row(
      heading(s.id),
      button("＋ 状態", () => create(ctx, false)),
    ),
    choice("原稿の参照（共有）", s.notesRef ?? "", ["", ...ids(d.notes)], (v) =>
      save({ notesRef: v || null }),
    ),
    actions(ctx, "entry", s.entry, (entry) => save({ entry })),
    actions(ctx, "exit", s.exit, (exit) => save({ exit })),
    row(
      heading("遷移"),
      button("＋ 分岐", () => transition(ctx)),
    ),
  );
  for (const t of s.transitions) {
    const set = (actions) =>
      save({ transitions: s.transitions.map((x) => (x === t ? { ...t, actions } : x)) });
    box.append(
      el(
        "div",
        "card",
        row(
          button(t.event + " → " + (t.target ?? "内部"), () => transition(ctx, t), "active"),
          button("×", () => save({ transitions: s.transitions.filter((x) => x !== t) })),
        ),
        hint(t.id + " · " + t.priority + (t.guard ? " · " + JSON.stringify(t.guard) : "")),
        actions(ctx, "通過時", t.actions, set),
      ),
    );
  }
  box.append(
    row(
      button("＋ イベント", () => define(ctx, "events")),
      button("＋ 変数", () => define(ctx, "variables")),
    ),
    row(
      advanced(ctx, "states", s),
      button("状態削除", () => ctx.patch([op("states", s, "remove")])),
    ),
    details(
      "イベント・変数",
      ...["events", "variables"].flatMap((k) =>
        d[k].map((v) => row(el("span", "", v.id), advanced(ctx, k, v))),
      ),
    ),
  );
  $("#strip").replaceChildren(heading("状態グラフ"), hint("有向辺を選択して移動 · ◇ 条件付き"));
  const lower = $("#lower");
  lower.replaceChildren();
  for (const node of d.states) {
    const go = (id) => () => {
      ctx.stateId = id;
      ctx.render();
    };
    lower.append(
      row(
        button(node.id, go(node.id), s.id === node.id ? "active" : ""),
        ...node.transitions.map((t) =>
          button(
            (t.guard ? "◇ " : "") + t.event + " → " + (t.target ?? "内部"),
            go(t.target ?? node.id),
            "",
            JSON.stringify(t),
          ),
        ),
        !node.transitions.length ? el("small", "", "終端") : null,
      ),
    );
  }
}
