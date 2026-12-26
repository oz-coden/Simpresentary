// Only pull when this phone is looking at the slide. A changed position or
// panel invalidates pending decodes, even if the user goes back to the same step.
export function slideViewer(canvas, status, send) {
  let timer,
    notice,
    position,
    serial = 0,
    last = -Infinity;
  function cancelRequest() {
    serial++;
    clearTimeout(timer);
    clearTimeout(notice);
  }
  function reset() {
    cancelRequest();
    position = null;
    canvas.width = canvas.height = 0;
    status.textContent = "";
  }
  function loading() {
    status.textContent = "プレビューを取得中…";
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
      // Keep the last frame while decoding. Fast changes need no overlay.
      cancelRequest();
      position = state;
      if (canvas.width && !status.textContent) notice = setTimeout(loading, 180);
      else loading();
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
        if (canvas.width !== image.width) canvas.width = image.width;
        if (canvas.height !== image.height) canvas.height = image.height;
        canvas.getContext("2d").drawImage(image, 0, 0);
        clearTimeout(timer);
        clearTimeout(notice);
        status.textContent = "";
        if (moving) timer = setTimeout(pull, 1000);
      } catch {
        if (id === serial) {
          clearTimeout(notice);
          status.textContent = "プレビューを表示できません";
        }
      } finally {
        image?.close();
      }
    },
  };
}
