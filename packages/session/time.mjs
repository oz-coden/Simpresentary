// The host and local replicas advance the same clocks between commands.
export function advanceTime(s, delta) {
  s.t += delta;
  if (!s.paused && !s.view.ended) {
    s.c += delta;
    s.view.elapsedUs += delta;
  }
}
