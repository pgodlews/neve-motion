import test from "node:test";
import assert from "node:assert/strict";
import { position, resetPack, slipstream } from "../web/js/peloton.js";
import { trainerDraft, roadLoad } from "../web/js/sensors/road.js";
import { Game } from "../web/js/game.js";
import { Rider } from "../web/js/rider.js";

// Reference geometries and ratios from Cycling Peloton Physics and Simulation, §12.
const bike = (s, lane = 0) => ({ s, lane, v: 12.5 });
const drag = (riders, cross = 0) => riders.map(r => 1 - slipstream(r, riders, r.v, cross));
const near = (x, y, e = 0.005) => assert.ok(Math.abs(x - y) <= e, `${x} differs from ${y} by more than ${e}`);

test("a wheel gap excludes the bike itself, and lateral offsets cost more than opening the gap", () => {
  const wheel = (g, y = 0) => drag([bike(0), bike(1.75 + g, y)])[0];
  for (const [g, f] of [[0.15, 0.562], [0.5, 0.593], [1, 0.627], [2, 0.677], [5, 0.761]]) near(wheel(g), f);
  near(wheel(0.7), 0.607); near(wheel(0.7, 0.15), 0.636);
  assert.ok(wheel(0.7, 0.6) > 0.9);
  assert.ok(wheel(0.7, 0.15) - wheel(0.7) > 2 * (wheel(0.85) - wheel(0.7)));
  assert.ok(wheel(15) < wheel(20) && wheel(20) < wheel(22));
  assert.equal(wheel(24), 1);
  for (const [cda, saving] of [[0.24, 0.393], [0.30, 0.424], [0.38, 0.456]]) near(slipstream(bike(0), [{ ...bike(2.05), cda }], 12), saving);
});

test("a close follower helps, passing costs a little drag and riding through a ghost costs nothing", () => {
  near(drag([bike(0), bike(-1.9)])[0], 0.960);
  assert.ok(drag([bike(0), bike(-6.75)])[0] >= 0.995);
  near(drag([bike(0), bike(0, 0.5)])[0], 1.064);
  near(drag([bike(0), bike(0, 1.50)])[0], 1.002);
  assert.equal(drag([bike(0), bike(0)])[0], 1);
  for (const p of [{ ...bike(2), kind: "ghost" }, { ...bike(2), weight: 0 }, bike(NaN), bike(Infinity)]) assert.equal(drag([bike(0), p])[0], 1);
  for (const a of [-10, 0, 0.1, 0.49]) assert.equal(slipstream(bike(0), [bike(2)], a), 0);
  assert.ok(slipstream(bike(0), [bike(2)], 0.8) < slipstream(bike(0), [bike(2)], 2));
});

test("the penultimate rider in a line gets help from behind", () => {
  const line = Array.from({ length: 8 }, (_, i) => bike(-1.9 * i));
  near(drag(line.slice(0, 4))[3], 0.457);
  const f = drag(line);
  near(f[0], 0.946); near(f[6], 0.396); near(f[7], 0.404);
  assert.equal(Math.min(...f), f[6]);
  near(f.reduce((x, y) => x + y) / 8, 0.50, 0.03);
});

test("a 50-rider bunch shelters the middle far more than its edges", () => {
  const rows = [1, 2, 3, 4, 5, 6, 6, 6, 6, 5, 4, 2];
  const pack = rows.flatMap((n, i) => Array.from({ length: n }, (_, j) => bike(-i * 1.65, (j - (n - 1) / 2) * 0.8)));
  const f = drag(pack);
  near(f[0], 0.890); near(f[10], 0.675); near(f[12], 0.214); near(f[45], 0.10, 0.01);
  assert.ok(f.every(x => x >= 0.05));
});

