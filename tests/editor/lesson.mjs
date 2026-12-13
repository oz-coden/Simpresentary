import {
  change,
  note,
  play,
  rect,
  reveal,
  screen,
  state,
  text,
  transition,
} from "@simpresentary/tools";

// The same ID patch can be submitted by either authoring client.
export function lesson(baseHash) {
  const ink = "#172846",
    blue = "#4357e7",
    white = "#ffffff",
    mint = "#6be8c2";
  const box = (id, x, y, w, h, c, r = 18) => ({
    ...rect(id, x, y, w, h, c),
    base: { x, y, width: w, height: h, color: c, radius: r },
  });
  const label = (id, s, x, y, w, size, c = ink) => text(id, s, x, y, w, size, c);
  const objects = [
    box("board", 658, 52, 556, 616, ink, 34),
    box("rule", 72, 112, 58, 6, blue, 3),
    label("kicker", "DATA STRUCTURES     /     02", 72, 64, 560, 23, blue),
    label("abbr", "LIFO", 70, 254, 550, 112, blue),
    label("description", "後入れ先出し", 76, 419, 536, 44),
    label("question", "最後に入れたものから取り出す。", 76, 497, 560, 29),
    label("foot", "01   /   03      STACK", 76, 617, 540, 21, "#56688c"),
    label("top", "TOP", 711, 114, 150, 23, mint),
    label("size", "SIZE    3", 1032, 114, 144, 23, white),
    ...["A", "B", "C"].flatMap((name, i) => [
      box("cell-" + name, 712, 478 - i * 139, 448, 118, [blue, "#8196ff", mint][i]),
      label("value-" + name, name, 749, 495 - i * 139, 180, 58, i === 2 ? ink : white),
      label("index-" + name, "0" + (i + 1), 1060, 516 - i * 139, 80, 27, i === 2 ? ink : white),
    ]),
  ].map(screen);
  const set = (id, value) => change(id, "text", value);
  const pop = [
    set("abbr", "POP"),
    set("description", "C を取り出す"),
    set("question", "次に取り出すのは A と B のどちら？"),
    set("foot", "02   /   03      STACK"),
    set("size", "SIZE    2"),
    change("cell-C", "visible", false),
    change("value-C", "visible", false),
    change("index-C", "visible", false),
  ];
  const answer = [
    set("abbr", "B"),
    set("description", "上から順に取り出す"),
    set("question", "取り出す順は C → B → A。"),
    set("foot", "03   /   03      STACK"),
    play("answer-in"),
  ];
  const add = (collection, value, op = "add") => ({ op, collection, id: value.id, value });
  return {
    baseHash,
    operations: [
      add("objects", screen(label("intro-title", "スタック", 72, 151, 560, 62)), "set"),
      ...objects.map((o) => add("objects", o)),
      add("animations", reveal("answer-in", "abbr", 500000)),
      add(
        "states",
        state(
          "start",
          [transition("show", "pop"), transition("skip", "answer", "answer", pop)],
          [],
          "intro",
        ),
        "set",
      ),
      add("states", state("pop", [transition("solve", "answer")], pop, "quiz")),
      add("states", state("answer", [], answer, "key")),
      add("events", { id: "answer", fields: {} }),
      add(
        "notes",
        note("quiz", "C を取り出したあと、次は何が出てくるでしょうか。", "挙手を待ってから Next。"),
      ),
      add(
        "notes",
        note("key", "最後に積んだものを先に取り出します。編集の Undo も、直近の操作から戻します。"),
      ),
    ],
  };
}
