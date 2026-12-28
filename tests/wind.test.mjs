// The air a rider meets: shelter from the land (the neve-roads model), shelter from the riders ahead, a side wind.
import test from "node:test";
import { slipstream } from "../web/js/peloton.js";
import assert from "node:assert/strict";

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { SECTORS, RADII, RAYS, MISSING, OPEN, sectors, share } = await import("../web/js/shelter.js"), { Route } = await import("../web/js/route.js"), { Rider } = await import("../web/js/rider.js"), { toWGS } = await import("../web/js/geo.js");

/** Land that is flat at 100 m except where `over(dx, dy)` says otherwise: it returns [ground, surface, vegetation]. */
const land = (over = () => null) => (dx, dy, c) => { const o = over(dx, dy) ?? [100, 100, NaN]; c[0] = o[0]; c[1] = o[1]; c[2] = o[2]; };
const near = (a, b, by, why) => assert.ok(Math.abs(a - b) <= by, `${why ?? ""} ${a} is not within ${by} of ${b}`);
const WEST = 12, EAST = 4, on = (k, j) => (dx, dy) => dx === RAYS[k][j][0] && dy === RAYS[k][j][1];

test("on an open plain three quarters of the wind arrives from everywhere", () => {
  assert.deepEqual([...sectors(100, land())], Array(SECTORS).fill(150));
  assert.equal(RAYS.length, SECTORS); assert.deepEqual(RAYS[0][9], [0, 110]); assert.deepEqual(RAYS[EAST][0], [5, 0]); assert.deepEqual(RAYS[WEST][9], [-110, 0]);
});

test("a wall to the west shelters from the west, a little from its neighbours, and not from the east", () => {
  const wall = on(WEST, 2), out = sectors(100, land((dx, dy) => (wall(dx, dy) ? [100, 110, NaN] : null)));      // 10 m high, 12 m away
  const behind = 0.15 + 0.6 / (1 + (4 * 8.5) / 12);
  assert.equal(out[WEST], Math.round(200 * (0.5 * behind + 0.5 * 0.75))); assert.equal(out[WEST - 1], Math.round(200 * (0.25 * behind + 0.75 * 0.75))); assert.equal(out[WEST + 1], out[WEST - 1]);
  assert.equal(out[EAST], 150); assert.equal(out[WEST - 2], 150);
});

test("trees let half of the wind through, a hillside none, and a low hedge under 2.5 m counts as solid", () => {
  const at = on(0, 3), tall = (veg) => sectors(100, land((dx, dy) => (at(dx, dy) ? [100, 112, veg] : null)))[0];
  assert.ok(tall(12) > tall(NaN), "a wood shelters less than a wall of the same height");
  assert.equal(tall(12), sectors(100, land((dx, dy) => (at(dx, dy) ? [100, 106, NaN] : null)))[0], "as a wall of half the height");
  assert.equal(tall(2), tall(NaN));
  const bank = sectors(100, land((dx, dy) => (at(dx, dy) ? [112, 112, 12] : null)))[0]; assert.equal(bank, tall(NaN), "vegetation height never discounts the ground itself");
  assert.equal(sectors(100, land((dx, dy) => (at(dx, dy) ? [90, 90, NaN] : null)))[0], 150, "a hollow does not add wind");
});

test("a direction with too little survey is unknown, and its neighbours do without it", () => {
  const gone = (dx, dy) => RAYS[3].slice(0, 3).some(([x, y]) => x === dx && y === dy), out = sectors(100, land((dx, dy) => (gone(dx, dy) ? [NaN, NaN, NaN] : null)));
  assert.equal(out[3], MISSING); assert.equal(out[2], 150); assert.equal(out[4], 150);
  assert.equal(sectors(100, land((dx, dy) => (RAYS[3].slice(0, 2).some(([x, y]) => x === dx && y === dy) ? [NaN, NaN, NaN] : null)))[3], 150, "eight of ten are enough");
});

test("the share for a wind is read between the two nearest directions", () => {
  const t = new Uint8Array(SECTORS).fill(150); t[WEST] = 50; t[WEST + 1] = 100; t[2] = MISSING;
  near(share(t, 0, 270), 0.25, 1e-9); near(share(t, 0, 281.25), 0.375, 1e-9); near(share(t, 0, -90), 0.25, 1e-9); near(share(t, 0, 630), 0.25, 1e-9); near(share(t, 0, 0), 0.75, 1e-9);
  assert.ok(Number.isNaN(share(t, 0, 45))); assert.ok(Number.isNaN(share(t, 0, 30))); near(share(t, 0, 22.5), 0.75, 1e-9);
});

