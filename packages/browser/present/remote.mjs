import { phoneFeatures, phoneProtocols } from "../../../relay/protocols.mjs";
import { protectedLink } from "../../session/channel.mjs";
import { decodeFrame } from "../../session/messages.mjs";
import { startClient } from "./client.mjs";
import { controls } from "./controls.mjs";
import { $, text } from "./dom.mjs";
import { slideViewer } from "./slide-viewer.mjs";

function open(session, options) {
  const ws = new WebSocket("wss://" + location.host + "/phone/" + session, phoneProtocols);
  ws.transmit = protectedLink(ws, session, options);
  return ws;
}

function mount(api) {
  const viewer = slideViewer($("thumbnail"), $("slideStatus"), api.send);
  const common = controls(api, "remote", viewer);
  let wantWake = false,
    lock,
    wakePending = false;
  $("wake").onclick = async () => {
    wantWake = !wantWake;
    if (wantWake) await wake();
    else releaseWake();
  };
  function releaseWake() {
    const acquired = lock;
    lock = null;
    void acquired?.release();
    text("wake", "点灯を維持");
  }
  async function wake() {
    if (!wantWake || lock || wakePending || document.hidden || !api.active) return;
    if (!navigator.wakeLock || !window.isSecureContext) {
      text("wake", "点灯非対応");
      wantWake = false;
      return;
    }
    wakePending = true;
    try {
      const acquired = await navigator.wakeLock.request("screen");
      if (!wantWake || !api.active || document.hidden) {
        await acquired.release();
        return;
      }
      lock = acquired;
      text("wake", "点灯中");
      lock.addEventListener("release", () => {
        if (lock !== acquired) return;
        lock = null;
        text("wake", "点灯解除");
        if (!document.hidden) wantWake = false;
      });
    } catch {
      wantWake = false;
      text("wake", "点灯不可");
    } finally {
      wakePending = false;
    }
  }

  return {
    ...common,
    features: (ws) => phoneFeatures(ws.protocol),
    connected: () => void wake(),
    rejoin() {
      wantWake = false;
    },
    buttons() {
      common.buttons();
      $("wake").disabled = !api.active;
    },
    clear(pending) {
      common.clear(pending);
      releaseWake();
    },
  };
}
startClient("remote", { open, decode: decodeFrame, mount });
