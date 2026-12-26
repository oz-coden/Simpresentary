// One delivery state per socket. A resumed lease retains its command
// ledger, but always confirms a new snapshot.
export function createDelivery(role) {
  let ready = false,
    confirmed = false,
    initialized = false;
  let snapshot, last, note;
  return {
    get ready() {
      return ready;
    },
    get confirmed() {
      return confirmed;
    },
    get initialized() {
      return initialized;
    },
    prepare() {
      if (ready) return false;
      ready = true;
      return true;
    },
    frame(full, seq, initial, clockOnly, digestFor) {
      if (!ready) throw Error("delivery.not-ready");
      const id = full.note?.id;
      const reference = !initial && id && note === id;
      const state = reference ? { ...full, note: id } : full;
      last = { seq, digest: digestFor(reference ? role + ".ref" : role, state) };
      note = id;
      if (initial) {
        snapshot = last;
        confirmed = false;
        return { type: "snapshot", payload: { ...last, state } };
      }
      if (clockOnly && role !== "remote" && confirmed)
        return { type: "clock", payload: { ...last, anchor: state.anchor } };
      return { type: "update", payload: { ...last, state } };
    },
    acknowledge({ seq, digest }) {
      if (!ready || !snapshot || seq > last.seq) return "invalid";
      // Commands may have been committed while the initial ACK was in flight.
      if (seq === snapshot.seq && digest === snapshot.digest) confirmed = true;
      else if (seq === last.seq) {
        if (digest !== last.digest) return "resync";
        confirmed = true;
      }
      if (confirmed && role !== "audience" && !initialized) {
        initialized = true;
        return "initialize";
      }
      return "accepted";
    },
    disconnect() {
      ready = false;
      confirmed = false;
      initialized = false;
      snapshot = last = note = undefined;
    },
  };
}
