import { prepareResources } from "@simpresentary/browser";
import { receiveFrame } from "../../session/receive.mjs";
import { startClient } from "./client.mjs";
import { $ } from "./dom.mjs";
import { createScreen } from "./screen.mjs";

function localSocket(_, { ready, receive }) {
  const ws = new WebSocket("ws://" + location.host + "/ws");
  ws.onmessage = (e) => receive(e.data);
  ws.transmit = (raw) => ws.send(raw);
  ws.authenticate = ready;
  return ws;
}

export function startDisplay(role, mount) {
  startClient(role, { open: localSocket, decode: receiveFrame, mount });
}

export function projection(api) {
  const screen = createScreen($("stage"), $("canvas"), $("semantics"), api.repaint);
  let project, resources;
  return {
    get scene() {
      return project?.definition;
    },
    get project() {
      return project;
    },
    get resources() {
      return resources;
    },
    async prepare(m, current) {
      project = { definition: m.scene };
      const res = await fetch("/media", {
        headers: { Authorization: "Bearer " + m.media },
        cache: "no-store",
      });
      if (!res.ok) throw Error("media");
      const assets = await prepareResources(project, await res.json());
      if (!current()) return assets.dispose();
      resources = assets;
    },
    paint(state, elapsed) {
      return screen.paint(project, resources, state, elapsed);
    },
    clear() {
      screen.reset();
      resources?.dispose();
      project = resources = null;
    },
  };
}
