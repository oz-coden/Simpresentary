// A pull is tied to one authenticated socket and one position. No image cache,
// no subscription on the PC and no dependency on the command/ACK ledger.
export function previewBroker(peers, current, send) {
  let source;
  let serial = 0;
  // Permission changes must reach an initialized phone even during resync.
  const viewer = (p) => p.role === "remote" && p.delivery.initialized && current(p);
  function permit(p, enabled) {
    source = enabled ? p : undefined;
    for (const peer of peers) {
      peer.preview = null;
      if (viewer(peer)) send(peer, "preview-permission", { enabled });
    }
  }
  return {
    connected(p) {
      if (source && current(source) && viewer(p)) send(p, "preview-permission", { enabled: true });
    },
    disconnected(p) {
      if (p === source) permit(p, false);
      p.preview = null;
    },
    permit,
    request(p, m, now) {
      if (!viewer(p) || !source?.delivery.confirmed || !current(source)) return;
      if (p.lastPreview !== undefined && now - p.lastPreview < 250000) return;
      p.lastPreview = now;
      p.preview = { serial: ++serial, id: m.id, epoch: m.epoch };
      send(source, "preview-request", { id: serial, epoch: m.epoch });
    },
    frame(p, m) {
      if (p !== source) return;
      for (const peer of peers) {
        const request = peer.preview;
        if (request?.serial !== m.id || request.epoch !== m.epoch) continue;
        peer.preview = null;
        if (viewer(peer) && peer.delivery.confirmed && peer.ws.bufferedAmount === 0)
          send(peer, "preview-frame", {
            id: request.id,
            epoch: m.epoch,
            jpeg: m.jpeg,
            moving: m.moving,
          });
        return;
      }
    },
  };
}
