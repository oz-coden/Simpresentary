// One delivery state per socket. A resumed lease retains its command
// ledger, but always negotiates capabilities and confirms a new snapshot.
export function createDelivery(role) {
  let ready = false,
    confirmed = false,
    initialized = false,
    tools = false,
    clock = false,
    noteRefs = false;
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
    get tools() {
      return tools;
    },
    prepare(features) {
      if (ready) return false;
      ready = true;
      tools = role === "presenter" || (role === "remote" && features.tools === true);
      noteRefs = tools && features.noteRefs === true;
      clock =
        features.clock === true && (role === "audience" || (role === "presenter" && noteRefs));
      return true;
    },
    frame(full, seq, initial, clockOnly, digestFor) {
      if (!ready) throw Error("delivery.not-ready");
      const id = full.note?.id;
      const reference = noteRefs && !initial && id && note === id;
      const state = reference ? { ...full, note: id } : full;
      last = { seq, digest: digestFor(reference ? role + ".ref" : role, state) };
      note = id;
      if (initial) {
        snapshot = last;
        confirmed = false;
        return { type: "snapshot", payload: { ...last, state } };
      }
      if (clockOnly && clock && confirmed)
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
      if (confirmed && tools && !initialized) {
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
