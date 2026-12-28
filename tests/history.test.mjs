// node --test tests/history.test.mjs
// In Node there is no IndexedDB, so these run against the in-memory stand-in behind the same calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Recorder, toFIT, toTCX, toGPX } from "../web/js/export.js";
import { keep, list, load, remove, pack, revive, trace, rival } from "../web/js/history.js";

function ride(startedAt, seconds = 90, { heart = true } = {}) {
  const rec = new Recorder({ name: "Hardknott and Wrynose", sport: "cycling", startedAt });
  for (let i = 0; i < seconds; i++) {
    rec.add({ t: startedAt + i * 1000, lat: 54.4 + i * 1e-5, lon: -3.2 + i * 2e-5, ele: 100 + i * 0.6, dist: i * 4.2, speed: 4.2, power: 240 + (i % 7), cadence: i % 10 ? 82 : 0, heart: heart ? 150 + (i % 5) : undefined, grade: 0.14, temp: NaN });
    if (i === 40) rec.lap({ name: "Hardknott Pass" });
  }
  return rec;
}

test("a kept ride comes back as the same files", async () => {
  const rec = ride(Date.UTC(2026, 11, 28, 8, 0, 0)), line = await keep(rec, { route: { id: "hardknott", name: "Hardknott and Wrynose" }, complete: true, results: [{ name: "Hardknott Pass", time: 512.34, watts: 243.6, whole: false }] });
  assert.equal(line.id, "ride-" + rec.startedAt); assert.equal(line.routeId, "hardknott"); assert.equal(line.complete, true); assert.equal(line.partial, false);
  assert.equal(line.km, 0.37); assert.equal(line.watts, 243); assert.deepEqual(line.results, [{ name: "Hardknott Pass", time: 512.3, watts: 244, whole: false }]);
  const back = await load(line.id);
  assert.deepEqual(new Uint8Array(toFIT(back)), new Uint8Array(toFIT(rec))); assert.equal(toTCX(back), toTCX(rec)); assert.equal(toGPX(back), toGPX(rec));
  assert.deepEqual(back.laps(), rec.laps()); assert.deepEqual(back.summary(), rec.summary());
  await remove(line.id);
});

test("what was not measured stays not measured", async () => {
  const rec = ride(Date.UTC(2026, 11, 28, 9, 0, 0), 30, { heart: false }), cols = pack(rec);
  assert.ok(cols.heart.every(Number.isNaN)); assert.ok(cols.temp.every(Number.isNaN)); assert.equal(cols.t.length, 30);
  const back = revive({ name: rec.name, sport: rec.sport, virtual: true, startedAt: rec.startedAt }, { cols, marks: rec.marks });
  assert.ok(back.samples.every((s) => !("heart" in s) && !("temp" in s))); assert.equal(back.summary().avgHeart, null);
});

test("keeping a ride again as it grows replaces it; the list is newest first and holds no samples", async () => {
  const a = ride(Date.UTC(2026, 11, 27, 8, 0, 0), 20), b = ride(Date.UTC(2026, 11, 28, 10, 0, 0), 20);
  await keep(a, { partial: true }); await keep(b, { partial: true });
  for (let i = 20; i < 60; i++) a.add({ t: a.startedAt + i * 1000, lat: 54.4, lon: -3.2, ele: 100, dist: i * 4.2, speed: 4.2, power: 200 });
  const line = await keep(a, { complete: false });
  let all = await list();
  assert.deepEqual(all.map((r) => r.id), ["ride-" + b.startedAt, "ride-" + a.startedAt]); assert.equal(all[1].partial, false); assert.equal(all[1].km, line.km);
  assert.ok(all.every((r) => !("cols" in r) && !("samples" in r)));
  assert.equal((await load(line.id)).samples.length, 60);
  await remove("ride-" + a.startedAt); all = await list(); assert.equal(all.length, 1); assert.equal(await load("ride-" + a.startedAt), null);
  await remove("ride-" + b.startedAt); assert.deepEqual(await list(), []);
});

test("the trace to race against: metres at each riding second, pauses closed up", async () => {
  const t0 = Date.UTC(2026, 11, 28, 11, 0, 0), rec = new Recorder({ name: "Mow Cop", startedAt: t0 });
  for (let i = 0; i <= 20; i++) rec.add({ t: t0 + i * 1000, dist: i * 5, speed: 5, power: 200 });
  for (let i = 0; i <= 20; i++) rec.add({ t: t0 + 20000 + 300000 + i * 2000, dist: 100 + i * 8, speed: 4, power: 200 });      // five minutes at a cafe, then a sample every 2 s
  const tr = trace(rec);
  assert.equal(tr.length, 61); assert.equal(tr[0], 0); assert.equal(tr[20], 100); assert.ok(Math.abs(tr[21] - 104) < 1e-9); assert.ok(Math.abs(tr[60] - 260) < 1e-9);
  for (let i = 1; i < tr.length; i++) assert.ok(tr[i] >= tr[i - 1]);
  const line = await keep(rec, { route: { id: "mow-cop" }, s0: 1400 }), rv = await rival(line.id);
  assert.equal(rv.routeId, "mow-cop"); assert.equal(rv.s0, 1400); assert.equal(rv.time, 60); assert.deepEqual(rv.trace, tr);
  await remove(line.id); assert.equal(await rival(line.id), null);
});

test("an empty recorder is refused", async () => { await assert.rejects(() => keep(new Recorder()), /Nothing has been recorded/); });
