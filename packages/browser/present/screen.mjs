import { createFrameRenderer } from "@simpresentary/browser";
import { displaySample } from "../../session/projection.mjs";

// A project is immutable for the lifetime of a connection. A clock update
// alone should not reconstruct a static slide or its accessible text.
export function createScreen(stage, canvas, semantics, repaint) {
  const renderer = createFrameRenderer(canvas);
  let last;
  function reset() {
    renderer.reset();
    last = undefined;
  }
  new ResizeObserver(repaint).observe(stage);
  window.addEventListener("resize", repaint);
  canvas.addEventListener("contextrestored", () => {
    reset();
    repaint();
  });

  return {
    reset,
    paint(project, resources, state, elapsed) {
      const sample = displaySample(project, state, elapsed);
      const width = Math.max(1, stage.clientWidth);
      const height = Math.max(1, stage.clientHeight);
      const dpr = Math.min(4, devicePixelRatio, Math.sqrt(60000000 / (width * height)));
      const { epoch } = state;
      const { time, moving } = sample;
      if (
        last?.epoch === epoch &&
        last.time === time &&
        last.width === width &&
        last.height === height &&
        last.dpr === dpr
      )
        return moving;

      const frame = sample.frame();
      renderer.draw(frame, resources, { width, height, dpr });
      const labels = frame.nodes
        .map((x) => x.object.text)
        .filter(Boolean)
        .join("\n");
      if (labels !== semantics.textContent) semantics.textContent = labels;
      last = { epoch, time, width, height, dpr };
      return moving;
    },
  };
}
