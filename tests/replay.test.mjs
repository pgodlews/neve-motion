import { test } from "node:test";
import assert from "node:assert/strict";
import { Recorder, toFIT, toGPX, toTCX } from "../web/js/export.js";
import { decode } from "../web/js/fit.js";
import { keep, load, pack, remove, trace } from "../web/js/history.js";
import { Replay } from "../web/js/replay.js";

test("short and long pauses keep replay, race, work and exported timers on active time", () => {
  for (const pause of [0, 5, 15]) {
    const rec = new Recorder({ startedAt: Date.UTC(2026, 0, 1) });
    for (let i = 0; i <= 20; i++) {
      rec.add({ t: rec.startedAt + 1000 * (i + (i > 10 ? pause : 0)), elapsed: i,
        lat: 54, lon: -3, dist: i * 5, speed: 5, power: 200, heart: 144 });
    }
    const sum = rec.summary();
    assert.deepEqual([sum.time, sum.timer, sum.moving, sum.kj], [20 + pause, 20, 20, 4]);
    assert.equal(new Replay(rec).duration, 20);
    assert.deepEqual(trace(rec), Array.from({ length: 21 }, (_, i) => i * 5));
    const messages = decode(toFIT(rec)).files[0];
    const session = messages.find(m => m.num === 18).f;
    assert.equal(session[7], (20 + pause) * 1000);
    assert.equal(session[8], 20000);
    assert.deepEqual(messages.filter(m => m.num === 21).map(m => (m.t - rec.startedAt) / 1000),
      pause ? [0, 10, 10 + pause, 20 + pause] : [0, 20]);
    assert.match(toTCX(rec), /<TotalTimeSeconds>20\.0</);
    assert.equal(toGPX(rec).match(/<trkseg>/g).length, pause ? 2 : 1);
    assert.match(toGPX(rec), /<gpxtpx:hr>144</);
  }
});

test("motion survives a history round trip without changing activity export", async () => {
  const rec = new Recorder({ startedAt: Date.UTC(2026, 11, 28) });
  for (const i of [0, 1, 2]) {
    rec.add({ t: rec.startedAt + i * 1000 + (i ? 42000 : 0), dist: 6 * i, speed: 6,
      elapsed: i, lane: -0.5 + i / 2, lean: i / 8, crank: 9 * i, cadence: 86, power: 200 });
  }
  const day = Date.UTC(2025, 0, 10, 12);
  const line = await keep(rec, { day, route: { id: "porlock" }, s0: 7600 });
  const saved = await load(line.id);
  assert.equal(line.day, day);
  assert.equal(line.s0, 7600);
  assert.ok(pack(saved).elapsed instanceof Float32Array);
  assert.deepEqual(toFIT(saved), toFIT(rec));
  const replay = new Replay(saved);
  assert.equal(replay.duration, 2);
  assert.equal(replay.at(100).dist, 12);
  assert.deepEqual(replay.at(.5), { dist: 3, v: 6, crank: 4.5, lane: -.25, lean: .0625, power: 200, cadence: 86 });
  assert.equal(replay.at(-1).dist, 0);
  assert.equal(replay.at(1.5).crank, 13.5);
  await remove(line.id);
});

test("older saves estimate the pose, shorten pauses and allow seeking backwards", () => {
  for (const sport of ["walking", "running", "cycling"]) {
    const rec = new Recorder({ sport });
    for (const [t, dist] of [[0, 0], [2000, 4], [32000, 6]]) rec.add({ t, dist, cadence: 60 });
    assert.equal(pack(rec).elapsed, undefined);
    const replay = new Replay(rec);
    assert.equal(replay.duration, 3);
    assert.equal(replay.at(2.5, 0).dist, 5);
    const first = replay.at(1, -.55);
    assert.equal(first.lane, -.55);
    assert.ok(Math.abs(first.crank - (sport === "cycling" ? 2 * Math.PI : Math.PI)) < 1e-12);
    assert.equal(first.dist, 2);
    assert.equal(first.lean, 0);
  }
});

test("a recording needs two different times, but can include a standstill", () => {
  const r = new Recorder();
  assert.throws(() => new Replay(r), /too short/);
  r.add({ t: 500, dist: 0 });
  assert.throws(() => new Replay(r), /too short/);
  r.add({ t: 1200, dist: 0 });
  const replay = new Replay(r);
  assert.equal(replay.duration, .7);
  assert.equal(replay.at(.25, 0).dist, 0);
});