/** A straight road of 100 m going east, with shelter written for it: open at the start, walled to the north at the end. */
function road(extra = {}) {
  const at = (e) => { const [lat, lon] = toWGS(430000 + e, 455000); return [lon, lat]; }, doc = { id: "t", name: "t", kind: "ride", line: [at(0), at(50), at(100)], ...extra }, r = new Route(doc);
  const K = r.sites(20), t = new Uint8Array(K * SECTORS).fill(150); for (let k = K - 2; k < K; k++) t[k * SECTORS] = 40;
  return { doc, r, K, shelter: { step: 20, of: r.n, b64: Buffer.from(t).toString("base64") } };
}

test("shelter kept in a route file is read back along the road", () => {
  const { doc, r, K, shelter } = road(); assert.equal(K, Math.ceil(r.length / 20) + 1); assert.equal(r.site(0), 0); assert.equal(r.site(K - 1), r.n - 1);
  assert.equal(r.exposed(10, 0), OPEN, "a road without shelter gets the uniform share");
  const s = new Route({ ...doc, shelter }); assert.ok(s.shelter);
  near(s.exposed(0, 0), 0.75, 1e-9); near(s.exposed(30, 0), 0.75, 1e-9); near(s.exposed(s.length, 0), 0.2, 1e-9); near(s.exposed(1e9, 0), 0.2, 1e-9); near(s.exposed(-5, 0), 0.75, 1e-9);
  const mid = s.exposed(20 * (K - 3) + 10, 0); assert.ok(mid < 0.75 && mid > 0.2, `between two places it is between their shares: ${mid}`);
  near(s.exposed(s.length, 180), 0.75, 1e-9, "the wall is to the north only"); assert.equal(s.exposed(50, NaN), OPEN);
});

test("shelter made for another line is not used, nor one cut short", () => {
  const { doc, shelter } = road();
  assert.equal(new Route({ ...doc, shelter: { ...shelter, of: shelter.of + 1 } }).shelter, undefined);
  assert.equal(new Route({ ...doc, shelter: { ...shelter, b64: shelter.b64.slice(0, 40) } }).shelter, undefined);
  assert.equal(new Route({ ...doc, shelter: { ...shelter, step: 0 } }).shelter, undefined);
});

test("unknown shelter at a place falls back to the uniform share", () => {
  const { doc, r, K } = road(), t = new Uint8Array(K * SECTORS).fill(MISSING), s = new Route({ ...doc, shelter: { step: 20, of: r.n, b64: Buffer.from(t).toString("base64") } });
  assert.equal(s.exposed(40, 123), OPEN);
});

/** Speed and distance after a while on a flat straight road at a steady 220 W. */
function ride(opt, seconds = 400) { const r = new Rider(); r.target = 220; for (let i = 0; i < seconds * 20; i++) r.step(0.05, { grade: 0, bend: 0 }, [], { direct: true, auto: false, ...opt }); return r; }

test("the same watts go faster in a bunch and slower in a side wind", () => {
  const alone = ride({}), wheel = ride({ draft: slipstream({ s: 0, lane: 0 }, [{ s: 2.25, lane: 0 }], 10) }), bunch = ride({ draft: 0.6 }), side = ride({ cross: 6 }), head = ride({ wind: -4 }), tail = ride({ wind: 4 });
  assert.ok(alone.v > 8.5 && alone.v < 10.5, `${alone.v * 3.6} km/h alone at 220 W`);
  assert.ok(wheel.v > alone.v * 1.07 && bunch.v > wheel.v * 1.1 && bunch.v < alone.v * 1.4, `${alone.v} ${wheel.v} ${bunch.v}`);
  assert.ok(side.v < alone.v * 0.97 && side.v > head.v, `${side.v}`); assert.ok(head.v < alone.v && tail.v > alone.v);
  assert.equal(ride({ cross: 6 }).v, ride({ cross: -6 }).v); assert.equal(ride({ cross: 0 }).s, alone.s);
});
