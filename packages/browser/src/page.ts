import {
  type CompiledProject,
  type Log,
  type RootEvent,
  resolveFrame,
  resolveProperties,
  type SegmentedLog,
  type Snapshot,
  type VisualSpec,
} from "@simpresentary/core";
import { type DrawOptions, drawFrame, releaseDrawingCache } from "./canvas.js";
import { CatchUpDriver, ViewController } from "./controller.js";
import { type AssetPacket, type PreparedResources, prepareResources } from "./resources.js";
import { runRoute } from "./route.js";
import { layoutText } from "./text.js";
export interface CaptureInput {
  timeUs: number;
  seed: number;
  operations?: ({ event: RootEvent; visual?: VisualSpec } | { advanceUs: number })[];
  expect?: Record<string, string | number>;
  throughRoot?: number;
  review?: boolean;
  originHash?: string;
  logicalOnly?: boolean;
  snapshot?: Snapshot;
  log?: Log | SegmentedLog;
  logLines?: string[];
  options: DrawOptions;
}
const canvas = document.querySelector<HTMLCanvasElement>("#frame");
if (!canvas) throw Error("canvas.missing");
const target = canvas;
let resources: PreparedResources | undefined,
  project: CompiledProject,
  controller: ViewController,
  driver: CatchUpDriver,
  options: DrawOptions = { width: 960, height: 540, dpr: 1 };
let playing = false,
  raf = 0,
  baseT = 0,
  baseClock = 0,
  playToken = 0;
