import { hash } from "@simpresentary/core";

const correctionUs = 1_000_000;

export function createPublisher(authority, peers, current, send) {
  let dirty = false,
    last = 0;
  function publish(snapshot, clockOnly = false) {
    dirty = false;
    last = authority.now();
    authority.advance(last);
    const seq = ++authority.seq;
    try {
      const roles = authority.projectRoles();
      roles.presenter.devices = [...peers]
        .filter((p) => current(p) && p.ready)
        .map((p) => ({ role: p.role, id: p.id.slice(0, 6) }));
      const digests = {};
      for (const p of peers) {
        if (!current(p) || !p.ready) continue;

        const full = roles[p.role];
        const note = full.note?.id;
        const reference = p.noteRefs && p !== snapshot && note && p.note === note;
        const state = reference ? { ...full, note } : full;
        const key = reference ? p.role + ".ref" : p.role;
        digests[key] ??= hash(state);
        const digest = digests[key];
        p.note = note;
        p.last = { seq, digest };
        if (p === snapshot) {
          p.confirmed = false;
          p.sync = p.last;
        }
        if (clockOnly && p.clock && p.confirmed)
          send(p, "clock", { seq, digest, anchor: state.anchor });
        else send(p, p === snapshot ? "snapshot" : "update", { seq, digest, state });
      }
    } catch {
      authority.stop("projection.failed");
      for (const p of peers) if (current(p)) send(p, "error", { code: "projection.failed" });
    }
  }

  return {
    publish,
    disconnected(p) {
      if (p.ready) dirty = true;
      p.ready = false;
    },
    tick(time) {
      if (dirty) publish();
      else if (authority.running && time - last >= correctionUs) publish(undefined, true);
    },
  };
}
