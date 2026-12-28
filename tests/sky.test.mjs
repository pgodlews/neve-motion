import test from "node:test";
import assert from "node:assert/strict";
import { ephemeris } from "../web/neve/astro.js";
import { lamp, skyAt, ridgeLight } from "../web/js/moon.js";

const start = [54.394998, -3.274519];
const rad = Math.PI / 180;
const near = (a,b,tolerance) => assert.ok(Math.abs(a-b) < tolerance, `${a} vs ${b}`);

test("the globe's subsolar point is directly under the ride's Sun", () => {
  for (const time of ["2026-11-01T12:00Z", "2025-06-21T04:00Z", "2024-12-21T22:30Z"]) {
    const ms = Date.parse(time), { lat, lon } = ephemeris(ms).subsolar;
    near(skyAt(ms,lat,lon).solar.dir[1], 1, 1e-12);
    const { solar, moon } = skyAt(ms,...start);
    near(Math.hypot(...solar.dir), 1, 1e-12);
    near(Math.hypot(...moon.dir), 1, 1e-12);
    const [a,b] = start;
    const cos = Math.sin(a*rad)*Math.sin(lat*rad)+Math.cos(a*rad)*Math.cos(lat*rad)*Math.cos((b-lon)*rad);
    near(solar.elevation, Math.asin(cos)/rad, .003); // solar parallax
  }
});

test("the Sun moves east to west. After dark the lamp and the Sun separate", () => {
  const at = (hour) => lamp(Date.parse("2025-07-11T"+hour+":00Z"), ...start);
  assert.ok(at("06").dir[0] > 0 && at("18").dir[0] < 0);
  assert.ok(at("12").dir[2] > 0);
  const night = at("00");
  assert.equal(night.kind,"moon");
  assert.ok(night.dir[1] > 0 && night.sun[1] < 0);
  assert.ok(night.moon.lit > .99);
});

test("the nearby Moon can cover the solar disc from the road", () => {
  const at = (ms) => skyAt(Date.parse(ms),50.15,-5.07).solar;
  assert.ok(at("1999-08-11T10:11Z").hidden > .98);
  assert.equal(at("1999-08-11T12:11Z").hidden, 0);
  assert.ok(at("2025-01-01T12:00Z").radius > at("2025-07-01T12:00Z").radius);
});

test("an eastern ridge shades the rider at dawn without shading the evening", () => {
  const terrain = { height: (e) => e > 75 && e < 200 ? 95 : 30 };
  const light = (h) => ridgeLight(terrain,0,0,32,lamp(Date.parse("2025-07-11T"+h+":00Z"), ...start));
  assert.equal(light("05"),0);
  assert.equal(light("12"),1);
  assert.equal(light("19"),1);
});
