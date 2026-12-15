import type { Action, ObjectDefinition } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import {
  arrow,
  camera,
  change,
  flow,
  focus,
  initialize,
  japanese,
  ms,
  node,
  note,
  play,
  project,
  rect,
  saveProject,
  screen,
  state,
  text,
  transition,
} from "@simpresentary/tools";

const ink = "#132e40",
  paper = "#f8f6ef",
  teal = "#007369",
  orange = "#ffbd75";
const label = (
  id: string,
  value: string,
  x: number,
  y: number,
  w: number,
  size: number,
  color = ink,
) => screen(text(id, value, x, y, w, size, color));
const center = (o: ObjectDefinition): ObjectDefinition => ({
  ...o,
  paint: { ...o.paint, align: "center" },
});
const head = (title: string, caption: string, tag: string): Action[] => [
  change("title", "text", title),
  change("caption", "text", caption),
  change("tag", "text", tag),
];
const cards = ["A", "B", "C"].flatMap((letter, i) => {
  const x = 243 + 272 * i,
    color = [teal, ink, orange][i] ?? ink;
  return [
    node("item" + letter, "group", { x, y: 282, visible: i < 2 }, { order: 4 }),
    { ...rect("tile" + letter, 0, 0, 226, 154, color), parentId: "item" + letter },
    {
      ...center(text("letter" + letter, letter, 0, 21, 226, 86, i === 2 ? ink : "#ffffff")),
      parentId: "item" + letter,
    },
  ];
});
export function build(draft = false) {
  const direction = (id: string, x: number) => {
    const a = arrow(id, x, 351, 105, ink);
    if (draft) return a;
    return { ...a, base: { ...a.base, anchorX: 0.5, anchorY: 0.5, rotationDeg: 180 } };
  };
  const objects = [
    camera(640, 360),
    rect("paper", -400, -200, 2100, 1300, paper, 0),
    screen(rect("rule", 66, 96, 1148, 2, "#cfdad6")),
    label("series", "DATA STRUCTURES    /    01", 66, 43, 600, 23, teal),
    center(label("tag", "01   INTRO", 975, 43, 240, 23, teal)),
    label("title", "キューの仕組み", 64, 125, 1150, 62),
    rect("track", 197, 260, 862, 198, "#e5ebe7"),
    direction("out", 63),
    direction("in", 1088),
    text("outLabel", "出口", 75, 389, 104, 26),
    text("inLabel", "入口", 1104, 389, 104, 26),
    ...cards,
    rect("line", 191, 492, 864, 4, "#b9cec9"),
    node(
      "pulse",
      "shape",
      { x: 1040, y: 484, width: 20, height: 20, color: teal },
      { paint: { shape: "ellipse" }, order: 6 },
    ),
    screen(rect("bar", 66, 568, 8, 75, teal)),
    label("caption", "先に入れたものから、順番に取り出す。", 100, 579, draft ? 405 : 1110, 37),
  ];
  return project({
    schemaVersion: 1,
    projectId: "fifo",
    entryStateId: "intro",
    logicalViewport: { width: 1280, height: 720 },
    objects,
    assets: [japanese],
    variables: [{ id: "queued", type: "boolean", initial: false }],
    events: [{ id: "quiz", fields: {} }],
    animations: [
      flow("stream", "pulse", 1040, 190, ms(2600)),
      focus("pan", 640, draft ? 716 : 676, ms(600)),
      focus("returnPan", draft ? 716 : 676, 640, ms(500)),
    ],
    visuals: [
      {
        id: "glide",
        durationUs: ms(400),
        targets: draft ? ["camera", "itemB", "itemC"] : ["camera"],
      },
    ],
    states: [
      state("intro", [transition("enqueue", "push")], [play("stream")], "start"),
      state(
        "push",
        [
          transition("remove", "pop"),
          transition("question", "quiz", "quiz", [], {
            op: "eq",
            left: { variable: "queued" },
            right: { literal: true },
          }),
        ],
        [
          ...head(
            "ENQUEUE   /   C を追加",
            "入口は右。先に入った A と B の後ろに C が並ぶ。",
            "02   PUSH",
          ),
          change("itemC", "visible", true),
          { op: "set", variable: "queued", value: { literal: true } },
          play("pan"),
        ],
        "push",
      ),
      state(
        "quiz",
        [transition("answer", "pop")],
        [
          ...head("次に出るのは？", "A、B、C の中で、最初に入ったのはどれだろう。", "03   QUIZ"),
          change("camera", "centerX", draft ? 716 : 676),
        ],
        "quiz",
      ),
      state(
        "pop",
        [transition("conclude", "end")],
        [
          ...head(
            "DEQUEUE   /   A を取り出す",
            "次は B。その次は C。残った順番は変わらない。",
            "04   POP",
          ),
          change("itemA", "visible", false),
          change("itemB", "x", 243),
          change("itemC", "x", 515),
          play("returnPan"),
        ],
        "pop",
      ),
      state(
        "end",
        [],
        [
          ...head(
            "FIFO   /   先入れ先出し",
            "入口で追加し、出口で取り出す。到着順を保つ。",
            "05   END",
          ),
        ],
        "end",
      ),
    ],
    notes: [
      note("start", "受付に並ぶ人を想像してください。最初に並んだ人から案内します。"),
      note("push", "右から C を追加しました。クイズを挟む場合は quiz を選びます。"),
      note("quiz", "左の出口に注目して、次に取り出す要素を予想してもらいます。"),
      note("pop", "A を取り出しても B と C の前後関係は変わりません。"),
      note("end", "First In, First Out を頭文字で FIFO と呼びます。"),
    ],
  });
}
if (process.argv[2]) {
  const { bundle } = await initialize(compileProject(build(process.argv.includes("--draft"))), 1);
  console.log(
    JSON.stringify({
      hash: bundle.project.hash,
      outputs: (await saveProject(bundle, process.argv[2])).outputs,
    }),
  );
}
