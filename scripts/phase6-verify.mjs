import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => JSON.parse(readFileSync("docs/validation/phase6/" + name + ".json"));
const ids = [11, 13, 16, 15, 12, 7].flatMap((n, i) =>
  Array.from({ length: n }, (_, j) => "ABCDEF"[i] + String(j + 1).padStart(2, "0")),
);
const { conditions } = read("acceptance");
assert.deepEqual(
  conditions.map((x) => x.id),
  ids,
);
assert.ok(conditions.every((x) => x.assessment === "PASS" && x.criterion && x.basis));
const map = JSON.parse(readFileSync("docs/validation/phase-2-fixture-map.json"));
assert.deepEqual([map.cases, Object.keys(map.fields).length, map.unverifiedFields], [104, 190, 0]);
const journey = read("journey");
assert.equal(journey.leaks, 0);
assert.ok(journey.frames > 0 && journey.outageMs >= 10000);
assert.equal(journey.remoteCommands, 2);
assert.equal(journey.tiles.length, 13);
assert.equal(journey.recoveredTo, "failure");
assert.deepEqual(read("restart").exits, [
  [null, "SIGKILL"],
  [0, null],
  [0, null],
]);
const summary = (a) => {
  const x = a.toSorted((a, b) => a - b);
  return { n: x.length, p95: x[Math.ceil(x.length * 0.95) - 1], max: x.at(-1) };
};
for (const name of ["loop", "cycles", "routing-loop", "routing-cycles", "confirm"]) {
  const r = read(name);
  assert.ok(r.ok);
  assert.equal(r.logical, r.replay);
  assert.equal(r.logical, r.restored);
  assert.equal(new Set(Object.values(r.records).map((x) => x.lastAck)).size, 1);
  // A frame seen by the browser at disconnect may never reach an open socket's
  // application handler. Account for the observed gap rather than discarding it.
  for (const [role, x] of Object.entries(r.records)) {
    assert.equal(x.epoch, r.records.presenter.epoch);
    assert.equal(x.visit, r.records.presenter.visit);
    assert.equal(x.t, r.records.presenter.t);
    assert.ok(x.acks > 0);
    assert.equal(x.states - x.acks, name === "routing-loop" && role === "remote" ? 1 : 0);
  }
  assert.equal(r.records.remote.snapshots, r.reconnects.length + 1);
  assert.deepEqual(r.errors, { invalid: 0, leaks: 0, errors: 0 });
  assert.ok(Object.values(r.closed).every((x) => x === 0));
  if (name === "confirm") {
    assert.equal(r.records.remote.connections.length, 7);
    for (const role of Object.values(r.records)) {
      for (const c of role.connections) {
        assert.equal(c.lastAck, c.lastReceived);
        assert.equal(c.acks, c.states);
        assert.deepEqual(c.unanswered, []);
      }
    }
  }
  if (name.startsWith("routing-") || name === "confirm") {
    assert.equal(r.projectHash, journey.final);
    for (const s of r.samples) assert.deepEqual(s.animations, ["a1", "a2"]);
  }
  if (r.mode === "cycles") {
    assert.equal(r.commands.length, 202);
    assert.equal(
      new Set(
        r.commands
          .slice(2)
          .filter((x) => x.op === "next")
          .map((x) => x.visit),
      ).size,
      100,
    );
    assert.equal(r.records.presenter.epoch, 100);
  } else {
    assert.ok(r.elapsed >= 600000 && r.sessionDeltaUs >= 600000000);
    assert.ok(r.samples.every((x) => x.root === 2));
    assert.ok(new Set(r.samples.map((x) => x.pixel)).size > 1);
  }
  console.log(
    name,
    JSON.stringify({
      elapsed: r.elapsed,
      gc: summary(r.gcMs),
      rtt: summary(r.remote.rtts),
      receipt: summary(r.remote.receipts),
      reconnect: summary(r.reconnects.map((x) => x.ms)),
      fd: summary(r.samples.map((x) => x.fd)),
      rss: summary(r.samples.map((x) => x.rss)),
    }),
  );
}
const phase = read("phase");
assert.ok(phase.windows.at(-1).ms >= 600000);
assert.equal(
  phase.windows.reduce((n, x) => n + x.pairs.n, 0),
  phase.phaseMs.n,
);
assert.ok(phase.phaseMs.p95 <= 50);
for (const r of read("after").reloads) assert.deepEqual(r.first, r.stable);
assert.ok(read("after").surface.every((x) => x.exit === 0));
assert.equal(read("perf").cases.length, 2);
for (const entry of read("perf").cases) assert.equal(entry.pc.receipt.n, 20);
assert.deepEqual(
  read("studio").cases.map((x) => x.ms.length),
  [50, 50],
);

const race = read("race");
assert.ok(race.ok);
const [closed, fresh] = race.records.remote.connections;
assert.deepEqual(closed.unanswered, [closed.lastReceived]);
assert.equal(fresh.lastAck, fresh.lastReceived);
assert.ok(fresh.lastAck > closed.lastReceived);
assert.equal(fresh.lastAck, race.records.presenter.lastAck);
assert.equal(fresh.lastAck, race.records.audience.lastAck);
assert.deepEqual(fresh.unanswered, []);
console.log("74 self-assessments, 104/190 map and integration measurements consistent");
