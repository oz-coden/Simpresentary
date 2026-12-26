import { WebSocketServer } from "ws";
import { protectedLink } from "../../session/channel.mjs";
import { createDelivery } from "../../session/delivery.mjs";
import { decode, version as v } from "../../session/protocol.mjs";
import { token } from "./access.mjs";

const second = 1000000;
export const maxWire = 1048576;

export function createSockets({ session, now, lookup, message, disconnected }) {
  const peers = new Set();
  function detach(p) {
    if (p.detached) return;
    p.detached = true;
    disconnected(p);
  }
  function drop(p, code = 4003) {
    detach(p);
    if (p.ws.readyState === 1) p.ws.close(code);
  }
  function send(p, type, payload = {}) {
    if (p.ws.readyState !== 1) return;
    const bytes = JSON.stringify({ v, type, session, connection: p.id, ...payload });
    if (Buffer.byteLength(bytes) > maxWire || p.ws.bufferedAmount > 2 * maxWire) {
      drop(p, 4008);
      return;
    }
    if (p.transmit) p.transmit(bytes);
    else p.ws.send(bytes);
  }
  const wss = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    maxPayload: 65536,
    perMessageDeflate: false,
  });
  function accept(role, ws, time) {
    const p = {
      role,
      ws,
      id: token(),
      lastSeen: time,
      window: time,
      controls: 0,
      messages: 0,
      delivery: createDelivery(role),
    };
    peers.add(p);
    ws.on("error", () => {
      // ws already started a protocol close (including 1009). Give it time
      // to flush before forcing cleanup, particularly on Windows TCP.
      if (ws.readyState !== ws.CLOSING) return ws.terminate();
      const timer = setTimeout(() => ws.terminate(), 500);
      timer.unref();
      ws.once("close", () => clearTimeout(timer));
    });
    ws.on("close", () => {
      detach(p);
      peers.delete(p);
    });
    const receive = (data, binary = false) => {
      const at = now();
      if (at - p.window >= second) {
        p.window = at;
        p.controls = 0;
        p.messages = 0;
      }
      if (p.detached) return;
      if (binary || ++p.messages > 100) return drop(p, 4008);
      try {
        message(p, decode(data.toString()), at);
        p.lastSeen = at;
      } catch {
        drop(p, 4002);
      }
    };
    if (role === "remote") {
      p.transmit = protectedLink(ws, session, {
        lookup,
        receive,
      });
    } else ws.on("message", receive);
  }

  return {
    peers,
    send,
    drop,
    remote: (ws) => accept("remote", ws, now()),
    upgrade(role, req, socket, head, time) {
      if ([...peers].filter((p) => p.role === role).length >= 16) return socket.destroy();
      wss.handleUpgrade(req, socket, head, (ws) => accept(role, ws, time));
    },
    sweep(time, authenticated) {
      for (const p of peers)
        if (time - p.lastSeen > (authenticated(p) ? 15 : 5) * second) p.ws.terminate();
    },
    close() {
      for (const p of peers) {
        drop(p, 4000);
        const timer = setTimeout(() => p.ws.terminate(), 500);
        timer.unref();
        p.ws.once("close", () => clearTimeout(timer));
      }

      wss.close();
      peers.clear();
    },
  };
}