test("crosswind favours an echelon over the gutter, on either side of the road", () => {
  for (const side of [-1, 1]) {
    const pack = Array.from({ length: 4 }, (_, i) => bike(-1.30 * i, side * i * 0.75));
    pack.push(bike(-5.75, side * 2.25));
    const f = drag(pack, side * 26 / 3.6);
    near(f[2], 0.428); near(f[4], 0.90);
    const route = { half: 2.75 };
    const riders = Array.from({ length: 12 }, (_, i) => bike(-1.30 * i));
    for (const r of riders) resetPack(r, route);
    for (let i = 0; i < 500; i++) for (const r of riders) {
      position(r, riders, route, 0, side * 25 / 3.6, 0.02);
      assert.ok(Math.abs(r.lane) <= 2.35 && Math.abs(r.lateral) <= 1.25);
    }
    for (let i = 1; i <= 6; i++) near((riders[i].lane - riders[i-1].lane) * side, 1.30 * 25 / 45, 0.08);
    near(riders.at(-1).lane * side, 2.35);
    assert.ok(riders[3].draft > riders.at(-1).draft + 0.35);
  }
});

test("the same shelter matters more with a headwind on an 8% climb", () => {
  const v = 12 / 3.6;
  for (const [head, expected] of [[0, 0.013], [25 / 3.6, 0.099]]) {
    const air = v + head, draft = slipstream(bike(0), [bike(2.05)], air);
    near(1 - draft, 0.576);
    const aero = 0.5 * 1.225 * 0.30 * air ** 2;
    near(draft * aero / (aero + 78 * 9.81 * 0.084 / Math.hypot(1, 0.08)), expected, 0.003);
  }
});

test("solo pacers hold a wheel using less power, the rider catches them, passes and loses shelter", () => {
  const route = { half: 1.75, trafficSide: -1, length: 5000, n: 10000, bend: new Float32Array(10000),
    at(s, out) { Object.assign(out, { grade: 0, bend: 0 }); } };
  const rider = new Rider(), game = new Game();
  Object.assign(game, { route, me: { pacers: true, ftp: 200 }, s0: 0, segments: [{}] });
  game.seedPacers(); resetPack(rider, route);
  const [first, second] = game.pacers.map(p => p.rider);
  let caught = false, pulledOut = false;
  for (let i = 0; i < 2000; i++) {
    game.move(0.05, rider, {}, [], { wind: 0, cross: 0, rho: 1.225 }, []);
    if (rider.draft > 0.4 && rider.trainerDraft > 0.35) {
      near(first.s - second.s, 2.25, 0.1); assert.ok(second.power < first.power);
      caught = true;
    }
    if (Math.abs(first.s - rider.s) < 0.5 && rider.lane > 0) pulledOut = true;
  }
  assert.ok(caught && pulledOut && rider.s > first.s);
  near(rider.draft, 0); near(rider.trainerDraft, 0); near(rider.lane, -0.55);
});

test("trainer shelter enters and exits smoothly and never changes the simulated rider", () => {
  const r = { v: 12.5, mass: 70, bike: 8, grade: 0, cda: 0.30, crr: 0.004, trainerDraft: 0.70 };
  const load = (feel, wind = 0, cross = 0) => roadLoad(r, { rho: 1.225, wind, cross }, { feel });
  near(load(0.5).aeroGrade, -0.0131, 0.0001);
  near(load(0).factor, 1); near(load(0, -5, 4).wind, 0); near(load(0, -5, 4).aeroGrade, 0);
  near(load(1, -3, 6).wind + r.v, Math.sqrt(15.5 * Math.hypot(15.5, 6)));
  near(load(1, -25).aeroGrade, 0.04); near(load(1, 35).aeroGrade, -0.04);
  near(trainerDraft(0, 0.7, 1.2), 0.7 * (1 - Math.exp(-1)));
  for (let i = 0; i < 8; i++) {
    const before = load(0.5);
    for (let j = 0; j < 50; j++) r.trainerDraft = trainerDraft(r.trainerDraft, 0, 0.02);
    const after = load(0.5);
    assert.ok(after.factor > before.factor && after.factor < 1 && (after.factor - before.factor) * after.cw <= 0.06);
    assert.ok(after.aeroGrade <= 0 && after.aeroGrade - before.aeroGrade <= 0.006);
    near(r.trainerDraft, 0.7 * Math.exp(-(i+1)/2), 1e-8);
  }
  assert.equal(r.grade, 0); assert.equal(r.v, 12.5);
});
