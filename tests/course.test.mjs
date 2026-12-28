// Long courses and laps: heights kept in the route file, every pass of a climb timed, and running by pace.
import test from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { Route, STEP } = await import("../web/js/route.js"), { segmentsOf } = await import("../web/js/game.js"), { Rider } = await import("../web/js/rider.js"), { toWGS } = await import("../web/js/geo.js");

/** A square circuit of 2 km near Harrogate, ridden `laps` times after a 600 m run-in from the west. */
function circuit(laps) {
  const E = 430000, N = 455000, at = (e, n) => { const [lat, lon] = toWGS(E + e, N + n); return [lon, lat]; }, line = [at(-600, 0), at(-300, 0)];
  for (let k = 0; k < laps; k++) line.push(at(0, 0), at(250, 0), at(500, 0), at(500, 250), at(500, 500), at(250, 500), at(0, 500), at(0, 250));
  line.push(at(0, 0), at(200, 0));
  return { id: "test-circuit", name: "Test circuit", kind: "ride", line, points: [{ kind: "peak", name: "Top Corner", lat: toWGS(E + 500, N + 500)[0], lon: toWGS(E + 500, N + 500)[1] }],
    segments: [{ name: "The east side", from: at(500, 20), to: at(500, 480), note: "" }] };
}
/** Heights as a survey would give them: a hill on the east side of the circuit. */
function survey(route) {
  const h = new Float32Array(route.n); for (let i = 0; i < route.n; i++) h[i] = 100 + 30 * Math.exp(-(((route.E[i] - 430500) / 180) ** 2)) * Math.max(0, (route.N[i] - 455000) / 500);
  route.heights(0, h); return route;
}

test("a place on a circuit is found once for every lap, in riding order", () => {
  const r = new Route(circuit(3)), hits = r.passes(430500, 455250, 40, 800);
  assert.equal(hits.length, 3);
  assert.ok(hits[0].i < hits[1].i && hits[1].i < hits[2].i);
  for (const h of hits) assert.ok(h.d < 2, `nearest point of a pass is on the road, ${h.d} m off`);
  const lap = (hits[1].i - hits[0].i) * STEP; assert.ok(Math.abs(lap - 2000) < 60, `a lap is 2 km, got ${lap}`);
  assert.equal(r.passes(431500, 455250, 40).length, 0);
  assert.equal(r.marks.filter((m) => m.name === "Top Corner").length, 3, "a summit passed on each lap is marked on each lap");
});

test("nearest still answers for a place far from the road", () => {
  const r = new Route(circuit(1)), far = r.nearest(432500, 455250);
  assert.ok(far.d > 1900 && far.d < 2100);
  assert.ok(r.nearest(430250, 455001).d < 2);
});

test("a climb on a circuit is timed on every lap and shares one best time", () => {
  const r = survey(new Route(circuit(3))), segs = segmentsOf(r).filter((g) => !g.whole);
  assert.equal(segs.length, 3);
  assert.deepEqual(segs.map((g) => g.lap), [1, 2, 3]);
  assert.ok(segs.every((g) => g.laps === 3 && g.id === segs[0].id));
  for (const g of segs) assert.ok(Math.abs(g.to - g.from - 460) < 30, `each pass is the same 460 m, got ${g.to - g.from}`);
  const once = segmentsOf(survey(new Route(circuit(1)))).filter((g) => !g.whole);
  assert.equal(once.length, 1); assert.equal(once[0].lap, 0);
});

test("heights kept in the file give the same road without a survey", () => {
  const doc = circuit(2), a = survey(new Route(doc));
  assert.equal(a.ready, a.n);
  const kept = JSON.parse(JSON.stringify({ ...doc, heights: a.pack(2) })), b = new Route(kept);
  assert.ok(b.baked); assert.equal(b.ready, b.n);
  let worst = 0; for (let i = 0; i < a.n; i++) worst = Math.max(worst, Math.abs(a.z[i] - b.z[i]));
  assert.ok(worst < 0.06, `within a few centimetres, worst ${worst}`);
  assert.ok(Math.abs(a.climb - b.climb) < 2, `${a.climb} and ${b.climb} m of climbing`);
  assert.equal(kept.heights.cm.length, Math.ceil((a.n - 1) / 4) + 1);
});

test("heights made for another line are not used", () => {
  const a = survey(new Route(circuit(2))), other = new Route({ ...circuit(3), heights: a.pack(2) });
  assert.ok(!other.baked); assert.equal(other.ready, 0);
});

test("a long course is laid out in good time", () => {
  const E = 400000, N = 400000, line = []; for (let k = 0; k <= 2500; k++) { const [lat, lon] = toWGS(E + k * 100, N + 3000 * Math.sin(k / 40)); line.push([lon, lat]); }
  const t = performance.now(), r = new Route({ id: "long", name: "Long", kind: "ride", line }), ms = performance.now() - t;
  assert.ok(r.length > 250000, `${r.length} m`);
  assert.ok(ms < 4000, `built in ${ms | 0} ms`);
  assert.ok(r.box[2] - r.box[0] > 249000);
});

test("a runner moves at the pace asked, whatever the hill", () => {
  const flat = new Rider(), hill = new Rider(), road = (g) => ({ grade: g, bend: 0 });
  for (const r of [flat, hill]) { r.pace = true; r.foot = true; r.goal = 3; }
  for (let i = 0; i < 600; i++) { flat.step(0.05, road(0), []); hill.step(0.05, road(0.1), []); }
  assert.ok(Math.abs(flat.v - 3) < 0.01 && Math.abs(hill.v - 3) < 0.01);
  assert.ok(Math.abs(flat.s - hill.s) < 0.01, "the hill is shown, not felt");
  assert.ok(hill.power > flat.power * 1.5, "but the estimate of the work knows about it");
  assert.ok(Math.abs(flat.power - 75 * 3 * 1.04) < 1);
  assert.ok(flat.cadence > 150 && flat.cadence < 190, `${flat.cadence} steps a minute`);
});

test("a treadmill's speed is the runner's speed, and a stopped belt stops them", () => {
  const r = new Rider(); r.pace = true; r.foot = true; r.goal = 5;
  for (let i = 0; i < 200; i++) r.step(0.05, { grade: 0, bend: 0 }, [], { speed: 2.5 });
  assert.ok(Math.abs(r.v - 2.5) < 0.01, "the belt, not the keys");
  for (let i = 0; i < 200; i++) r.step(0.05, { grade: 0, bend: 0 }, [], { speed: 0 });
  assert.ok(r.v < 0.01); assert.equal(Math.round(r.power), 0);
});
