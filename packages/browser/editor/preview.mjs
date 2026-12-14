import { contributionsFor, resolveFrame } from "@simpresentary/core";
import { runRoute } from "../src/route.js";
import {
  $,
  button,
  choice,
  details,
  dialog,
  el,
  error,
  field,
  fresh,
  heading,
  hint,
  ids,
  json,
  op,
  read,
  row,
} from "./ui.mjs";

function routeDialog(ctx, go) {
  const src = ctx.route;
  const kind = choice("起点", src.kind, ["seed", "snapshot", "log"]),
    file = field("起点ファイル（作業フォルダー）", src.file ?? "");
  const seed = field("Seed", src.seed),
    time = field("Session T (ms)", src.timeUs / 1000),
    root = field("Log の throughRoot", String(src.throughRoot ?? ""));
  const ops = field("操作列 JSON", JSON.stringify(src.operations, null, 2), null, { lines: 8 });
  dialog("実行経路を指定", [row(kind, seed), file, row(time, root), ops], async () => {
    const next = {
      kind: read(kind),
      file: read(file),
      seed: read(seed),
      timeUs: Math.round(read(time) * 1000),
      throughRoot: read(root) === "" ? undefined : Number(read(root)),
      operations: json(read(ops)),
    };
    const data = await ctx.send("route", { route: next, projectHash: ctx.project.hash }, true);
    next.origin = data.origin;
    go(next);
  });
}
export const first = () => ({ kind: "seed", seed: 1, timeUs: 0, operations: [] });
function input(route) {
  return {
    seed: route.seed,
    ...route.origin,
    operations: route.operations,
    timeUs: route.timeUs,
    maxVisits: 256,
    logicalOnly: !!route.logicalOnly,
    throughRoot: route.throughRoot,
  };
}
export function preview(ctx) {
  const project = ctx.project;
  let controller,
    raf,
    limitUs,
    disposed = false,
    noteId;
  // Keep a known-good controller until the running position has been reconstructed.
  let checkpoint;
  function stop() {
    ctx.playing = false;
    cancelAnimationFrame(raf);
    if ($("#play")) $("#play").textContent = "▶";
  }
  function restore() {
    stop();
    if (checkpoint) {
      controller.dispose();
      controller = checkpoint.controller;
      ctx.route.timeUs = checkpoint.timeUs;
      checkpoint = undefined;
      ctx.render();
    }
  }
  function go(next) {
    if (disposed || project.hash !== ctx.project.hash) throw Error("版が変わりました");
    stop();
    try {
      if (next.operations.length > 256 || next.timeUs > 86400000000)
        throw Error("経路の上限は256操作・24時間です");
      const result = runRoute(project, input(next));
      checkpoint?.controller.dispose();
      checkpoint = undefined;
      controller?.dispose();
      ({ controller, limitUs } = result);
      ctx.route = next;
    } catch (e) {
      restore();
      if (ctx.preview && $("#strip input"))
        $("#strip input").value = String(ctx.route.timeUs / 1000);
      throw e;
    }
    if (ctx.preview) ctx.render();
  }
  go(ctx.route);
  function frame() {
    return ctx.route.logicalOnly
      ? resolveFrame(project, controller.runtime.evaluate())
      : controller.frame(ctx.route.timeUs);
  }
  function pause() {
    if (ctx.playing) go(ctx.route);
  }
  function play() {
    if (ctx.playing) return pause();
    const t = ctx.route.timeUs;
    const end = Math.min(86400000000, t + 60000000, limitUs ?? Infinity);
    if (t >= end) {
      $("#effect").textContent = "再生範囲の末尾";
      return;
    }
    const running = runRoute(project, input(ctx.route));
    checkpoint = { controller, timeUs: t };
    controller = running.controller;
    const start = performance.now();
    ctx.playing = true;
    $("#play").textContent = "Ⅱ";
    function tick() {
      if (!ctx.playing || disposed) return;
      const timeUs = Math.min(end, t + Math.round((performance.now() - start) * 1000));
      try {
        const visit = controller.runtime.status().visitUid;
        controller.advanceTo(timeUs);
        if (visit !== controller.runtime.status().visitUid) running.checkVisits();
        ctx.route.timeUs = timeUs;
        if (timeUs === end) return pause();
        ctx.stage.draw();
        stamp();
        raf = requestAnimationFrame(tick);
      } catch (e) {
        restore();
        error(e);
      }
    }
    tick();
  }
  function stamp() {
    const s = controller.runtime.status();
    const current = controller.runtime.evaluate().noteId;
    if (current !== noteId) {
      noteId = current;
      $("#sequence p").textContent =
        project.definition.notes.find((n) => n.id === current)?.script ?? "";
    }
    const seek = $("#strip input");
    if (document.activeElement !== seek) seek.value = String(s.sessionUs / 1000);
    $("#clock").textContent =
      s.stateId +
      "  /  " +
      s.visitUid +
      "  ·  epoch " +
      controller.runtime.sessionInfo().epoch +
      "  ·  root " +
      s.rootSeq +
      "  ·  T " +
      (s.sessionUs / 1000000).toFixed(3) +
      " s  /  C " +
      (s.contentUs / 1000000).toFixed(3) +
      " s";
    $("#effect").textContent = ctx.route.logicalOnly
      ? "論理画面"
      : (controller.effectMetadata()?.mode ?? "表示演出なし");
  }
  function event(type, payload = {}) {
    const visual =
      type === "back"
        ? { mode: ctx.mode, ...(ctx.mode === "Custom" ? { templateId: ctx.template } : {}) }
        : undefined;
    go({
      ...ctx.route,
      operations: [
        ...ctx.route.operations,
        {
          event: {
            type,
            payload,
            rootSeq: controller.runtime.status().rootSeq + 1,
            timeUs: ctx.route.timeUs,
          },
          visual,
        },
      ],
    });
  }
  function render() {
    const d = ctx.def,
      s = controller.runtime.evaluate(),
      r = ctx.route;
    noteId = s.noteId;
    const left = $("#outline"),
      panel = $("#panel");
    $("#sequence").replaceChildren(
      heading("発表者原稿"),
      el("p", "", d.notes.find((n) => n.id === s.noteId)?.script ?? ""),
    );
    left.replaceChildren(
      heading("実行経路"),
      button(
        "起点と経路を編集",
        () => {
          pause();
          routeDialog(ctx, go);
        },
        "outline",
      ),
      hint(r.kind + " · " + (r.origin?.originHash ?? r.seed)),
      hint("選択経路のみ。未探索の分岐や反復は含みません。"),
    );
    for (const [i, o] of r.operations.entries())
      left.append(
        button(
          i +
            1 +
            "  " +
            (o.event?.type ?? "advance") +
            " · " +
            (o.event?.timeUs ?? o.advanceUs) / 1000 +
            " ms",
          () =>
            go({
              ...r,
              operations: r.operations.slice(0, i + 1),
              timeUs: o.event?.timeUs ?? o.advanceUs,
            }),
          "item",
        ),
      );
    $("#tools").replaceChildren(
      button("↺ 初期化", () => go(first())),
      button("Back", () => event("back")),
      button("Next →", () => event("next"), "primary"),
      button("イベント", () => {
        pause();
        const type = choice("名前", "next", ids(d.events)),
          payload = field("payload", "{}", null, { lines: 4 });
        dialog("イベント送信", [type, payload], () => event(read(type), json(read(payload))));
      }),
      button("Capture", () => {
        pause();
        const name = field("ファイル名", "capture.png"),
          width = field("幅", d.logicalViewport.width),
          height = field("高さ", d.logicalViewport.height),
          dpr = field("DPR", 1);
        dialog(
          "画面を保存",
          [name, row(width, height, dpr), hint("PNG と経路情報は発表者専用です。")],
          async () => {
            const data = await ctx.send(
              "capture",
              {
                projectHash: project.hash,
                name: read(name),
                route: { ...r, origin: { originHash: r.origin?.originHash } },
                options: { width: read(width), height: read(height), dpr: read(dpr) },
              },
              true,
            );
            if (disposed || data.metadata.projectHash !== project.hash)
              throw Error("Capture の版が一致しません");
            $("#status").textContent =
              "保存済み " + read(name) + " · " + data.metadata.logicalHash.slice(0, 14);
          },
        );
      }),
    );
    const clock = el("code", "");
    clock.id = "clock";
    const effect = el("small", "");
    effect.id = "effect";
    const start = button(ctx.playing ? "Ⅱ" : "▶", play, "outline");
    start.id = "play";
    const seek = field("Session T (ms)", r.timeUs / 1000, (v) =>
      go({ ...r, timeUs: Math.round(v * 1000) }),
    );
    $("#strip").replaceChildren(start, seek.lastElementChild, clock);
    $("#lower").replaceChildren(
      row(
        effect,
        button("＋ 100 ms", () => go({ ...r, timeUs: r.timeUs + 100000 })),
        button("＋ 1 s", () => go({ ...r, timeUs: r.timeUs + 1000000 })),
      ),
      hint("Session T は経過時間、Content C はコンテンツ時計。Back は論理履歴を復元します。"),
    );
    stamp();
    $("#tabs").replaceChildren(heading("実行プレビュー"));
    ctx.template ??= d.visuals[0]?.id;
    panel.replaceChildren(
      heading("表示演出"),
      field("論理画面のみ", !!r.logicalOnly, (v) => go({ ...r, logicalOnly: v })),
      choice("次の Back", ctx.mode, ["Instant", "Reverse", "Custom"], (v) => {
        ctx.mode = v;
        ctx.render();
      }),
    );
    if (ctx.mode === "Custom")
      panel.append(
        choice("テンプレート", ctx.template, ids(d.visuals), (v) => {
          ctx.template = v;
        }),
      );
    panel.append(
      heading("実行インスタンス"),
      hint("停止時の値。定義の base と合成寄与を区別します。"),
    );
    for (const a of Object.values(s.animations)) {
      const target = s.objects[a.targetId];
      panel.append(
        el(
          "div",
          "card",
          heading(a.definitionId + " · " + a.uid),
          hint(a.targetId),
          ...a.tracks.map((t) =>
            details(
              t.property + " · base " + (target?.base[t.property] ?? "既定"),
              el(
                "pre",
                "",
                JSON.stringify(contributionsFor(d, s.animations, a.targetId, t.property), null, 2),
              ),
            ),
          ),
        ),
      );
    }
  }
  return {
    frame,
    render,
    diagnostics: () => controller.diagnostics,
    dispose() {
      disposed = true;
      stop();
      checkpoint?.controller.dispose();
      controller.dispose();
    },
  };
}
export function visuals(ctx, box) {
  box.append(heading("Back 表示テンプレート"));
  const edit = (v) => {
    const id = field("テンプレート ID", v?.id ?? fresh(ctx.def.visuals, "back")),
      duration = field("長さ ms", (v?.durationUs ?? 300000) / 1000),
      targets = field("対象 ID（カンマ区切り）", (v?.targets ?? ctx.sel).join(","));
    dialog("Custom 演出", [id, duration, targets], () =>
      ctx.patch([
        op(
          "visuals",
          {
            ...v,
            id: read(id),
            durationUs: Math.round(read(duration) * 1000),
            targets: read(targets)
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          },
          v ? "set" : "add",
        ),
      ]),
    );
  };
  box.append(
    row(button("＋ Custom", () => edit())),
    ...ctx.def.visuals.map((v) => button(v.id, () => edit(v), "item")),
  );
}
