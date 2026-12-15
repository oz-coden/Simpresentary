import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileProject } from "@simpresentary/project";
import {
  animate,
  camera,
  change,
  initialize,
  japanese,
  key,
  node,
  note,
  play,
  project,
  rect,
  saveProject,
  screen,
  state,
  text,
  track,
  transition,
} from "@simpresentary/tools";

const ink = "#142d45",
  paper = "#faf8f2",
  teal = "#007d70",
  grey = "#b8c9cf",
  red = "#c9422d";
const positions = { A: [190, 370], B: [640, 240], C: [640, 500], D: [1090, 370] };
function link(id, via, color) {
  const points = ["A", via, "D"].map((k) => ({ x: positions[k][0], y: positions[k][1] }));
  return [
    node(id, "shape", { color, strokeWidth: 10 }, { paint: { points }, order: 2 }),
    node(
      id + "Dot",
      "shape",
      { x: -14, y: -14, width: 28, height: 28, visible: false, color: "#fa913a" },
      { paint: { shape: "ellipse" }, pathBinding: { pathId: id, rotate: false }, order: 3 },
    ),
  ];
}
const route = (id) =>
  animate(id + "Flow", id + "Dot", 2000000, [track("pathProgress", key(0, 0), key(2000000, 1))], {
    scope: "Session",
    count: null,
    historyTimePolicy: "continue",
  });
const caption = (title, body, num) => [
  change("title", "text", title),
  change("body", "text", body),
  change("progress", "width", num * 160),
];
const switchTo = (primary) => [
  change("primary", "color", primary ? teal : red),
  change("backup", "color", primary ? grey : teal),
  change("primaryDot", "visible", primary),
  change("backupDot", "visible", !primary),
];
const wide = [
  change("camera", "zoom", 1),
  change("camera", "centerX", 640),
  change("camera", "centerY", 360),
];
const next = (id) => transition("to" + id, id);
export function build() {
  const routers = Object.entries(positions).flatMap(([id, [x, y]]) => [
    node(
      "router" + id,
      "shape",
      { x: x - 49, y: y - 49, width: 98, height: 98, color: ink },
      { paint: { shape: "ellipse" }, order: 4 },
    ),
    {
      ...text("name" + id, id, x - 48, y - 30, 96, 42, paper),
      paint: { fontId: "jp", align: "center" },
    },
  ]);
  return project({
    schemaVersion: 1,
    projectId: "failover",
    logicalViewport: { width: 1280, height: 720 },
    entryStateId: "intro",
    assets: [japanese],
    objects: [
      camera(640, 360),
      rect("paper", -300, -300, 1900, 1300, paper, 0),
      ...link("primary", "B", teal),
      ...link("backup", "C", grey),
      ...routers,
      screen(rect("progress", 0, 0, 160, 9, teal)),
      screen(text("series", "NETWORKS     /     01", 66, 45, 600, 21, teal)),
      screen(text("title", "経路の変更", 64, 81, 1150, 52, ink)),
      screen(rect("line", 66, 591, 1148, 2, grey)),
      screen(text("body", "A から D へ。一つのルートが止まったら？", 66, 614, 1150, 34, ink)),
    ],
    animations: [route("primary"), route("backup")],
    events: ["detail", "again", "hint"].map((id) => ({ id, fields: {} })),
    states: [
      state("intro", [next("topology")], [], "intro"),
      state(
        "topology",
        [transition("toRouting", "routing", "next", [play("primaryFlow"), play("backupFlow")])],
        caption("二つのルート", "上は B を通る通常経路。下は C を通るバックアップ。", 2),
        "topology",
      ),
      {
        ...state(
          "routing",
          [next("failure")],
          [
            ...caption(
              "通常経路   A → B → D",
              "オレンジの点がパケット。ここでは B を経由して届く。",
              3,
            ),
            ...switchTo(true),
          ],
          "routing",
        ),
        on: [{ event: "hint", actions: [{ op: "notes", id: "hint" }] }],
      },
      state(
        "failure",
        [next("rerouting"), transition("inspect", "detail", "detail")],
        [
          ...caption("B から D へ進めない", "上の経路が停止。どこを通れば D に届く？", 4),
          change("primary", "color", red),
          change("primaryDot", "visible", false),
          change("camera", "centerX", 865),
          change("camera", "centerY", 368),
          change("camera", "zoom", 1.14),
        ],
        "failure",
      ),
      state("detail", [transition("merge", "rerouting")], [], "detail"),
      state(
        "rerouting",
        [next("recovery")],
        [
          ...wide,
          ...switchTo(false),
          ...caption("経路変更   A → C → D", "C を経由する経路に変更し、通信を再開する。", 5),
        ],
        "rerouting",
      ),
      state(
        "recovery",
        [next("conclusion")],
        [
          ...switchTo(true),
          ...caption("通常経路が復旧", "この例では、復旧を確認したら B 経由に戻す。", 6),
        ],
        "recovery",
      ),
      state(
        "conclusion",
        [transition("repeat", "routing", "again")],
        caption("経路を二つにする理由", "一つが止まっても、もう一つの経路で届けられる。", 8),
        "conclusion",
      ),
    ],
    notes: [
      note("intro", "まず図を見せる。"),
      note("topology", "二つの中継点に注目。"),
      note("routing", "通常経路を指す。"),
      note("hint", "下のの経路はまだ使わない。"),
      note("failure", "質問して待つ。"),
      note("detail", "障害検知にかかる時間も説明する。"),
      note("rerouting", "復旧前でも別の道が使える。"),
      note("recovery", "戻す方針は運用により異なる。"),
      note("conclusion", "経路の独立性に触れて締める。"),
    ],
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { bundle } = await initialize(compileProject(build()), 1);
  console.log(
    JSON.stringify({
      hash: bundle.project.hash,
      outputs: (await saveProject(bundle, process.argv[2])).outputs,
    }),
  );
}
