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
        .filter((p) => current(p) && p.delivery.ready)
        .map((p) => ({ role: p.role, id: p.id.slice(0, 6) }));
      const digests = {};
      const digestFor = (key, state) => (digests[key] ??= hash(state));
      for (const p of peers) {
        if (!current(p) || !p.delivery.ready) continue;

        const { type, payload } = p.delivery.frame(
          roles[p.role],
          seq,
          p === snapshot,
          clockOnly,
          digestFor,
        );
        send(p, type, payload);
      }
    } catch {
      authority.stop("projection.failed");
      for (const p of peers) if (current(p)) send(p, "error", { code: "projection.failed" });
    }
  }

  return {
    publish,
    disconnected(p) {
      if (p.delivery.ready) dirty = true;
      p.delivery.disconnect();
    },
    tick(time) {
      if (dirty) publish();
      else if (authority.running && time - last >= correctionUs) publish(undefined, true);
    },
  };
}
