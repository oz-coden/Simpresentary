import { drawFrame, prepareResources } from "@simpresentary/browser";
import { frameAt, schedule } from "@simpresentary/core";

const $ = (id) => document.getElementById(id);
async function start() {
  const { definition: d, packets } = JSON.parse($("data").textContent);
  $("data").remove();
  const resources = await prepareResources({ definition: d }, packets);
  const canvas = document.querySelector("canvas"),
    stage = canvas.parentElement;
  const positions = [],
    first = [];
  d.scenes.forEach((s, scene) => {
    first.push(positions.length);
    $("scene").add(new Option("シーン " + (scene + 1), String(scene)));
    const plans = schedule(s, d.viewport);
    for (let step = 0; step <= s.steps.length; step++) {
      const plan = plans[step - 1];
      positions.push({
        scene,
        step,
        end: plan?.tracks.some((t) => !Number.isFinite(t.end)) ? Infinity : (plan?.finiteEnd ?? 0),
      });
    }
  });
  $("seek").max = positions.length - 1;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let index = 0,
    paused = true,
    time = 0,
    origin = 0,
    raf;
  function draw() {
    cancelAnimationFrame(raf);
    const p = positions[index];
    if (!paused) time = Math.min(p.end, Math.floor((performance.now() - origin) * 1000));
    const width = stage.clientWidth,
      height = stage.clientHeight;
    if (width && height) {
      const f = frameAt(d, p, time);
      drawFrame(canvas, f, resources, {
        width,
        height,
        dpr: Math.min(devicePixelRatio, 3, Math.sqrt(60000000 / (width * height))),
        background: "#090d16",
      });
    }
    if (time >= p.end) paused = true;
    const label = paused ? (time >= p.end ? "再生" : "再開") : "一時停止";
    if ($("play").textContent !== label) $("play").textContent = label;
    if (!paused) raf = requestAnimationFrame(draw);
  }
  function go(to, settle = false, replay = false) {
    if (!positions[to]) return;
    index = to;
    const { scene, step, end } = positions[to];
    const s = d.scenes[scene];
    $("seek").value = index;
    $("scene").value = scene;
    $("back").disabled = index === 0;
    $("next").disabled = index === positions.length - 1;
    $("progress").textContent =
      `Scene ${scene + 1} / ${d.scenes.length}　Step ${step} / ${s.steps.length}`;
    $("play").disabled = $("replay").disabled = !end;
    const complete = settle || (reduced && !replay);
    time = complete && step ? schedule(s, d.viewport)[step - 1].finiteEnd : 0;
    paused = !end || (reduced && !replay);
    origin = performance.now() - time / 1000;
    draw();
  }
  $("next").onclick = () => go(index + 1);
  $("back").onclick = () => go(index - 1, true);
  $("replay").onclick = () => go(index, false, true);
  $("play").onclick = () => {
    if (time >= positions[index].end) return go(index, false, true);
    paused = !paused;
    origin = performance.now() - time / 1000;
    draw();
  };
  $("scene").onchange = (e) => go(first[Number(e.target.value)]);
  $("seek").oninput = (e) => go(Number(e.target.value));
  $("full").hidden = !document.fullscreenEnabled;
  $("full").onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      $("full").hidden = true;
    }
  };
  document.onfullscreenchange = () => {
    $("full").textContent = document.fullscreenElement ? "解除" : "全画面";
  };
  document.onkeydown = (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey || e.target.matches("select,input")) return;
    if (["ArrowRight", "PageDown"].includes(e.key)) go(index + 1);
    else if (["ArrowLeft", "PageUp"].includes(e.key)) go(index - 1, true);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(positions.length - 1);
    else if (e.key === " " && !e.target.matches("button")) $("play").click();
    else return;
    e.preventDefault();
  };
  let touch;
  canvas.ontouchstart = (e) => {
    touch = e.touches.length === 1 ? e.touches[0] : null;
  };
  canvas.ontouchend = (e) => {
    if (!touch || e.touches.length) return;
    const p = e.changedTouches[0],
      dx = p.clientX - touch.clientX;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(p.clientY - touch.clientY) * 1.5)
      go(index + (dx < 0 ? 1 : -1), dx > 0);
    touch = null;
  };
  new ResizeObserver(draw).observe(stage);
  go(0);
  $("loading").hidden = true;
}
start().catch(() => {
  $("loading").textContent =
    "資料を開けませんでした。最新版のブラウザーでファイルを開き直してください。";
});
