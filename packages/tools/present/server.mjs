import { Authority } from "../../session/authority.mjs";
import { createAccess, inviteMs, token } from "./access.mjs";
import { localDisplays } from "./http.mjs";
import { previewBroker } from "./preview.mjs";
import { createPublisher } from "./publication.mjs";
import { connectRelay } from "./relay.mjs";
import { createSockets, maxWire } from "./sockets.mjs";

const monotonic = () => Number(process.hrtime.bigint() / 1000n);
const second = 1000000;
export async function serve(
  bundle,
  { relay, checkpoint, now = monotonic, save, onClose, signal, ...unknown } = {},
) {
  signal?.throwIfAborted();
  if (Object.keys(unknown).length) throw Error("present.options");
  let bridge;
  const session = token(),
    authority = new Authority(bundle.project, now, { checkpoint });
  const access = createAccess(now),
    origins = {};
  const sockets = createSockets({
    session,
    now,
    lookup: access.lookup,
    message,
    disconnected(p) {
      previews.disconnected(p);
      publisher.disconnected(p);
      access.detach(p);
    },
  });
  const { peers, send, drop } = sockets;
  const displays = await localDisplays({
    session,
    now,
    signal,
    assets: authority.scene.definition.assets,
    packets: bundle.packets,
    upgrade: sockets.upgrade,
    allowMedia(role, authorization) {
      for (const p of peers)
        if (p.role === role && current(p) && access.consumeMedia(p, authorization)) return true;
      return false;
    },
  });
  let ended = false,
    clock;
  const counts = () => ({
    sockets: peers.size,
    ...access.counts(),
    servers: displays.count,
  });
  function issue(role) {
    const k = access.issue(role);
    return `${origins[role]}/${role}/${session}#${k}`;
  }
  function current(p) {
    return !ended && access.active(p) && p.ws.readyState === 1;
  }
  const previews = previewBroker(peers, current, send);
  const publisher = createPublisher(authority, peers, current, send);
  const { publish } = publisher;
  // Tickets and relay availability have their own lifecycle, even while stopped.
  function maintainLinks(time) {
    if (access.renewAudience(time))
      for (const p of peers)
        if (current(p) && p.role === "presenter") send(p, "audience", { url: issue("audience") });
    if (bridge)
      for (const p of peers) {
        if (
          p.delivery.ready &&
          p.role === "presenter" &&
          current(p) &&
          p.online !== bridge.online
        ) {
          p.online = bridge.online;
          send(p, "relay", { online: p.online });
        }
      }
  }
  function login(p, m) {
    if (m.session !== session || p.role !== m.role || m.type !== "hello") return drop(p);
    const claim = access.claim(p, m.token);
    if (claim.error) return drop(p, claim.error);
    if (claim.replaced) drop(claim.replaced, 4001);
    if (p.role === "audience") {
      for (const presenter of peers)
        if (current(presenter) && presenter.role === "presenter")
          send(presenter, "audience", { url: issue("audience") });
    }
    if (claim.pairing) {
      for (const presenter of peers)
        if (current(presenter) && presenter.role === "presenter") send(presenter, "paired");
    }
    send(p, "welcome", {
      role: p.role,
      token: claim.token,
      client: claim.id,
      last: claim.last,
      identity: authority.scene.identity,
      ...(p.role === "presenter"
        ? { audience: issue("audience"), relay: origins.remote ?? null }
        : {}),
      ...(p.role === "remote" ? {} : { scene: authority.scene.definition, media: claim.media }),
    });
  }
  function message(p, m, received) {
    if (!access.has(p)) return login(p, m);
    if (!current(p) || m.connection !== p.id || m.session !== session) return drop(p);
    if (m.type === "ping") return send(p, "pong", { sent: m.sent, received, returned: now() });
    if (m.type === "ready" && p.delivery.prepare(m)) {
      publish(p);
      return;
    }
    if (!p.delivery.ready) return drop(p);
    if (m.type === "resync") {
      if (++p.controls > 20) return drop(p, 4008);
      publish(p);
      return;
    }
    if (m.type === "ack") {
      const result = p.delivery.acknowledge(m);
      if (result === "invalid") return drop(p);
      if (result === "resync") return publish(p);
      if (result === "initialize") {
        const text = bundle.project.definition.commonNotes;
        if (text) send(p, "common-notes", { text });
        previews.connected(p);
      }
      return;
    }
    if (p.role === "audience" || !p.delivery.confirmed) return drop(p);
    if (m.type === "preview-request" && p.role === "remote" && p.delivery.tools) {
      if (m.epoch === authority.state.epoch) previews.request(p, m, received);
      return;
    }
    if (m.type === "command") {
      if (++p.controls > 20) return drop(p, 4008);
      const result = access.execute(p, m, () => {
        const receipt = authority.command(m, p.role);
        publish();
        return { ...receipt, seq: authority.seq };
      });
      send(p, "result", { id: m.id, ...result });
      return;
    }
    if (p.role !== "presenter") return drop(p);
    if (m.type === "preview-frame" && bridge) {
      if (m.epoch === authority.state.epoch) previews.frame(p, m);
      return;
    }
    if (++p.controls > 20) return drop(p, 4008);
    if (m.type === "preview-permission" && bridge) return previews.permit(p, m.enabled);
    if (m.type === "invite" && bridge)
      return send(p, "invite", { expiresAt: Date.now() + inviteMs, url: issue("remote") });
    if (m.type === "revoke") {
      for (const peer of access.revoke()) drop(peer);
      publish();
      return send(p, "notice", { code: "revoked" });
    }
    if (m.type === "save" && save) {
      if (p.lastSave !== undefined && received - p.lastSave < second)
        return send(p, "error", { code: "save.failed" });
      p.lastSave = received;
      try {
        save(authority.checkpoint());
        send(p, "notice", { code: "saved" });
      } catch (error) {
        console.error("checkpoint.failed", error.code ?? "", error.message);
        send(p, "error", { code: "save.failed" });
      }
      return;
    }
    if (m.type === "finish") {
      void close();
      return;
    }
    drop(p);
  }
  let closing;
  function close() {
    closing ??= shutdown();
    return closing;
  }
  async function shutdown() {
    ended = true;
    clearInterval(clock);
    authority.stop("session.ended");
    sockets.close();
    bridge?.close();
    access.clear();
    await displays.close();
    onClose?.();
  }
  try {
    if (Buffer.byteLength(JSON.stringify(authority.scene.definition)) > maxWire - 4096)
      throw Error("scene.budget");
    for (const state of Object.values(authority.projectRoles()))
      if (Buffer.byteLength(JSON.stringify(state)) > maxWire - 4096)
        throw Error("projection.budget");
    origins.presenter = await displays.listen("presenter");
    origins.audience = await displays.listen("audience");
    if (relay) {
      origins.remote = relay.origin;
      bridge = connectRelay(relay, session, sockets.remote);
    }
    signal?.throwIfAborted();
    clock = setInterval(() => {
      const time = now();
      for (const p of access.expire(time)) drop(p);
      sockets.sweep(time, access.has);
      displays.sweep(time);
      authority.advance(time);
      maintainLinks(time);
      publisher.tick(time);
    }, 25);
    return {
      authority,
      presenter: issue("presenter"),
      origins,
      counts,
      close,
      get ended() {
        return ended;
      },
    };
  } catch (e) {
    await close();
    throw e;
  }
}
