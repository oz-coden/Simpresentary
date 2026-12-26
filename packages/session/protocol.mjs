import { hash, parseJson } from "@simpresentary/core";
import { bool, positive, previewFrame, shape, str, uint } from "./fields.mjs";
import { advanceTime } from "./time.mjs";

export const version = 1;
export const maxExtrapolationUs = 2000000;
const num = (n) => Number.isSafeInteger(n) && n >= 0;
function fields(m, list) {
  const keys = list.split(" ");
  return keys.length === Object.keys(m).length && keys.every((k) => Object.hasOwn(m, k));
}
export function decode(raw) {
  const m = parseJson(raw, 65536, 64, 4);
  if (m?.v !== version) throw Error("version");
  if (m.type === "hello") {
    if (
      fields(m, "type v session role token") &&
      ["presenter", "remote", "audience"].includes(m.role) &&
      [m.session, m.token].every((s) => typeof s === "string" && /^[\w-]{16,64}$/.test(s))
    )
      return m;
  } else if (typeof m.connection === "string" && typeof m.session === "string") {
    const common = "type v session connection";
    const matches = (payload) =>
      shape(m, { type: str, v: uint, session: str, connection: str, ...payload });
    switch (m.type) {
      case "ready":
        if (
          fields(m, common) ||
          (m.clock === true &&
            (fields(m, common + " clock") ||
              (m.tools === true &&
                m.noteRefs === true &&
                fields(m, common + " tools noteRefs clock")))) ||
          (m.tools === true &&
            (fields(m, common + " tools") ||
              (fields(m, common + " tools noteRefs") && m.noteRefs === true)))
        )
          return m;
        break;
      case "preview-permission":
        if (matches({ enabled: bool })) return m;
        break;
      case "preview-request":
        if (matches({ id: positive, epoch: uint })) return m;
        break;
      case "preview-frame":
        if (matches(previewFrame)) return m;
        break;
      case "resync":
      case "invite":
      case "revoke":
      case "save":
      case "finish":
        if (fields(m, common)) return m;
        break;
      case "ping":
        if (fields(m, `${common} sent`) && num(m.sent)) return m;
        break;
      case "ack":
        if (
          fields(m, `${common} seq digest`) &&
          num(m.seq) &&
          typeof m.digest === "string" &&
          /^[a-f0-9]{64}$/.test(m.digest)
        )
          return m;
        break;
      case "command":
        if (
          fields(m, `${common} id epoch visit op choice`) &&
          num(m.id) &&
          m.id > 0 &&
          num(m.epoch) &&
          typeof m.visit === "string" &&
          /^v[1-9]\d{0,15}$/.test(m.visit) &&
          [
            "next",
            "back",
            "pause-content",
            "resume-content",
            "emergency-stop",
            "release",
            "start",
            "stop",
            "recover",
          ].includes(m.op) &&
          typeof m.choice === "string" &&
          m.choice.length <= 150 &&
          (m.op === "back" ? m.choice === "Instant" : m.choice === "")
        )
          return m;
    }
  }
  throw Error("format");
}

// One ordered stream per authenticated device, independent of socket replacement.
export class Ledger {
  last = 0;
  #recent = new Map();
  apply(m, execute) {
    const key = JSON.stringify([m.epoch, m.visit, m.op, m.choice]);
    const prior = this.#recent.get(m.id);
    if (prior) return prior.key === key ? prior.result : { status: "conflict" };
    if (m.id !== this.last + 1) return { status: m.id <= this.last ? "expired" : "gap" };
    this.last = m.id;
    const result = execute();
    this.#recent.set(m.id, { key, result });
    if (this.#recent.size > 128) this.#recent.delete(this.last - 128);
    return result;
  }
}

export class Replica {
  seq = -1;
  state = null;
  syncing = true;
  accept({ type, seq, digest, state, anchor }) {
    if (type === "clock") {
      if (seq <= this.seq) return "old";
      if (!this.state?.running || !this.state.view || !num(anchor) || anchor < this.state.anchor) {
        this.syncing = true;
        return "resync";
      }
      // Reconstruct the exact wire projection, including negotiated note references.
      state = { ...this.state, anchor, view: { ...this.state.view } };
      if (state.note) state.note = state.note.id;
      advanceTime(state, anchor - this.state.anchor);
      type = "update";
    }
    if (
      !num(seq) ||
      !state ||
      !num(state.epoch) ||
      typeof state.visit !== "string" ||
      !/^v[1-9]\d*$/.test(state.visit) ||
      !num(state.t) ||
      !num(state.c)
    )
      throw Error("shape");
    if (seq < this.seq || (seq === this.seq && !(this.syncing && type === "snapshot")))
      return "old";
    if ((type !== "snapshot" && (this.syncing || seq !== this.seq + 1)) || hash(state) !== digest) {
      this.syncing = true;
      return "resync";
    }
    if (
      this.state &&
      (state.epoch < this.state.epoch ||
        state.t < this.state.t ||
        (state.epoch === this.state.epoch &&
          Number(state.visit.slice(1)) < Number(this.state.visit.slice(1))))
    )
      return "old";
    // Validate the exact wire digest before resolving a reference. A reconnect
    // or a gap must get a full snapshot, never a note from another scene.
    if (typeof state.note === "string") {
      if (type !== "update" || this.state?.note?.id !== state.note) {
        this.syncing = true;
        return "resync";
      }
      this.state = { ...state, note: this.state.note };
    } else this.state = state;
    this.seq = seq;
    this.syncing = false;
    return "applied";
  }
}

export class Clock {
  samples = [];
  offset = null;
  #outstanding = [];
  #latest = -1;
  ping(sent) {
    if (!num(sent) || sent <= (this.#outstanding.at(-1) ?? this.#latest)) return false;
    this.#outstanding.push(sent);
    if (this.#outstanding.length > 8) this.#outstanding.shift();
    return true;
  }
  pong(sent, received, returned, now) {
    const index = this.#outstanding.indexOf(sent);
    if (index < 0 || sent <= this.#latest) return;
    this.#outstanding.splice(0, index + 1);
    this.#latest = sent;
    return this.sample(sent, received, returned, now);
  }
  sample(sent, received, returned, now) {
    if (![sent, received, returned, now].every(num) || now < sent) return;
    const rtt = now - sent - (returned - received);
    if (rtt < 0 || rtt > 2000000 || returned < received) return;
    const offset = (received - sent) / 2 + (returned - now) / 2;
    if (!Number.isFinite(offset)) return;
    if (this.offset !== null && Math.abs(offset - this.offset) > 100000 && rtt < 100000)
      this.samples = [];
    this.samples.push({ rtt, offset });
    this.samples = this.samples.slice(-8);
    const best = this.samples.reduce((a, b) => (a.rtt <= b.rtt ? a : b));
    this.offset = best.offset;
    return best;
  }
  delta(state, now, arrival) {
    if (!state.running || !num(now) || (this.offset === null ? !num(arrival) : !num(state.anchor)))
      return 0;
    const elapsed = this.offset === null ? now - arrival : now + this.offset - state.anchor;
    return Math.max(
      0,
      Math.min(
        maxExtrapolationUs,
        Number.MAX_SAFE_INTEGER - Math.max(state.t ?? 0, state.c ?? 0),
        Math.floor(elapsed),
      ),
    );
  }
}
