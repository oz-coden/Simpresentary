import { CatchUpDriver, ViewController } from "@simpresentary/browser";
import { createRuntime, replayLogLines, restore } from "@simpresentary/core";
import { publicScene } from "./projection.mjs";

const rescue = new Set(["pause-content", "back", "emergency-stop"]);
const internal = new Set([
  "next",
  "back",
  "pause-content",
  "resume-content",
  "hold-progression",
  "emergency-stop",
  "animation.complete",
]);
export class Authority {
  seq = 0;
  constructor(project, now, { checkpoint, seed = 1 } = {}) {
    this.project = project;
    this.scene = publicScene(project);
    this.now = now;
    const runtime = checkpoint
      ? restore(project, checkpoint.snapshot)
      : createRuntime(project, { seed });
    if (checkpoint) {
      const replayed = replayLogLines(project, checkpoint.lines);
      if (replayed.stateHash() !== runtime.stateHash()) throw Error("checkpoint.mismatch");
      // commitSeq is outside the logical hash. A compressed advance may represent
      // many commits, so replay supplies a lower bound, never an equality check.
      const initial = JSON.parse(checkpoint.lines[0]).initial.state;
      if (
        initial.commitSeq <= initial.rootSeq ||
        runtime.sessionInfo().commitSeq < replayed.sessionInfo().commitSeq
      )
        throw Error("checkpoint.commitSeq");
    }
    this.controller = new ViewController(project, runtime);
    this.runtime = runtime;
    this.driver = new CatchUpDriver(this.controller);
    this.driver.stop(checkpoint ? "host.restored" : "host.ready");
  }
  checkpoint() {
    return { snapshot: this.runtime.snapshot(), lines: [...this.runtime.exportLogLines()] };
  }
  get running() {
    return !this.driver.stopped;
  }
  advance(now = this.now()) {
    if (!this.running) return false;
    const due = this.runtime.sessionInfo().nextDueUs;
    const target = now - this.origin;
    const before = this.driver.backlog;
    try {
      this.driver.advanceTo(target);
    } catch {
      return true;
    } // CatchUpDriver holds the failed prefix and stops; no automatic retry.
    return before || this.driver.backlog || (due !== null && due <= target);
  }
  resume(retain) {
    this.driver.resume(retain);
    this.origin = this.now() - this.driver.targetUs;
    this.advance();
  }
  branches() {
    const d = this.project.definition;
    const state = d.states.find((s) => s.id === this.runtime.status().stateId);
    return [...new Set(state.transitions.map((t) => t.event))].filter(
      (event) =>
        !internal.has(event) &&
        d.events.some((e) => e.id === event && !Object.keys(e.fields).length),
    );
  }
  candidate(branches) {
    const { runtime, driver } = this;
    if (driver.backlog || driver.failure || runtime.status().pendingAtCommitted) return "未確定";
    const { unknown, targets } = runtime.navigationCandidates(["next", ...branches]);
    if (unknown) return "未確定";
    if (!targets.length) return "なし";
    if (targets.length > 1)
      return "未確定 · " + targets.slice(0, 4).join(" / ") + (targets.length > 4 ? " …" : "");
    const d = this.project.definition;
    const state = d.states.find((x) => x.id === targets[0]);
    const note = d.notes.find((n) => n.id === state?.notesRef);
    const preview = note?.script
      .slice(0, 120)
      .replace(/[\uD800-\uDBFF]$/, "")
      .split("\n")[0];
    return targets[0] + (preview ? " · 既定原稿 " + preview : "");
  }
  command(m, role) {
    if (
      role !== "presenter" &&
      (role !== "remote" || ["start", "stop", "recover", "release"].includes(m.op))
    )
      return { status: "denied" };
    const { driver, controller, runtime } = this;
    const emergency = rescue.has(m.op);
    if (this.running && !driver.backlog) this.advance();
    const { epoch, held } = runtime.sessionInfo();
    const { visitUid, sessionUs, rootSeq, historyVisits } = runtime.status();
    if (m.epoch !== epoch || m.visit !== visitUid) return { status: "stale" };
    if (m.op === "stop") {
      driver.stop("host.stop");
      return { status: "executed" };
    }
    if (m.op === "recover" || m.op === "start") {
      if (this.running || (m.op === "start" && driver.failure)) return { status: "busy" };
      this.resume(m.op === "recover");
      return driver.failure
        ? { status: "failed", code: driver.failure.code }
        : { status: "executed" };
    }
    const atCommitted =
      emergency && (!this.running || driver.backlog || runtime.status().pendingAtCommitted);
    if (!atCommitted && (!this.running || driver.backlog)) return { status: "busy" };
    if (m.op === "branch" && !this.branches().includes(m.choice)) return { status: "denied" };
    if (m.op === "release" && !held) return { status: "busy" };
    if (m.op === "back" && !historyVisits.length)
      return { status: "unaccepted", code: "history.empty" };
    let visual = { mode: "Instant" };
    if (m.op === "back") {
      if (m.choice === "Reverse") visual = { mode: "Reverse" };
      else if (m.choice !== "Instant") {
        if (
          !m.choice.startsWith("custom:") ||
          !this.project.definition.visuals.some((v) => v.id === m.choice.slice(7))
        )
          return { status: "denied" };
        visual = { mode: "Custom", templateId: m.choice.slice(7) };
      }
    }
    const type = m.op === "branch" ? m.choice : m.op === "release" ? "hold-progression" : m.op;
    const event = {
      type,
      timeUs: sessionUs,
      expectedEpoch: epoch,
      expectedVisit: visitUid,
      rootSeq: rootSeq + 1,
      payload: m.op === "release" ? { held: false } : {},
    };
    const wasRunning = this.running;
    try {
      const result = atCommitted
        ? driver.dispatch(event, visual)
        : controller.dispatch(event, visual);
      // This receipt belongs to the root. Resume may immediately commit more boundaries.
      const commitSeq = runtime.sessionInfo().commitSeq;
      if (type === "emergency-stop") driver.stop("control.emergency-stop");
      else if (wasRunning && atCommitted) this.resume(false);
      const display = result.display.effectiveMode;
      return {
        status: "executed",
        rootSeq: event.rootSeq,
        display,
        commitSeq,
        t: sessionUs,
        atCommitted,
      };
    } catch (e) {
      if (e.code === "event.busy" || e.code === "event.stale") return { status: e.code.slice(6) };
      driver.stop(e.code ?? "host.fault", true);
      driver.failure = { code: e.code ?? "host.fault", message: "Operation failed" };
      return { status: "failed", code: driver.failure.code, t: sessionUs };
    }
  }
  // A single immutable sample per publication. Remote deliberately omits canvas data.
  projectRoles() {
    const { driver, controller, runtime, scene } = this;
    const { epoch, commitSeq, paused, held, noteId } = runtime.sessionInfo();
    const {
      sessionUs: t,
      contentUs: c,
      visitUid: visit,
      historyVisits,
      rootSeq,
      stateId,
    } = runtime.status();
    const running = this.running && !driver.backlog;
    const common = {
      t,
      c,
      epoch,
      visit,
      running,
      paused,
      anchor: running ? this.origin + t : this.now(),
    };
    const effect = controller.effectMetadata();
    if (effect && effect.sessionOffsetUs >= effect.durationUs)
      controller.complete(effect.viewEffectId);
    const view = scene.view(runtime.evaluate());
    const audience = {
      ...common,
      view,
      effect: scene.effect(controller.presentationEffect(), view),
    };
    const d = this.project.definition;
    const remote = {
      ...common,
      held,
      stateId,
      rootSeq,
      commitSeq,
      canBack: historyVisits.length > 0,
      note: d.notes.find((n) => n.id === noteId) ?? null,
      branches: this.branches(),
      ...{
        backlog: driver.backlog,
        stopped: driver.stopped,
        reason: driver.lastDiagnostic,
        fault: driver.failure?.code ?? null,
      },
    };
    const presenter = {
      ...remote,
      ...audience,
      candidate: this.candidate(remote.branches),
      projectId: d.projectId,
      target: driver.targetUs,
      pending: runtime.status().pendingAtCommitted,
      visuals: d.visuals.map((v) => v.id),
      visual: controller.effectMetadata(),
      fallback:
        controller.diagnostics.find((x) => x.code === "restore.visual-fallback")?.reason ?? null,
    };
    return { audience, presenter, remote };
  }
}
