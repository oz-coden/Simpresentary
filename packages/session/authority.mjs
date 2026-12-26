import { hash, initial, move, sequence } from "@simpresentary/core";
import { validCursor } from "./display-validation.mjs";
import { bool, shape, uint } from "./fields.mjs";
import { publicScene } from "./projection.mjs";

export class Authority {
  #order;
  seq = 0;
  running = false;
  reason = "host.ready";
  state = { t: 0, c: 0, rootSeq: 0, epoch: 0, paused: false, held: false, view: initial() };
  constructor(project, now, { checkpoint } = {}) {
    this.project = project;
    this.#order = sequence(project.definition.scenes);
    this.scene = publicScene(project);
    this.now = now;
    this.anchor = now();
    if (checkpoint !== undefined) {
      const s = checkpoint?.state;
      if (
        !shape(checkpoint, {
          projectHash: (x) => x === project.hash,
          digest: (x) => x === hash(s),
          state: (x) =>
            shape(x, {
              t: uint,
              c: uint,
              rootSeq: uint,
              epoch: uint,
              paused: bool,
              held: bool,
              view: (p) => validCursor(p, project.definition),
            }),
        }) ||
        s.t < s.c ||
        s.epoch > s.rootSeq ||
        [s.t, s.rootSeq].some((n) => n > Number.MAX_SAFE_INTEGER / 2)
      )
        throw Error("checkpoint.invalid");
      this.state = structuredClone(s);
      this.reason = "host.restored";
    }
  }
  get visit() {
    return `v${this.state.epoch + 1}`;
  }
  checkpoint() {
    this.advance();
    const state = structuredClone(this.state);
    return { projectHash: this.project.hash, state, digest: hash(state) };
  }
  stop(reason) {
    this.running = false;
    this.reason = reason;
  }
  advance(now = this.now()) {
    if (!this.running) return;
    const delta = now - this.anchor;
    if (delta <= 0) return;
    const s = this.state;
    s.t += delta;
    if (!s.paused && !s.view.ended) {
      s.c += delta;
      s.view.elapsedUs += delta;
    }
    this.anchor = now;
  }
  command(m, role) {
    if (
      role !== "presenter" &&
      (role !== "remote" ||
        !["next", "back", "pause-content", "resume-content", "emergency-stop"].includes(m.op))
    )
      return { status: "denied" };
    this.advance();
    const s = this.state;
    if (m.epoch !== s.epoch || m.visit !== this.visit) return { status: "stale" };
    switch (m.op) {
      case "start":
      case "recover":
        if (this.running) return { status: "busy" };
        this.anchor = this.now();
        this.running = true;
        this.reason = null;
        return { status: "executed" };
      case "stop":
        this.stop("host.stop");
        return { status: "executed" };
      case "next":
      case "back": {
        if (m.op === "next" && (!this.running || s.held || s.view.ended)) return { status: "busy" };
        if (m.op === "back" && m.choice !== "Instant") return { status: "denied" };
        const dest = move(this.project.definition, s.view, m.op);
        if (dest === s.view) return { status: "unaccepted", code: "history.empty" };
        s.view = dest;
        s.epoch++;
        break;
      }
      case "emergency-stop":
        s.held = true;
        s.paused = true;
        this.stop("control.emergency-stop");
        break;
      case "release":
        s.held = false;
        s.paused = false;
        break;
      case "pause-content":
        s.paused = true;
        break;
      case "resume-content":
        if (s.held) return { status: "busy" };
        s.paused = false;
        break;
      default:
        return { status: "denied" };
    }
    s.rootSeq++;
    return {
      status: "executed",
      rootSeq: s.rootSeq,
      commitSeq: s.rootSeq + 1,
      display: "Instant",
      t: s.t,
      atCommitted: false,
    };
  }
  projectRoles() {
    const { t, c, epoch, rootSeq, paused, held, view } = this.state;
    const { scenes, projectId } = this.project.definition;
    const scene = scenes[view.scene];
    const next = this.#order.move(view, "next");
    const common = {
      t,
      c,
      epoch,
      visit: this.visit,
      running: this.running,
      paused,
      anchor: this.running ? this.anchor : this.now(),
    };
    const audience = { ...common, view: { ...view } };
    // Keep the v1 Remote envelope for already deployed Relay clients.
    const remote = {
      ...common,
      held,
      stateId: view.ended ? "End" : `Scene${view.scene + 1}_Step${view.step}`,
      rootSeq,
      commitSeq: rootSeq + 1,
      canBack: !!(view.scene || view.step),
      note: scene.notes
        ? { id: scene.id, script: scene.notes, supplement: "", instructions: "" }
        : null,
      branches: [],
      backlog: false,
      stopped: !this.running,
      reason: this.reason,
      fault: null,
    };
    const presenter = {
      ...remote,
      ...audience,
      projectId,
      candidate: next
        ? `${scenes[next.scene].id} / ${scenes[next.scene].steps[next.step - 1]?.name ?? `Step ${next.step}`}`
        : "終了",
    };
    return { audience, remote, presenter };
  }
}
