// Delay application delivery on one display. Preserve transport order, vary delay by message.
export function instrument(delay) {
  const Native = window.WebSocket;
  window.WebSocket = class extends Native {
    constructor(url) {
      window.began = performance.now();
      window.received = [];
      super(url);
      window.wire = this;
      const send = super.send.bind(this);
      this.send = (bytes) => {
        if (JSON.parse(bytes).type === "command") window.submitted = performance.now();
        if (delay) setTimeout(() => send(bytes), delay);
        else send(bytes);
      };
      this.addEventListener("message", (e) => {
        const m = JSON.parse(e.data);
        window.received.push([
          m.type,
          new TextEncoder().encode(e.data).length,
          performance.now() - window.began,
        ]);
        if (m.type === "snapshot") window.snap = (window.snap || 0) + 1;
        if (m.type === "pong" && !delay)
          window.rtts.push((performance.now() * 1000 - m.sent - (m.returned - m.received)) / 1000);
        if (m.type === "result") window.latencies.push(performance.now() - window.submitted);
        if (m.state) window.lastSeq = m.seq;
        if (delay) {
          e.stopImmediatePropagation();
          const wait = delay + Math.round(4 * Math.sin(m.seq || 0));
          const due = Math.max(performance.now() + wait, this.due ?? 0);
          this.due = due;
          setTimeout(
            () => {
              if (m.type === "pong")
                window.rtts.push(
                  (performance.now() * 1000 - m.sent - (m.returned - m.received)) / 1000,
                );
              this.onmessage?.(e);
            },
            Math.max(0, due - performance.now()),
          );
        }
      });
    }
  };
  window.rtts = [];
  window.latencies = [];
  window.draws = [];
  window.phase = [];
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) =>
    raf((t) => {
      const start = performance.now();
      callback(t);
      if (window.draws.length < 400) window.draws.push(performance.now() - start);
    });
  const original = CanvasRenderingContext2D.prototype.ellipse;
  CanvasRenderingContext2D.prototype.ellipse = function (...a) {
    if (this.fillStyle === "#ff7344" && a[2] === 15) {
      const tr = this.getTransform(),
        k = Math.min(this.canvas.width / 1280, this.canvas.height / 720);
      const x = (tr.e - (this.canvas.width - 1280 * k) / 2) / k;
      if (window.phase.length < 900)
        window.phase.push([performance.timeOrigin + performance.now(), ((x - 157) / 936) * 2800]);
    }
    return original.apply(this, a);
  };
}
