import { drawFrame } from "@simpresentary/browser";
import { maxPreviewLength } from "../../session/fields.mjs";
import { displaySample } from "../../session/projection.mjs";

// Re-render only the public projection. Never capture the desktop, notes or QR.
// A background Presenter tab may not have painted its latest animation frame.
export function capturePreview(project, state, elapsed, resources) {
  const sample = displaySample(project, state, elapsed);
  const f = sample.frame();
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
    if (jpeg.length <= maxPreviewLength) return { jpeg, moving: sample.moving };
  }
}