let lastDiagnostics: unknown[] = [];
function draw(t = controller.runtime.evaluate().sessionUs, review = false, logicalOnly = false) {
  const frame = logicalOnly
    ? resolveFrame(project, controller.runtime.evaluate())
    : controller.frame(t);
  lastDiagnostics = [
    ...drawFrame(target, frame, resources as PreparedResources, options, review),
    ...controller.diagnostics,
  ];
  const status = document.querySelector("#status");
  if (status)
    status.textContent = JSON.stringify(
      {
        state: controller.runtime.status().stateId,
        visit: controller.runtime.status().visitUid,
        sessionUs: controller.runtime.status().sessionUs,
        contentUs: controller.runtime.status().contentUs,
        host: driver.status(),
        visual: controller.effectMetadata(),
        diagnostics: lastDiagnostics,
      },
      null,
      2,
    );
  return frame;
}
function stop() {
  playing = false;
  playToken++;
  cancelAnimationFrame(raf);
  driver?.stop();
}
const api = {
  async prepare(p: CompiledProject, packets: AssetPacket[]) {
    stop();
    controller?.dispose();
    resources?.dispose();
    releaseDrawingCache();
    project = p;
    resources = await prepareResources(p, packets);
    controller = new ViewController(project);
    driver = new CatchUpDriver(controller);
    return { ready: true, fonts: resources.fonts.size, images: resources.images.size };
  },
  capture(input: CaptureInput) {
    stop();
    options = input.options;
    if (!resources?.ready) throw Error("asset.not-ready");
    if ([input.snapshot, input.log, input.logLines].filter(Boolean).length > 1)
      throw Error("capture.ambiguous");
    controller.dispose();
    const route = runRoute(project, input);
    controller = route.controller;
    driver = new CatchUpDriver(controller);
    const frame = draw(input.timeUs, input.review, input.logicalOnly);
    if (
      lastDiagnostics.some(
        (x) => x && typeof x === "object" && "severity" in x && x.severity === "error",
      )
    )
      throw Object.assign(new Error("Capture has rendering errors"), {
        code: "capture.failed",
        diagnostics: lastDiagnostics,
      });
    const s = controller.runtime.status();
    return {
      png: target.toDataURL("image/png").split(",")[1] as string,
      metadata: {
        captureVersion: 1,
        access: "private",
        projectId: project.definition.projectId,
        originHash: input.originHash ?? null,
        throughRoot: input.throughRoot ?? null,
        epoch: route.epoch,
        rootSeq: route.rootSeq,
        observations: route.observations,
        camera: frame.camera,
        logicalOnly: input.logicalOnly ?? false,
        projectHash: project.hash,
        logicalHash: controller.runtime.stateHash(),
        seed: s.seed,
        stateId: s.stateId,
        visitUid: s.visitUid,
        sessionUs: s.sessionUs,
        contentUs: s.contentUs,
        viewport: { width: options.width, height: options.height },
        dpr: options.dpr,
        fit: options.fit ?? "fit",
        background: options.background ?? "#f4f3ef",
        logicalViewport: { width: frame.width, height: frame.height },
        rendererVersion: "simpresentary-canvas-2",
        readiness: true,
        assets: project.definition.assets.map((a) => ({
          id: a.id,
          sha256: a.sha256,
          mime: a.mime,
          bytes: a.bytes,
        })),
        diagnostics: lastDiagnostics,
        viewEffect: input.logicalOnly ? null : controller.effectMetadata(input.timeUs),
        path: input.operations ?? [],
        initial: input.log
          ? { kind: "log", end: input.log.end }
          : input.logLines
            ? { kind: "log-jsonl", end: JSON.parse(input.logLines.at(-1) as string) }
            : input.snapshot
              ? { kind: "snapshot", hash: input.snapshot.stateHash }
              : { kind: "initial", seed: input.seed },
        uninspected: [
          "other paths and times",
          "unobserved automatic visits",
          "pixel alpha and exact curves",
          "content meaning",
          "text overlap beyond first 256 peers",
          "other branches and loop phases",
          "infinite loop coverage",
          "other browsers and physical devices",
        ],
      },
    };
  },
  command(type: string, visual?: VisualSpec) {
    if (["back", "pause-content", "emergency-stop"].includes(type)) stop();
    const r = controller.runtime,
      s = r.status();
    driver.dispatch({ type, payload: {}, timeUs: s.sessionUs, rootSeq: s.rootSeq + 1 }, visual);
    draw();
  },
  advanceTo(t: number) {
    const state = driver.advanceTo(t);
    draw();
    return state;
  },
  pause(paused: boolean) {
    if (paused) stop();
    const r = controller.runtime,
      s = r.status();
    driver.dispatch({
      type: paused ? "pause-content" : "resume-content",
      payload: {},
      timeUs: s.sessionUs,
      rootSeq: s.rootSeq + 1,
    });
    draw();
  },
  resize(next: DrawOptions) {
    options = next;
    return draw();
  },
  resumeClock() {
    return driver.resume();
  },
  play() {
    if (playing) return;
    driver.resume();
    playing = true;
    const token = ++playToken;
    baseT = controller.runtime.evaluate().sessionUs;
    baseClock = performance.now();
    const tick = () => {
      if (!playing || token !== playToken) return;
      try {
        driver.advanceTo(baseT + Math.floor((performance.now() - baseClock) * 1000));
        draw();
      } catch (e) {
        playing = false;
        playToken++;
        cancelAnimationFrame(raf);
        draw();
        const status = document.querySelector("#status");
        if (status) status.textContent = String(e);
      }
      if (playing && token === playToken) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  },
  stop() {
    stop();
    draw();
    return driver.status();
  },
  inspect() {
    return {
      host: driver.status(),
      frame: controller.frame(),
      snapshot: controller.runtime.snapshot(),
      hash: controller.runtime.stateHash(),
      diagnostics: lastDiagnostics,
      resources: {
        ...controller.resourceCounts(),
        images: resources?.images.size,
        fonts: resources?.fonts.size,
      },
    };
  },
  profileFrame(iterations = 60) {
    if (!Number.isInteger(iterations) || iterations < 1 || iterations > 1000)
      throw Error("profile.iterations");
    const ctx = target.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D,
      rows: {
        numericMs: number;
        graphInclusiveMs: number;
        textMs: number;
        canvasInclusiveMs: number;
        pngMs: number;
      }[] = [];
    for (let i = 0; i < iterations; i++) {
      const view = controller.runtime.evaluate();
      let t = performance.now();
      resolveProperties(project.definition, view.objects, view.animations);
      const numericMs = performance.now() - t;
      t = performance.now();
      const frame = resolveFrame(project, view);
      const graphInclusiveMs = performance.now() - t;
      t = performance.now();
      for (const n of frame.nodes)
        if (n.kind === "text") layoutText(ctx, n, resources as PreparedResources);
      const textMs = performance.now() - t;
      t = performance.now();
      drawFrame(target, frame, resources as PreparedResources, options);
      const canvasInclusiveMs = performance.now() - t;
      t = performance.now();
      target.toDataURL("image/png");
      rows.push({
        numericMs,
        graphInclusiveMs,
        textMs,
        canvasInclusiveMs,
        pngMs: performance.now() - t,
      });
    }
    return rows;
  },
  png() {
    return target.toDataURL("image/png").split(",")[1] as string;
  },
  dispose() {
    stop();
    controller?.dispose();
    resources?.dispose();
    releaseDrawingCache();
  },
};
declare global {
  interface Window {
    simpresentary: typeof api;
  }
}
window.simpresentary = api;
for (const element of document.querySelectorAll<HTMLButtonElement>("button[data-command]"))
  element.addEventListener("click", () => {
    try {
      const type = element.dataset.command;
      if (type === "play") api.play();
      else if (type === "stop") api.stop();
      else if (type === "pause") api.pause(true);
      else if (type === "resume") api.pause(false);
      else if (type)
        api.command(type, {
          mode: (document.querySelector<HTMLSelectElement>("#mode")?.value ??
            "Instant") as VisualSpec["mode"],
          templateId: "return",
        });
    } catch (error) {
      const status = document.querySelector("#status");
      if (status) status.textContent = String(error);
    }
  });
async function boot() {
  if (new URL(location.href).searchParams.has("capture")) return;
  const response = await fetch("/project");
  if (!response.ok) throw Error("project.load");
  const bundle = (await response.json()) as { project: CompiledProject; packets: AssetPacket[] };
  await api.prepare(bundle.project, bundle.packets);
  api.capture({ timeUs: 0, seed: 1, options });
}
void boot().catch((error) => {
  const status = document.querySelector("#status");
  if (status) status.textContent = String(error);
});

for (const id of ["viewport-width", "viewport-height", "viewport-dpr", "viewport-fit"])
  document.getElementById(id)?.addEventListener("change", () => {
    try {
      api.resize({
        width: Number((document.getElementById("viewport-width") as HTMLInputElement).value),
        height: Number((document.getElementById("viewport-height") as HTMLInputElement).value),
        dpr: Number((document.getElementById("viewport-dpr") as HTMLInputElement).value),
        fit: (document.getElementById("viewport-fit") as HTMLSelectElement).value as "fit" | "fill",
      });
    } catch (e) {
      const s = document.querySelector("#status");
      if (s) s.textContent = String(e);
    }
  });
