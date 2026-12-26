import { projection, startDisplay } from "./display.mjs";
import { $, text } from "./dom.mjs";

startDisplay("audience", (api) => {
  const display = projection(api);
  let channel;
  $("stage").onclick = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : $("stage")
          .requestFullscreen?.()
          .catch(() => {});

  function status(value, ok = false) {
    $("wait").hidden = ok;
    text("wait", value);
  }
  return {
    status,
    features: () => ({ clock: true }),
    get scene() {
      return display.scene;
    },
    prepare(m, current) {
      status("素材を準備中");
      return display.prepare(m, current);
    },
    paint: display.paint,
    connecting() {
      if (window.BroadcastChannel) {
        channel = new BroadcastChannel(`public:${api.session}`);
        channel.onmessage = (e) => {
          if (
            e.data?.type === "displayed" &&
            Number.isSafeInteger(e.data.seq) &&
            api.active &&
            e.data.seq > api.seq
          ) {
            const current = channel;
            setTimeout(() => {
              if (current === channel && api.active && api.seq < e.data.seq) api.sync();
            }, 500);
          }
        };
      }
    },
    displayed(seq) {
      channel?.postMessage({ type: "displayed", seq });
    },
    ended(code) {
      if (code === 4000) $("canvas").width = 0;
    },
    clear() {
      channel?.close();
      channel = null;
      display.clear();
    },
  };
});
