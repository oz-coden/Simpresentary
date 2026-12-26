import { drawFrame } from "@simpresentary/browser";
import { hasMotion } from "@simpresentary/core";
import { maxPreviewLength } from "../../session/fields.mjs";
import { displayAt } from "../../session/projection.mjs";

// Re-render only the public projection. Never capture the desktop, notes or QR.
// A background Presenter tab may not have painted its latest animation frame.
export function capturePreview(project, state, elapsed, resources) {
  const f = displayAt(project, state, elapsed);
  const canvas = document.createElement("canvas");
  for (const [edge, quality] of [
    [640, 0.78],
    [480, 0.55],
    [288, 0.4],
  ]) {
    const scale = edge / Math.max(f.width, f.height);
    const width = Math.max(1, Math.round(f.width * scale));
    const height = Math.max(1, Math.round(f.height * scale));
    drawFrame(canvas, f, resources, { width, height, dpr: 1 });
    const url = canvas.toDataURL("image/jpeg", quality);
    if (!url.startsWith("data:image/jpeg;base64,")) return;
    const jpeg = url.split(",")[1];
    if (jpeg.length <= maxPreviewLength) {
      const moving =
        state.running &&
        !state.paused &&
        !state.view.ended &&
        hasMotion(project.definition, state.view, state.view.elapsedUs + elapsed);
      return { jpeg, moving };
    }
  }
}

// Only pull when this phone is looking at the slide. A changed position or
// panel invalidates pending decodes, even if the user goes back to the same step.
export function slideViewer(canvas, status, send) {
  let timer,
    position,
    serial = 0,
    last = -Infinity;
  function reset() {
    serial++;
    clearTimeout(timer);
    position = null;
    canvas.width = canvas.height = 0;
    status.textContent = "";
  }
  function pull() {
    if (!position || document.hidden) return;
    const wait = last + 350 - performance.now();
    if (wait > 0) {
      timer = setTimeout(pull, Math.ceil(wait));
      return;
    }
    last = performance.now();
    send("preview-request", { id: ++serial, epoch: position.epoch });
    timer = setTimeout(() => {
      canvas.width = canvas.height = 0;
      status.textContent = "プレビューを再取得中…";
      pull();
    }, 4000);
  }
  return {
    reset,
    update(state) {
      if (
        position &&
        position.epoch === state.epoch &&
        position.running === state.running &&
        position.paused === state.paused
      )
        return;
      reset();
      position = state;
      status.textContent = "プレビューを取得中…";
      pull();
    },
    async show({ id, epoch, jpeg, moving }) {
      if (id !== serial || epoch !== position?.epoch) return;
      let image;
      try {
        const bytes = Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0));
        image = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
        if (id !== serial || !position || document.hidden) return;
        if (image.width > 640 || image.height > 640) throw Error("preview.size");
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext("2d").drawImage(image, 0, 0);
        status.textContent = "";
        clearTimeout(timer);
        if (moving) timer = setTimeout(pull, 1000);
      } catch {
        if (id === serial) status.textContent = "プレビューを表示できません";
      } finally {
        image?.close();
      }
    },
  };
}
