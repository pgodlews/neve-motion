// node --test tests/sensors.test.mjs      Byte layouts are written out by hand from the specifications, not made with the code under test.
import test from "node:test";
import assert from "node:assert/strict";
import * as P from "../web/js/sensors/parse.js";
import { roadLoad, trainerDraft } from "../web/js/sensors/road.js";
import { Sensors } from "../web/js/sensors/hub.js";
import { PROFILES } from "../web/js/sensors/ant.js";

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`), hex = (s) => Uint8Array.from(s.replace(/\s/g, "").match(/../g) ?? [], (x) => parseInt(x, 16)), same = (a, s) => assert.deepEqual([...a], [...hex(s)]);
const dv = (b) => new DataView(Uint8Array.from(b).buffer);

// ================================================================= FTMS
test("indoor bike data: speed, cadence and power", () => {
  const d = P.parseIndoorBike(hex("4400 B80B B400 FA00")); near(d.speed, 30 / 3.6); assert.equal(d.cadence, 90); assert.equal(d.power, 250); assert.equal(d.heart, undefined);
});
test("indoor bike data: bit 0 set means no speed", () => {
  const d = P.parseIndoorBike(hex("4500 B400 FA00")); assert.equal(d.speed, undefined); assert.equal(d.cadence, 90); assert.equal(d.power, 250);
});
test("indoor bike data: every field at once, in the order of the spec", () => {
  const d = P.parseIndoorBike(hex("FE1F  C409 6009  A100 A000  0A0B01  FBFF  2C01 1801  6400 5802 0A  8C  55  3C00 7800"));
  near(d.speed, 25 / 3.6); near(d.avgSpeed, 24 / 3.6); assert.equal(d.cadence, 80.5); assert.equal(d.avgCadence, 80); assert.equal(d.distance, 0x010b0a); assert.equal(d.resistance, -5);
  assert.equal(d.power, 300); assert.equal(d.avgPower, 280); assert.deepEqual([d.energy, d.energyHour, d.energyMinute], [100, 600, 10]); assert.equal(d.heart, 140); near(d.met, 8.5); assert.equal(d.elapsed, 60); assert.equal(d.remaining, 120);
});
test("indoor bike data: distance and resistance before power, negative power, no strap", () => {
  const d = P.parseIndoorBike(hex("7002 0000 640000 0A00 F6FF 00")); assert.equal(d.distance, 100); assert.equal(d.resistance, 10); assert.equal(d.power, -10); assert.equal(d.heart, undefined); assert.equal(d.speed, 0);
});
test("indoor bike data: cut short or empty gives missing values, not wrong ones", () => {
  const d = P.parseIndoorBike(hex("4400 B80B B4")); near(d.speed, 30 / 3.6); assert.equal(d.cadence, undefined); assert.equal(d.power, undefined); assert.equal(P.parseIndoorBike([]).speed, undefined);
});
test("parsers take a DataView that starts part-way into its buffer", () => { const b = hex("FFFF 4400 B80B B400 FA00"); assert.equal(P.parseIndoorBike(new DataView(b.buffer, 2)).power, 250); assert.equal(P.parseIndoorBike(b.subarray(2)).power, 250); });
test("features and ranges as the owner's ThinkRider sends them", () => {
  assert.deepEqual(P.parseFeatures(hex("82400000 0C600000")), { cadence: true, heart: false, power: true, setIncline: false, setResistance: true, setPower: true, simulation: true });
  assert.deepEqual(P.parsePowerRange(hex("0000 D007 0100")), { min: 0, max: 2000, step: 1 }); assert.equal(P.parseRange(hex("000064")), null); assert.equal(P.parseFeatures(hex("82400000")), null);
  const g = P.parseInclineRange(hex("9CFF C800 0500")); near(g.min, -0.1); near(g.max, 0.2); near(g.step, 0.005); assert.equal(P.parseInclineRange(hex("0000 0000 0000")), null);
});
test("simulation parameters: 8% up, still air", () => same(P.encodeSimulation({ grade: 0.08 }), "11 0000 2003 28 33"));
test("simulation parameters: 5% down, tailwind of 2.5 m/s", () => same(P.encodeSimulation({ grade: -0.05, wind: -2.5, crr: 0.006, cw: 0.36 }), "11 3CF6 0CFE 3C 24"));
test("simulation parameters: rounding and limits", () => { same(P.encodeSimulation({ grade: -0.0001 }), "11 0000 FFFF 28 33"); same(P.encodeSimulation({ grade: 9, wind: 99, crr: 1, cw: 9 }), "11 FF7F FF7F FF FF"); });
test("the other control point commands", () => { same(P.encodeControl(), "00"); same(P.encodeReset(), "01"); same(P.encodeStart(), "07"); same(P.encodeTargetPower(250.4), "05 FA00"); same(P.encodeTargetPower(-5), "05 0000"); same(P.encodeTargetIncline(-0.055), "03 C9FF"); });
test("control point replies and machine status", () => {
  assert.deepEqual(P.parseControlReply(hex("80 11 01")), { op: 0x11, result: 1, ok: true, text: "done" }); assert.equal(P.parseControlReply(hex("80 00 05")).text, "control not permitted"); assert.equal(P.parseControlReply(hex("11 01")), null); assert.equal(P.parseControlReply(hex("80 11")), null);
  assert.equal(P.parseMachineStatus(hex("FF")).event, "control lost"); assert.equal(P.parseMachineStatus(hex("08 C800")).power, 200); const s = P.parseMachineStatus(hex("12 0000 0CFE 28 33")); near(s.grade, -0.05); near(s.crr, 0.004); near(s.cw, 0.51);
});

// ================================================================= treadmill and footpod
test("treadmill data: speed alone, and with distance, incline, heart and time", () => {
  const a = P.parseTreadmill(hex("0000 E803")); near(a.speed, 10 / 3.6); assert.deepEqual(Object.keys(a), ["speed"], "nothing that was not sent");
  const d = P.parseTreadmill(hex("0C05 E803 0A0B01 1900 0E00 8C 3C00")); near(d.speed, 10 / 3.6); assert.equal(d.distance, 0x010b0a); near(d.incline, 0.025); assert.equal(d.heart, 140); assert.equal(d.elapsed, 60);
  near(P.parseTreadmill(hex("0800 E803 E2FF EFFF")).incline, -0.03); assert.equal(P.parseTreadmill(hex("0001 E803 00")).heart, undefined); assert.equal(P.parseTreadmill(hex("0000 0000")).speed, 0, "a stopped belt is zero, not missing");
});
test("treadmill data: every field at once, with pace in two bytes as specified and in one as some may send it", () => {
  for (const pace of ["2C01 2C01", "3C 3C"]) {
    const d = P.parseTreadmill(hex(`FE1F E803 B603 0A0B01 1900 0E00 3200 0000 ${pace} 6400 5802 0A 8C 55 3C00 7800 0A00 2C01`));
    near(d.speed, 10 / 3.6); near(d.avgSpeed, 9.5 / 3.6); assert.equal(d.distance, 0x010b0a); near(d.incline, 0.025); assert.equal(d.heart, 140); assert.equal(d.elapsed, 60);
  }
  assert.equal(P.parseTreadmill(hex("2001 E803 2C01 8C")).heart, 140); assert.equal(P.parseTreadmill(hex("2001 E803 3C 8C")).heart, 140); assert.equal(P.parseTreadmill(hex("4004 E803 2C01 3C00")).elapsed, 60);
});
test("treadmill data: bit 0 set means more data and no speed", () => { const d = P.parseTreadmill(hex("0505 0A0B01 8C 3C00")); assert.equal("speed" in d, false); assert.equal(d.distance, 0x010b0a); assert.equal(d.heart, 140); assert.equal(d.elapsed, 60); });
test("treadmill data: cut short or empty gives missing values, not wrong ones", () => {
  const d = P.parseTreadmill(hex("0C05 E803 0A0B")); near(d.speed, 10 / 3.6); for (const k of ["distance", "incline", "heart", "elapsed"]) assert.equal(d[k], undefined, k);
  assert.equal(P.parseTreadmill(hex("0000 E8")).speed, undefined); assert.equal(P.parseTreadmill(hex("00")).speed, undefined); assert.equal(P.parseTreadmill([]).speed, undefined);
});
test("running speed and cadence: one foot is counted, both come out", () => {
  const a = P.parseRunning(hex("00 C702 54")); near(a.speed, 711 / 256); assert.equal(a.steps, 168); assert.equal(a.running, false); assert.equal("stride" in a, false); assert.equal("distance" in a, false);
  const b = P.parseRunning(hex("07 C702 54 C800 10270000")); near(b.stride, 2); near(b.distance, 1000); assert.equal(b.running, true); near(P.parseRunning(hex("02 C702 54 10270000")).distance, 1000);
  assert.equal(P.parseRunning(hex("04 C702 A8")).steps, 168, "a sensor that already counts both feet is not doubled"); assert.equal(P.parseRunning(hex("00 0000 00")).steps, 0);
});
test("running speed and cadence: cut short or empty", () => { const d = P.parseRunning(hex("03 C702 54 C8")); assert.equal(d.steps, 168); assert.equal(d.stride, undefined); assert.equal(d.distance, undefined); const e = P.parseRunning(hex("00 C702")); near(e.speed, 711 / 256); assert.equal(e.steps, undefined); assert.equal(P.parseRunning([]).speed, undefined); });

// ================================================================= power, cadence, heart over Bluetooth
test("cycling power: power alone, and negative", () => { assert.deepEqual(P.parseCyclingPower(hex("0000 C800")), { power: 200 }); assert.equal(P.parseCyclingPower(hex("0000 FBFF")).power, -5); });
test("cycling power: balance, torque, wheel and crank in order", () => {
  const p = P.parseCyclingPower(hex("3500 FA00 64 4001 01000100 0008 0A00 0004")); assert.equal(p.power, 250); assert.equal(p.balance, 50); assert.equal(p.torque, 10);
  assert.deepEqual(p.wheel, { turns: 65537, time: 2048, hz: 2048 }); assert.deepEqual(p.crank, { turns: 10, time: 1024, hz: 1024 });
});
test("cycling power: crank data cut short is left out", () => assert.equal(P.parseCyclingPower(hex("2000 FA00 0A00")).crank, undefined));
test("cadence from crank turns, across both wrap-arounds", () => {
  const t = new P.Turns(16), crank = (s) => P.parseCyclingPower(hex(s)).crank;
  assert.equal(t.add(crank("2000 C800 FEFF 00FE"), 0), undefined); near(t.add(crank("2000 C800 FFFF 0001"), 750), 80); near(t.add(crank("2000 C800 0100 0007"), 2250), 80);
});
test("cadence holds between turns, then falls to zero when the legs stop", () => {
  const t = new P.Turns(16), c = (turns, time) => ({ turns, time, hz: 1024 }); t.add(c(5, 0), 0); near(t.add(c(6, 1024), 1000), 60); near(t.add(c(6, 1024), 2000), 60); assert.equal(t.add(c(6, 1024), 3600), 0);
  near(t.add(c(7, 7 * 1024), 7000), 10); assert.equal(t.add(c(9, 100), 90000), undefined, "after a long gap the clock cannot be trusted"); near(t.add(c(10, 1124), 91000), 60);
});
test("wheel turns are 32 bits wide, and an impossible jump is ignored", () => { const t = new P.Turns(32); t.add({ turns: 0xffffffff, time: 0, hz: 1024 }, 0); near(t.add({ turns: 3, time: 1024, hz: 1024 }, 1000), 240); near(t.add({ turns: 900000, time: 2048, hz: 1024 }, 2000), 240); });
test("speed and cadence sensor", () => { assert.deepEqual(P.parseSpeedCadence(hex("03 10000000 0004 0500 0008")), { wheel: { turns: 16, time: 1024, hz: 1024 }, crank: { turns: 5, time: 2048, hz: 1024 } }); assert.deepEqual(P.parseSpeedCadence(hex("02 0500 0008")), { crank: { turns: 5, time: 2048, hz: 1024 } }); });
test("heart rate: 8 bits, 16 bits, contact, energy, beat times", () => {
  assert.deepEqual(P.parseHeartRate(hex("00 48")), { heart: 72, contact: null, rr: [] }); assert.equal(P.parseHeartRate(hex("01 4801")).heart, 328);
  const h = P.parseHeartRate(hex("1E 91 1000 0004 0002")); assert.equal(h.heart, 145); assert.equal(h.contact, true); assert.equal(h.energy, 16); assert.deepEqual(h.rr, [1000, 500]);
  assert.equal(P.parseHeartRate(hex("04 00")).contact, false); assert.equal(P.parseHeartRate(hex("04 00")).heart, undefined); assert.deepEqual(P.parseHeartRate(hex("11 9100 0004")).rr, [1000]);
});

// ================================================================= ANT
const testKey = "0102030405060708"; // synthetic USB fixture
test("ANT framing and checksum", () => {
  same(P.frame(0x4a, [0]), "A4 01 4A 00 EF");
  same(P.frame(0x46, [0, ...hex(testKey)]), "A4 09 46 00 01 02 03 04 05 06 07 08 E3");
});
test("ANT messages split over USB packets, joined, and after rubbish", () => {
  const d = new P.Deframer(), a = P.frame(0x4e, [0, 1, 2, 3, 4, 5, 6, 7, 8]), b = P.frame(0x40, [0, 1, 8]);
  assert.equal(d.push(a.subarray(0, 5)).length, 0); const m = d.push([...a.subarray(5), ...b]); assert.deepEqual(m.map((x) => x.id), [0x4e, 0x40]); assert.deepEqual([...m[0].data], [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const broken = [...a]; broken[6] ^= 1; const n = d.push([0, 0x12, 0xa4, 0xff, ...broken, ...b]); assert.deepEqual(n.map((x) => x.id), [0x40]); assert.ok(d.bad >= 2); assert.equal(d.push(dv(b)).length, 1);
});
test("ANT+ heart rate pages", () => {
  const h = P.parseAntHeart(hex("84 FF 0010 0014 2A 91")); assert.equal(h.page, 4); assert.equal(h.heart, 145); assert.equal(h.beats, 42); assert.equal(h.rr, 1000); assert.equal(P.parseAntHeart(hex("00 FFFFFF 0000 00 00")).heart, undefined);
  assert.equal(P.parseAntHeart(hex("07 55 0000 0014 2A 91")).battery, 85); near(P.parseAntHeart(hex("04 FF 00FE 0002 2A 91")).rr, 1000);
});
test("FE-C page 16: general data", () => {
  const p = P.parseFec(hex("10 19 28 64 A020 FF 34")); assert.equal(p.type, 25); assert.equal(p.elapsed, 10); assert.equal(p.distance, 100); near(p.speed, 8.352); assert.equal(p.heart, undefined); assert.equal(p.state, 3); assert.equal(p.virtualSpeed, false);
  const q = P.parseFec(hex("10 19 28 64 FFFF 8C A8")); assert.equal(q.speed, undefined); assert.equal(q.heart, 140); assert.equal(q.distance, undefined); assert.equal(q.virtualSpeed, true); assert.equal(q.state, 2);
});
test("FE-C page 25: trainer data, 12-bit power next to the status bits", () => {
  const p = P.parseFec(hex("19 07 5A 1027 2C 41 32")); assert.equal(p.event, 7); assert.equal(p.cadence, 90); assert.equal(p.accumulated, 10000); assert.equal(p.power, 300); assert.deepEqual(p.needs, { powerCalibration: false, resistanceCalibration: false, userConfig: true }); assert.equal(p.target, 2); assert.equal(p.state, 3);
  const q = P.parseFec(hex("19 07 FF 0000 FF 0F 30")); assert.equal(q.power, undefined); assert.equal(q.cadence, undefined);
});
test("FE-C pages 17, 54, 55, 71 and battery", () => {
  const s = P.parseFec(hex("11 FFFF D2 0CFE 50 30")); near(s.grade, -0.05); near(s.cycle, 2.1); assert.equal(s.resistance, 40); assert.equal(P.parseFec(hex("11 FFFF FF FF7F FF 30")).grade, undefined);
  const c = P.parseFec(hex("36 FFFFFFFF E803 07")); assert.deepEqual([c.maxResistance, c.basic, c.power, c.simulation], [1000, true, true, true]); assert.equal(P.parseFec(hex("36 FFFFFFFF FFFF 03")).simulation, false);
  const u = P.parseFec(P.encodeUserConfig({ mass: 82.5, bike: 9.5 })); near(u.mass, 82.5); near(u.bike, 9.5); same(P.encodeUserConfig({ mass: 75, bike: 9 }), "37 4C1D FF 4F 0B FF 00");
  assert.deepEqual(P.parseFec(hex("47 33 05 02 FFFF5140")), { page: 0x47, command: 0x33, sequence: 5, status: "not supported" }); assert.equal(P.parseFec(hex("52 FFFF 000000 00 42")).batteryLow, true); assert.equal(P.parseFec(hex("52 FFFF 000000 00 22")).batteryLow, false);
});
test("FE-C commands", () => {
  same(P.encodeFecTrack({ grade: 0 }), "33 FFFFFFFF 204E 50"); same(P.encodeFecTrack({ grade: 0.08, crr: 0.004 }), "33 FFFFFFFF 4051 50"); same(P.encodeFecTrack({ grade: -0.05, crr: 0.005 }), "33 FFFFFFFF 2C4C 64");
  same(P.encodeFecPower(250), "31 FFFFFFFFFF E803"); same(P.encodeFecPower(9999), "31 FFFFFFFFFF 803E"); same(P.encodeBasicResistance(0.5), "30 FFFFFFFFFFFF 64"); same(P.encodeFecWind({}), "32 FFFFFFFF 33 7F 64"); same(P.encodeFecWind({ wind: -5 }), "32 FFFFFFFF 33 6D 64"); same(P.encodeRequestPage(0x36), "46 FFFFFFFF 04 36 01");
});
test("bike power page 0x10, and mean power when both counters wrap", () => {
  const a = P.parseBikePower(hex("10 FE B2 5A 9CFF C800")), b = P.parseBikePower(hex("10 02 FF FF BC02 D200")); assert.deepEqual([a.event, a.balance, a.cadence, a.accumulated, a.power], [254, 50, 90, 65436, 200]); assert.equal(b.balance, undefined); assert.equal(b.cadence, undefined);
  assert.equal(P.meanPower(a, b), 200); assert.equal(P.meanPower(a, a), undefined);
});
test("ANT+ speed and cadence sensors", () => { assert.deepEqual(P.parseAntSpeedCadence(hex("0004 0500 0008 0900"), 121), { crank: { time: 1024, turns: 5, hz: 1024 }, wheel: { time: 2048, turns: 9, hz: 1024 } }); assert.deepEqual(P.parseAntSpeedCadence(hex("00 FFFFFF 0008 0900"), 122), { crank: { time: 2048, turns: 9, hz: 1024 } }); assert.ok(P.parseAntSpeedCadence(hex("00 FFFFFF 0008 0900"), 123).wheel); });

// ================================================================= a clock that waits for nobody
class Clock {
  constructor() { this.t = 1000; this.jobs = new Map(); this.id = 0; }
  now = () => this.t;
  set = (fn, ms) => { this.jobs.set(++this.id, { at: this.t + ms, fn }); return this.id; };
  clear = (id) => this.jobs.delete(id);
  async go(ms) {
    const end = this.t + ms; await settle();
    for (;;) { let next = null; for (const [id, j] of this.jobs) if (j.at <= end && (!next || j.at < next[1].at)) next = [id, j]; if (!next) break; this.jobs.delete(next[0]); this.t = Math.max(this.t, next[1].at); next[1].fn(); await settle(); }
    this.t = end;
  }
  /** Runs the clock until the promise is done. */
  async until(p, ms = 60000) { let done = false, r, e; p.then((v) => { done = true; r = v; }, (x) => { done = true; e = x; }); for (let i = 0; i < ms / 50 && !done; i++) await this.go(50); if (e) throw e; assert.ok(done, "took too long"); return r; }
}
const settle = () => new Promise((ok) => setImmediate(ok));
const store = (init) => { const m = new Map(init ? [["neve-motion.sensors", JSON.stringify(init)]] : []); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), get saved() { return JSON.parse(m.get("neve-motion.sensors")); } }; };
const rig = (o = {}) => { const env = new Clock(), storage = o.storage ?? store(), s = new Sensors({ bluetooth: undefined, usb: undefined, antKey: testKey, ...o, env, storage }), problems = []; s.on("problem", (e) => problems.push(e.message)); return { env, s, storage, problems }; };

// ================================================================= a pretend Bluetooth
class Emitter { constructor() { this.l = {}; } addEventListener(n, f) { (this.l[n] ??= new Set()).add(f); } removeEventListener(n, f) { this.l[n]?.delete(f); } fire(n, e = {}) { for (const f of [...(this.l[n] ?? [])]) f({ target: this, ...e }); } }
class Char extends Emitter {
  constructor(dev, value, write) { super(); Object.assign(this, { dev, bytes: value, write, properties: { notify: true }, on: false }); }
  async readValue() { return this.dev.busy(() => { this.dev.check(); return dv(this.bytes); }); }
  async startNotifications() { return this.dev.busy(() => { this.dev.check(); this.on = true; return this; }); }
  async writeValueWithResponse(b) { return this.dev.busy(() => { this.dev.check(); this.write(new Uint8Array(b)); }); }
  notify(s) { if (this.on) { this.value = dv(typeof s === "string" ? hex(s) : s); this.fire("characteristicvaluechanged"); } }
}
class FakeDevice extends Emitter {
  constructor(id, name, make) {
    super(); Object.assign(this, { id, name, make, away: false, clashes: 0, connects: 0, inUse: false }); const dev = this;
    this.gatt = { connected: false, async connect() { dev.connects++; await settle(); if (dev.away) throw Error("Bluetooth Device is no longer in range."); this.connected = true; dev.tree = dev.make(dev); return { getPrimaryService: (u) => dev.busy(() => dev.get(dev.tree, u, (cs) => ({ getCharacteristic: (c) => dev.busy(() => dev.get(cs, c, (x) => x)) }))) }; }, disconnect() { if (!this.connected) return; this.connected = false; setImmediate(() => dev.fire("gattserverdisconnected")); } };       // Chrome tells a little later
  }
  get(o, k, f) { this.check(); if (!o[k]) throw Object.assign(Error("not found"), { name: "NotFoundError" }); return f(o[k]); }
  check() { if (!this.gatt.connected) throw Error("GATT Server is disconnected."); }
  /** As in Chrome: a second operation before the first has ended is an error. */
  async busy(fn) { if (this.inUse) { this.clashes++; throw Error("GATT operation already in progress."); } this.inUse = true; try { await settle(); return fn(); } finally { this.inUse = false; } }
  drop() { this.gatt.connected = false; this.inUse = false; this.fire("gattserverdisconnected"); }
}
/** A trainer that insists on Request Control first, like the real ones. */
const trainer = ({ id = "t1", name = "THINK XX02", incline, target = "0C600000", mute = false } = {}) => new FakeDevice(id, name, (d) => {
  d.sent = d.sent ?? []; d.granted = false;
  const cp = new Char(d, [], (b) => { assert.ok(cp.on, "indications must be on before the first command"); d.sent.push([...b]); let r = 1; if (d.refuse) r = d.refuse; else if (b[0] === 0) d.granted = true; else if (!d.granted) r = 5; if (!d.mute) setImmediate(() => cp.notify([0x80, b[0], r])); });
  d.mute = mute; d.cp = cp; d.bike = new Char(d); d.state = new Char(d);
  return { 0x1826: { 0x2acc: new Char(d, hex("82400000" + target)), 0x2ad8: new Char(d, hex("0000D0070100")), ...(incline ? { 0x2ad5: new Char(d, hex(incline)) } : {}), 0x2ad9: cp, 0x2ada: d.state, 0x2ad2: d.bike }, 0x180f: { 0x2a19: new Char(d, [88]) } };
});
const strap = (id = "h1") => new FakeDevice(id, "1320-1", (d) => ({ 0x180d: { 0x2a37: (d.hr = new Char(d)) }, 0x180f: { 0x2a19: new Char(d, [12]) } }));
const meter = () => new FakeDevice("p1", "Pedals", (d) => ({ 0x1818: { 0x2a63: (d.pw = new Char(d)) } }));
const bluetooth = (...devs) => ({ asked: [], granted: [], async requestDevice(o) { this.asked.push(o); if (!devs.length) throw Object.assign(Error("User cancelled the requestDevice() chooser."), { name: "NotFoundError" }); return devs.shift(); }, async getDevices() { return this.granted; } });
const sims = (d) => d.sent.filter((b) => b[0] === 0x11).map((b) => (((b[4] << 8) | b[3]) << 16 >> 16) / 10000);

test("Bluetooth trainer: control is asked for first, then the slope follows, slowly", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) }); let changes = 0, datas = 0; s.on("change", () => changes++); s.on("data", () => datas++);
  const v = await env.until(s.addBluetooth("trainer")); assert.equal(v.status, "connected"); assert.deepEqual(v.can, { power: true, cadence: true, speed: true, heart: false, slope: true, erg: true }); assert.equal(v.battery, 88); assert.deepEqual(d.sent, [[0], [7]]); assert.ok(changes > 0);
  assert.deepEqual(s.has, { power: false, heart: false, pace: false, trainer: true, control: true });
  for (let i = 0; i < 120; i++) { s.setSlope({ grade: 0.05 + i * 0.0001 }); await env.go(16); }                       // two seconds of frames
  assert.deepEqual(sims(d).map((g) => +g.toFixed(3)), [0.05, 0.056]); assert.equal(d.clashes, 0);
  s.setSlope({ grade: 0.0625 }); await env.go(1500); const n = sims(d).length; s.setSlope({ grade: 0.0632 }); await env.go(3000); assert.equal(sims(d).length, n, "a change under 0.1% is not sent");
  d.bike.notify("4400 B80B B400 FA00"); assert.equal(s.live.power, 250); assert.equal(s.live.cadence, 90); near(s.live.speed, 30 / 3.6); assert.equal(s.live.sources.power, v); assert.equal(s.has.power, true); assert.ok(datas > 0);
});
test("difficulty scales climbs, and descents by half; limits come from the trainer", async () => {
  const d = trainer({ incline: "9CFF 9600 0100" }), { env, s } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("trainer"));                      // -10% to +15%
  s.setSlope({ grade: 0.1 }); await env.go(1100); s.difficulty = 0.5; await env.go(1100); s.setSlope({ grade: -0.1 }); await env.go(1100); s.difficulty = 1; await env.go(1100); s.setSlope({ grade: 0.33 }); await env.go(1100); s.setSlope({ grade: -0.3 }); await env.go(1100); s.setSlope({ grade: NaN }); await env.go(1100);
  assert.deepEqual(sims(d), [0.1, 0.05, -0.025, -0.05, 0.15, -0.1]);
});
test("the air's drag goes to the trainer with the slope, and a change of it alone is sent", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("trainer")); const air = () => d.sent.filter((b) => b[0] === 0x11).map((b) => [(((b[2] << 8) | b[1]) << 16 >> 16) / 1000, b[6] / 100]);
  s.setSlope({ grade: 0.02, wind: 3, cw: 0.44 }); await env.go(1500); assert.deepEqual(air(), [[3, 0.44]]);
  s.setSlope({ grade: 0.02, wind: 3, cw: 0.436 }); await env.go(3000); assert.equal(air().length, 1, "a change under 0.01 is not sent");
  s.setSlope({ grade: 0.02, wind: 3, cw: 0.22 }); await env.go(1500); assert.deepEqual(air().at(-1), [3, 0.22], "on a wheel");
  s.setSlope({ grade: 0.02, wind: -2.5, cw: 0.22 }); await env.go(1500); assert.deepEqual(air().at(-1), [-2.5, 0.22], "a tail wind");
  s.setSlope({ grade: 0.02 }); await env.go(1500); assert.deepEqual(air().at(-1), [0, 0.51], "nothing said: the usual rider in still air");
});
test("a trainer without a stated range is held to 25%", async () => { const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("trainer")); s.setSlope({ grade: 0.33 }); await env.go(1100); s.setSlope({ grade: -0.9 }); await env.go(1100); assert.deepEqual(sims(d), [0.25, -0.25]); });
test("target power, and back to the road", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("trainer")); s.setSlope({ grade: 0.04 }); await env.go(1100); s.setErg(200); await env.go(1100); s.setErg(5000); await env.go(1100); s.setErg(null); await env.go(1100);
  assert.deepEqual(d.sent.slice(3), [[5, 200, 0], [5, 0xd0, 7], [...P.encodeSimulation({ grade: 0.04 })]]);
});
test("target power switched off with no road known lets the trainer go", async () => { const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("trainer")); s.setErg(200); await env.go(1100); s.setErg(null); await env.go(1100); assert.deepEqual(sims(d), [0]); });
test("a trainer that can only set an incline gets that command", async () => { const d = trainer({ target: "02000000" }), { env, s } = rig({ bluetooth: bluetooth(d) }); const v = await env.until(s.addBluetooth("trainer")); assert.equal(v.can.erg, false); s.setSlope({ grade: 0.055 }); await env.go(1100); assert.deepEqual(d.sent.at(-1), [3, 55, 0]); });
test("control forgotten by the trainer is asked for again and the command repeated", async () => { const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("trainer")); d.granted = false; s.setSlope({ grade: 0.06 }); await env.go(1100); assert.deepEqual(d.sent.slice(2).map((b) => b[0]), [0x11, 0, 0x11]); assert.equal(d.granted, true); });
test("control taken by another program is won back later, and the slope sent again", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("trainer")); s.setSlope({ grade: 0.06 }); await env.go(1100); d.granted = false; d.state.notify("FF"); assert.equal(s.has.control, false); await env.go(500); assert.equal(sims(d).length, 1); await env.go(3000); assert.equal(s.has.control, true); assert.deepEqual(sims(d), [0.06, 0.06]);
});
test("refused control: readings still work and the app is told", async () => { const d = trainer(), { env, s, problems } = rig({ bluetooth: bluetooth(d) }); d.refuse = 5; const v = await env.until(s.addBluetooth("trainer")); assert.equal(v.status, "connected"); assert.equal(v.can.slope, false); assert.match(problems[0], /refused control/); d.bike.notify("4500 B400 FA00"); assert.equal(s.live.power, 250); });
test("a trainer that never answers commands does not block the queue for ever", async () => { const d = trainer({ mute: true }), { env, s } = rig({ bluetooth: bluetooth(d) }); const v = await env.until(s.addBluetooth("trainer")); assert.equal(v.status, "connected"); assert.equal(v.can.slope, false); });
test("slope rejected as unsupported is not tried again", async () => { const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) }); const v = await env.until(s.addBluetooth("trainer")); d.refuse = 2; s.setSlope({ grade: 0.06 }); await env.go(20000); assert.equal(sims(d).length, 1); assert.equal(v.can.slope, false); });
test("a failing command is retried with longer and longer pauses, and reported once", async () => { const d = trainer(), { env, s, problems } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("trainer")); d.refuse = 4; s.setSlope({ grade: 0.06 }); await env.go(60000); assert.ok(sims(d).length >= 5 && sims(d).length <= 8, `${sims(d).length}`); assert.equal(problems.length, 1); d.refuse = 0; await env.go(17000); const n = sims(d).length; await env.go(20000); assert.equal(sims(d).length, n); });

test("a dropped trainer lets go of its values, comes back by itself, and is told the slope again", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) }); const v = await env.until(s.addBluetooth("trainer")); s.setSlope({ grade: 0.07 }); await env.go(1100); d.bike.notify("4400 B80B B400 FA00"); assert.equal(s.live.power, 250);
  d.away = true; d.drop(); assert.equal(v.status, "lost"); assert.ok(Number.isNaN(s.live.power)); assert.ok(Number.isNaN(s.live.power3)); assert.deepEqual(s.has, { power: false, heart: false, pace: false, trainer: false, control: false });
  await env.go(20000); const tries = d.connects; assert.ok(tries >= 4 && tries <= 7, `${tries}`); d.away = false; await env.go(31000); assert.equal(v.status, "connected"); assert.deepEqual(d.sent.slice(-3).map((b) => b[0]), [0, 7, 0x11]); assert.equal(sims(d).at(-1), 0.07); d.bike.notify("4400 B80B B400 FA00"); assert.equal(s.live.power, 250);
});
test("removing a trainer leaves it flat, hangs up, and does not reconnect", async () => { const d = trainer(), { env, s, storage } = rig({ bluetooth: bluetooth(d) }); const v = await env.until(s.addBluetooth("trainer")); assert.equal(storage.saved.ble.t1.kind, "trainer"); s.setSlope({ grade: 0.09 }); await env.go(1100); await env.until(s.remove(v.id)); assert.equal(sims(d).at(-1), 0); assert.equal(d.gatt.connected, false); assert.deepEqual(s.devices, []); assert.deepEqual(storage.saved.ble, {}); await env.go(60000); assert.equal(d.connects, 1); });
test("strap: readings, low battery, and silence for 3 s means no reading", async () => {
  const d = strap(), { env, s } = rig({ bluetooth: bluetooth(d) }); const v = await env.until(s.addBluetooth("heart")); assert.equal(v.batteryLow, true); let last; s.on("data", (l) => (last = l.heart)); d.hr.notify("10 91 0004"); assert.equal(s.live.heart, 145); assert.equal(s.live.rr, 1000); assert.equal(s.has.heart, true); await env.go(2900); assert.equal(s.live.heart, 145); await env.go(400); assert.ok(Number.isNaN(s.live.heart)); assert.ok(Number.isNaN(last), "the app hears that the value is gone"); assert.equal(v.status, "connected");
});
test("broken messages and broken listeners do no harm", async () => { const d = strap(), { env, s } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("heart")); const err = console.error; console.error = () => {}; s.on("data", () => { throw Error("app bug"); }); d.hr.notify([]); d.hr.notify([1, 5]); d.hr.notify([0, 99]); console.error = err; assert.equal(s.live.heart, 99); });
test("a power meter is believed before the trainer, and the trainer takes over when it goes", async () => {
  const t = trainer(), p = meter(), { env, s } = rig({ bluetooth: bluetooth(t, p) }); await env.until(s.addBluetooth("trainer")); await env.until(s.addBluetooth("power")); t.bike.notify("4400 B80B B400 FA00"); p.pw.notify("2000 0401 0100 0000"); assert.equal(s.live.power, 260); assert.equal(s.live.sources.power.name, "Pedals"); assert.equal(s.live.sources.cadence.name, "THINK XX02"); await env.go(500); p.pw.notify("2000 0401 0200 0003"); near(s.live.cadence, 80); assert.equal(s.live.sources.cadence.name, "Pedals");
  p.away = true; p.drop(); t.bike.notify("4400 B80B B400 FA00"); assert.equal(s.live.power, 250); assert.equal(s.sources.power.name, "THINK XX02");
});
test("three-second mean power", async () => { const t = trainer(), { env, s } = rig({ bluetooth: bluetooth(t) }); await env.until(s.addBluetooth("trainer")); for (const w of ["6400", "C800", "2C01", "9001"]) { t.bike.notify("4500 B400" + w); await env.go(1000); } assert.equal(s.live.power, 400); assert.equal(s.live.power3, 300); });
test("clear errors: no Bluetooth, nothing chosen, not answering, wrong kind", async () => {
  await assert.rejects(rig().s.addBluetooth("trainer"), /Use Chrome or Edge/); await assert.rejects(rig({ bluetooth: bluetooth() }).s.addBluetooth("heart"), (e) => e.cancelled && /No device was chosen/.test(e.message));
  const d = strap(); d.away = true; const a = rig({ bluetooth: bluetooth(d) }); await assert.rejects(a.env.until(a.s.addBluetooth("heart")), /did not connect/); assert.equal(d.connects, 3); assert.deepEqual(a.s.devices, []); const w = rig({ bluetooth: bluetooth(strap()) }); await assert.rejects(w.env.until(w.s.addBluetooth("power")), /has no power service/); assert.deepEqual(w.s.devices, []);
});
test("a first connection that breaks half-way is tried again, by one loop only", async () => {
  const d = strap(), make = d.make; let bad = 2; d.make = (x) => { const t = make(x); if (bad-- > 0) t[0x180d][0x2a37].startNotifications = async () => { throw Error("GATT Error Unknown."); }; return t; }; const { env, s } = rig({ bluetooth: bluetooth(d) });
  const v = await env.until(s.addBluetooth("heart")); assert.equal(v.status, "connected"); assert.equal(d.connects, 3); await env.go(60000); assert.equal(d.connects, 3); d.hr.notify("00 50"); assert.equal(s.live.heart, 80);
});
test("the chooser is told every service it may need later", async () => { const b = bluetooth(trainer()), { env, s } = rig({ bluetooth: b }); await env.until(s.addBluetooth("trainer")); assert.deepEqual(b.asked[0].optionalServices, [0x1826, 0x1818, 0x1816, 0x180d, 0x180f]); assert.deepEqual(b.asked[0].filters[0], { services: [0x1826] }); });
test("remembered Bluetooth devices come back without a prompt, once they are heard", async () => {
  const d = strap(), b = bluetooth(); b.granted = [d, strap("stranger")]; d.watchAdvertisements = async () => { d.watching = true; }; const { env, s } = rig({ bluetooth: b, storage: store({ ble: { h1: { kind: "heart", name: "1320-1" } }, ant: {} }) });
  await env.go(1000); assert.equal(s.devices.length, 1); assert.equal(s.devices[0].status, "searching"); assert.equal(d.connects, 0); assert.ok(d.watching); d.fire("advertisementreceived"); await env.go(1000); assert.equal(s.devices[0].status, "connected"); assert.equal(b.asked.length, 0);
});

// ================================================================= a pretend treadmill and footpod
/** Has everything a controllable treadmill has, and writes down whatever is done to it. */
const treadmill = ({ data = true, id = "r1" } = {}) => {
  const d = new FakeDevice(id, "Belt 1", (d) => {
    const watched = (name, bytes = []) => { const c = new Char(d, bytes, () => d.touched.push(`${name} written`)); for (const k of ["readValue", "startNotifications", "writeValue", "writeValueWithResponse", "writeValueWithoutResponse"]) { const f = c[k]; c[k] = async (...a) => { d.touched.push(`${name} ${k}`); return f?.apply(c, a); }; } return c; };
    d.belt = watched("data"); return { 0x1826: { 0x2acc: watched("features", hex("0C140000 03000000")), 0x2ad5: watched("inclines", hex("0000 9600 0500")), 0x2ad9: watched("control"), 0x2ada: watched("status"), ...(data ? { 0x2acd: d.belt } : {}) }, 0x180f: { 0x2a19: watched("battery", [50]) } };
  });
  d.touched = []; d.looked = []; d.get = (o, k, f) => { d.looked.push(k); return FakeDevice.prototype.get.call(d, o, k, f); }; return d;
};
const pod = () => new FakeDevice("f1", "Pod", (d) => ({ 0x1814: { 0x2a53: (d.rsc = new Char(d)) }, 0x180f: { 0x2a19: new Char(d, [70]) } }));

test("Bluetooth treadmill: it is read, and nothing is ever written to it", async () => {
  const d = treadmill(), b = bluetooth(d), { env, s, storage, problems } = rig({ bluetooth: b }); s.setSlope({ grade: 0.05 }); s.setErg(200); s.setRider({ mass: 70 });
  const v = await env.until(s.addBluetooth("treadmill")); assert.equal(v.status, "connected"); assert.equal(v.kind, "treadmill"); assert.equal(v.can.pace, true); assert.equal(v.can.slope, false); assert.equal(v.can.erg, false); assert.deepEqual(b.asked[0].filters, [{ services: [0x1826] }]); assert.equal(storage.saved.ble.r1.kind, "treadmill");
  d.belt.notify("0C05 E803 0A0B01 1900 0E00 8C 3C00"); near(s.live.pace, 10 / 3.6); assert.equal(s.live.heart, 140); assert.equal(v.can.heart, true); assert.equal(s.live.sources.pace, v); assert.ok(Number.isNaN(s.live.speed), "pace is not wheel speed"); assert.ok(Number.isNaN(s.live.power)); assert.deepEqual(s.has, { power: false, heart: true, pace: true, trainer: false, control: false });
  for (let i = 0; i < 20; i++) { s.setErg(i % 2 ? 150 + i : null); s.setSlope({ grade: 0.01 * i }); await env.go(500); }
  d.away = true; d.drop(); assert.ok(Number.isNaN(s.live.pace)); await env.go(3000); d.away = false; await env.go(10000); assert.equal(v.status, "connected"); d.belt.notify("0000 E803"); near(s.live.pace, 10 / 3.6);
  await env.until(s.remove(v.id)); assert.equal(d.gatt.connected, false); assert.deepEqual(d.touched, ["data startNotifications", "data startNotifications"], "one for each connection"); assert.deepEqual([...new Set(d.looked)], [0x1826, 0x2acd]); assert.deepEqual(problems, []);
});
test("a treadmill in several messages: the part without speed leaves speed alone", async () => { const d = treadmill(), { env, s } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("treadmill")); d.belt.notify("0000 E803"); d.belt.notify("0505 0A0B01 8C 3C00"); near(s.live.pace, 10 / 3.6); assert.equal(s.live.heart, 140); d.belt.notify("0000 0000"); assert.equal(s.live.pace, 0); });
test("a machine without treadmill data, and one without the service, say so plainly", async () => { for (const d of [treadmill({ data: false }), strap()]) { const { env, s } = rig({ bluetooth: bluetooth(d) }); await assert.rejects(env.until(s.addBluetooth("treadmill")), /has no treadmill data\. Choose it as another kind/); assert.equal(d.connects, 1); assert.deepEqual(s.devices, []); } });
test("a treadmill first added as a trainer becomes a treadmill when asked", async () => {
  const d = treadmill(), { env, s } = rig({ bluetooth: Object.assign(bluetooth(d), { granted: [d] }), storage: store({ ble: { r1: { kind: "trainer", name: "Belt 1" } }, ant: {} }) }); d.away = true; await env.go(100); assert.equal(s.devices[0].kind, "trainer"); d.away = false;
  const v = await env.until(s.addBluetooth("treadmill")); assert.equal(v.kind, "treadmill"); assert.equal(s.devices.length, 1); s.setSlope({ grade: 0.05 }); await env.go(3000); assert.deepEqual(d.touched, ["data startNotifications"]);
});
test("a treadmill picked as a smart trainer is refused, and gets no command", async () => { const d = treadmill(), { env, s } = rig({ bluetooth: bluetooth(d) }); s.setSlope({ grade: 0.05 }); await assert.rejects(env.until(s.addBluetooth("trainer")), /has no indoor bike data/); await env.go(5000); assert.ok(!d.touched.some((t) => /write/i.test(t.replace("data ", ""))), String(d.touched)); assert.deepEqual(s.devices, []); });
test("footpod: speed, steps of both feet, battery, and the belt is believed first", async () => {
  const f = pod(), t = treadmill(), { env, s } = rig({ bluetooth: bluetooth(f, t) }); const v = await env.until(s.addBluetooth("footpod")); assert.equal(v.battery, 70); assert.deepEqual([v.can.pace, v.can.steps, v.can.speed], [true, true, false]); f.rsc.notify("04 C702 54"); near(s.live.pace, 711 / 256); assert.equal(s.live.steps, 168); assert.ok(Number.isNaN(s.live.cadence), "steps are not pedal turns");
  await env.until(s.addBluetooth("treadmill")); f.rsc.notify("04 0003 54"); t.belt.notify("0000 E803"); near(s.live.pace, 10 / 3.6); assert.equal(s.live.sources.pace.name, "Belt 1"); assert.equal(s.live.sources.steps.name, "Pod");
  await env.go(2000); f.rsc.notify("04 0003 54"); await env.go(1500); near(s.live.pace, 3, 1e-9); assert.equal(s.live.sources.pace.name, "Pod", "the pod takes over when the belt goes quiet");
});
test("pace and steps that stop coming fall back to NaN, and the app hears of it", async () => {
  const f = pod(), { env, s } = rig({ bluetooth: bluetooth(f) }); await env.until(s.addBluetooth("footpod")); assert.equal(s.has.pace, false); f.rsc.notify("04 C702 54"); let last; s.on("data", (l) => (last = [l.pace, l.steps])); await env.go(2900); assert.equal(s.live.steps, 168); assert.equal(s.has.pace, true);
  await env.go(400); assert.deepEqual(last, [NaN, NaN]); assert.ok(Number.isNaN(s.live.pace)); assert.ok(Number.isNaN(s.live.steps)); assert.equal(s.has.pace, false); assert.equal(s.devices[0].status, "connected");
});
test("a bike trainer's speed never becomes a runner's", async () => { const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) }); await env.until(s.addBluetooth("trainer")); d.bike.notify("4400 B80B B400 FA00"); near(s.live.speed, 30 / 3.6); assert.ok(Number.isNaN(s.live.pace)); assert.equal(s.has.pace, false); });

// ================================================================= a pretend ANT stick
/** Behaves like the USB stick: answers set-up messages, reports events, passes on what sensors send. */
class FakeStick {
  constructor({ claim = true, deaf = false, low = true } = {}) { Object.assign(this, { vendorId: 0x0fcf, productId: 0x1008, opened: false, configuration: null, claimable: claim, deaf, low, ch: {}, log: [], acks: [], inbox: [], waiting: null, ackFails: 0, resets: 0 }); }
  async open() { this.opened = true; } async close() { this.opened = false; this.waiting?.no(Error("The device was closed.")); this.waiting = null; }
  async selectConfiguration() { this.configuration = { interfaces: [{ interfaceNumber: 0, alternate: { endpoints: [{ type: "bulk", direction: "in", endpointNumber: 1, packetSize: 64 }, { type: "bulk", direction: "out", endpointNumber: 1, packetSize: 64 }] } }] }; }
  async claimInterface() { if (!this.claimable) throw Error("Unable to claim interface."); }
  transferIn() { if (this.inbox.length) return Promise.resolve({ status: "ok", data: dv(this.inbox.shift()) }); return new Promise((ok, no) => { this.waiting = { ok, no }; }); }
  say(id, data) { if (this.waiting) { const w = this.waiting; this.waiting = null; w.ok({ status: "ok", data: dv(P.frame(id, data)) }); } else this.inbox.push(P.frame(id, data)); }
  async transferOut(ep, bytes) {
    const b = [...bytes]; assert.equal(b.reduce((x, y) => x ^ y), 0, "checksum"); assert.equal(b[0], 0xa4); const id = b[2], d = b.slice(3, -1), n = d[0], c = (this.ch[n] ??= {}); this.log.push([id, ...d]); if (this.deaf) return;
    const ok = (code = 0) => this.say(0x40, [n, id, code]);
    if (id === 0x4a) { this.resets++; this.ch = {}; return this.say(0x6f, [0x20]); }
    if (id === 0x4d) return this.say(0x51, [n, c.found & 255, c.found >> 8, c.type, 5]);
    if (id === 0x4f) { this.acks.push(d.slice(1)); return void setImmediate(() => this.say(0x40, [n, 1, this.ackFails-- > 0 ? 6 : 5])); }
    if (id === 0x63 && !this.low) return ok(0x28);
    if (id === 0x42) c.assigned = true; if (id === 0x51) { c.id = d[1] | (d[2] << 8); c.type = d[3]; } if (id === 0x43) c.period = d[1] | (d[2] << 8); if (id === 0x45) c.rf = d[1]; if (id === 0x4b) c.open = (c.open ?? 0) + 1;
    ok(); if (id === 0x4c) this.say(0x40, [n, 1, 7]);
  }
  chan(type) { return +Object.keys(this.ch).find((n) => this.ch[n].type === type); }
  /** A sensor of this type is heard. */
  air(type, bytes, number = 4321) { const n = this.chan(type); this.ch[n].found = number; this.say(0x4e, [n, ...(typeof bytes === "string" ? hex(bytes) : bytes)]); }
  event(type, code) { this.say(0x40, [this.chan(type), 1, code]); }
}
const usb = (stick, granted = false) => Object.assign(new Emitter(), { granted: granted ? [stick] : [], prompts: 0, async requestDevice() { this.prompts++; if (!stick) throw Object.assign(Error("No device selected."), { name: "NotFoundError" }); this.granted = [stick]; return stick; }, async getDevices() { return this.granted; } });
const antRig = async (o = {}, r = {}) => { const stick = new FakeStick(o), u = usb(stick), x = rig({ usb: u, ...r }); const views = await x.env.until(x.s.addAnt()); return { ...x, stick, u, views }; };
const fe = (n, w = 200, rpm = 90, bits = 0) => [0x19, n & 255, rpm, 0, 0, w & 255, (w >> 8) | bits, 0x30], hr = (n, bpm = 140) => [0, 255, 255, 255, (n * 440) & 255, ((n * 440) >> 8) & 255, n & 255, bpm];
const tracks = (k) => k.acks.filter((a) => a[0] === 0x33).map((a) => Math.round(((a[5] | (a[6] << 8)) - 20000)) / 10000);

test("ANT+ requires a session key before USB access and never saves it", async () => {
  const stick = new FakeStick(), u = usb(stick, true);
  const { env, s, storage } = rig({ usb: u, antKey: null, storage: store({ ant: { trainer: 555 } }) });
  await env.go(3000);
  assert.equal(stick.opened, false);
  await assert.rejects(s.addAnt(), /network key/);
  await assert.rejects(s.addAnt({ key: "not hex" }), /hexadecimal/);
  assert.equal(u.prompts, 0);
  await env.until(s.addAnt({ key: testKey }));
  assert.deepEqual(stick.log[1], [0x46, 0, ...hex(testKey)]);
  s.remember();
  assert.deepEqual(Object.keys(storage.saved).sort(), ["ant","ble","calibration"]);
  assert.equal(JSON.stringify(storage.saved).includes(testKey), false);
});

test("ANT+ set-up: reset, key, three channels with the right settings, low-priority search", async () => {
  const { stick, views, s } = await antRig(); assert.equal(stick.resets, 1); assert.deepEqual(stick.log[1], [0x46, 0, ...hex(testKey)]); assert.deepEqual(Object.values(stick.ch).filter((c) => c.type).map((c) => [c.type, c.id, c.period, c.rf, c.open]), [[120, 0, 8070, 57, 1], [17, 0, 8192, 57, 1], [11, 0, 8182, 57, 1]]);
  assert.ok(stick.log.some((m) => m[0] === 0x44 && m[2] === 0)); assert.ok(stick.log.some((m) => m[0] === 0x63 && m[2] === 12)); assert.deepEqual(views.map((v) => [v.kind, v.status, v.via]), [["heart", "searching", "ant"], ["trainer", "searching", "ant"], ["power", "searching", "ant"]]); assert.equal(s.has.trainer, false);
});
test("a stick without low-priority search falls back to the ordinary one", async () => { const { stick } = await antRig({ low: false }); assert.ok(stick.log.some((m) => m[0] === 0x44 && m[2] === 12)); assert.equal(stick.ch[0].open, 1); });
test("ANT+ strap: found, named, remembered; the same beat again is not a new reading", async () => {
  const { env, s, stick, storage } = await antRig(); stick.air(120, hr(1), 9876); await env.go(50); stick.air(120, hr(2), 9876); await env.go(50); const v = s.devices[0]; assert.equal(v.status, "connected"); assert.equal(v.name, "ANT+ heart rate 9876"); assert.equal(storage.saved.ant.heart, 9876); assert.equal(s.live.heart, 140); near(s.live.rr, (440 * 1000) / 1024);
  for (let i = 0; i < 16; i++) { stick.air(120, hr(2), 9876); await env.go(250); } assert.ok(Number.isNaN(s.live.heart)); assert.equal(v.status, "connected");
});
test("ANT+ trainer: readings, capabilities, slope, target power, and a check that it obeyed", async () => {
  const { env, s, stick } = await antRig(); stick.air(17, fe(1, 300)); await env.go(50); stick.air(17, "10 19 28 64 A020 FF 34"); await env.go(300); assert.equal(s.live.power, 300); assert.equal(s.live.cadence, 90); near(s.live.speed, 8.352); assert.deepEqual(stick.acks[0], [...P.encodeRequestPage(0x36)]);
  stick.air(17, "36 FFFFFFFF E803 07"); s.setSlope({ grade: 0.08 }); await env.go(1200); assert.deepEqual(tracks(stick), [0.08]); assert.deepEqual(stick.acks.at(-1), [...P.encodeRequestPage(0x47)]); stick.air(17, "47 33 01 00 FFFF4051"); s.setSlope({ grade: 0.1 }); await env.go(1200); assert.deepEqual(stick.acks.at(-1), [...P.encodeFecTrack({ grade: 0.1 })]);
  s.setErg(220); await env.go(1200); assert.ok(stick.acks.some((a) => String(a) === String([...P.encodeFecPower(220)]))); assert.ok(!stick.acks.some((a) => a[0] === 0x32), "no wind, no wind page"); s.setErg(null); s.setSlope({ grade: 0.1, wind: 4 }); await env.go(1200); assert.ok(stick.acks.some((a) => a[0] === 0x32 && a[6] === 141));
});
test("ANT+ trainer that cannot simulate a slope", async () => { const { env, s, stick } = await antRig(); stick.air(17, fe(1)); await env.go(50); stick.air(17, "36 FFFFFFFF E803 03"); await env.go(50); s.setSlope({ grade: 0.08 }); await env.go(1500); assert.deepEqual(tracks(stick), []); assert.equal(s.devices[1].can.slope, false); assert.equal(s.devices[1].can.erg, true); });
test("ANT+ command lost on air is sent again", async () => { const { env, s, stick } = await antRig(); stick.air(17, fe(1)); await env.go(600); stick.ackFails = 2; s.setSlope({ grade: 0.05 }); await env.go(1500); assert.deepEqual(tracks(stick), [0.05, 0.05, 0.05]); });
test("ANT+ trainer that asks for the rider's weight gets it", async () => { const { env, s, stick } = await antRig(); s.setRider({ mass: 82, bike: 8 }); stick.air(17, fe(1, 200, 90, 0x40)); await env.go(1000); assert.ok(stick.acks.some((a) => String(a) === String([...P.encodeUserConfig({ mass: 82, bike: 8 })]))); });
test("legs that stop on an ANT+ trainer read as zero, not as missing", async () => { const { env, s, stick } = await antRig(); stick.air(17, fe(1)); await env.go(50); for (let i = 0; i < 20; i++) { stick.air(17, fe(1)); await env.go(250); } assert.equal(s.live.power, 0); assert.equal(s.live.cadence, 0); });
test("ANT+ power meter: real ones win, the trainer's own copy does not", async () => {
  const { env, s, stick } = await antRig(); stick.air(17, fe(1, 200), 111); await env.go(300); stick.air(11, "10 01 FF 5A 0000 D200", 222); await env.go(300); assert.equal(s.live.power, 210); assert.equal(s.live.sources.power.name, "ANT+ power meter 222");
  const b = await antRig(); b.stick.air(17, fe(1, 200), 111); await b.env.go(300); b.stick.air(11, "10 01 FF 5A 0000 D200", 111); await b.env.go(300); assert.equal(b.s.live.power, 200);
});
test("missed ANT+ power messages: the mean comes from the running total", async () => { const { env, s, stick } = await antRig(); stick.air(11, "10 FF FF 5A 00FF 6400"); await env.go(300); stick.air(11, "10 03 FF 5A 2003 6400"); await env.go(50); assert.equal(s.live.power, 100); assert.equal(s.live.power3, (100 + 1056 / 4) / 2); });
test("ANT+ signal lost, search run out, channel opened again for the same device", async () => {
  const { env, s, stick } = await antRig(); stick.air(120, hr(1), 777); await env.go(300); stick.event(120, 8); await env.go(50); assert.equal(s.devices[0].status, "lost"); assert.ok(Number.isNaN(s.live.heart)); stick.event(120, 1); stick.event(120, 7); await env.go(1000); const c = stick.ch[stick.chan(120)]; assert.equal(c.open, 2); assert.equal(c.id, 777); stick.air(120, hr(9), 777); await env.go(50); assert.equal(s.devices[0].status, "connected");
  for (let i = 0; i < 3; i++) { stick.event(11, 1); stick.event(11, 7); await env.go(1000); } assert.equal(stick.ch[stick.chan(11)].open, 4); assert.equal(s.devices[2].status, "searching");
});
test("an ANT+ treadmill, which shares the trainer channel, is sent nothing", async () => {
  for (const page of ["10 13 28 64 A020 FF 34", "13 FFFFFF FFFF FF 30"]) {
    const { env, s, stick } = await antRig(); s.setSlope({ grade: 0.05 }); s.setErg(200); for (let i = 0; i < 40; i++) { stick.air(17, page); if (i === 9) stick.air(17, "36 FFFFFFFF E803 07"); await env.go(250); }
    assert.equal(s.devices[1].status, "connected"); assert.equal(s.has.control, false); await env.until(s.remove("ant:trainer")); assert.deepEqual(stick.acks, []);
  }
});
test("slope goes to a Bluetooth trainer rather than to the same one over ANT+", async () => {
  const d = trainer(), { env, s, stick } = await antRig({}, { bluetooth: bluetooth(d) }); stick.air(17, fe(1)); await env.go(50); await env.until(s.addBluetooth("trainer")); s.setSlope({ grade: 0.06 }); await env.go(2000); assert.deepEqual(sims(d), [0.06]); assert.deepEqual(tracks(stick), []); d.away = true; d.drop(); await env.go(2000); assert.deepEqual(tracks(stick), [0.06]);
});
test("clear errors: stick in use, silent, none chosen, no WebUSB", async () => {
  await assert.rejects(antRig({ claim: false }), /in use by another program.*Garmin Express/); await assert.rejects(antRig({ deaf: true }), /does not answer/); await assert.rejects(rig({ usb: usb(null) }).s.addAnt(), (e) => e.cancelled); await assert.rejects(rig().s.addAnt(), /Use Chrome or Edge/);
  const u = usb(new FakeStick({ claim: false })), x = rig({ usb: u }); await assert.rejects(x.env.until(x.s.addAnt())); assert.deepEqual(x.s.devices, []);
});
test("unplugged and plugged in again", async () => {
  const { env, s, stick, u } = await antRig(); stick.air(120, hr(1), 777); await env.go(300); u.granted = []; stick.waiting.no(Error("The device was disconnected.")); stick.waiting = null; await env.go(5000); assert.deepEqual(s.devices.map((d) => d.status), ["lost", "lost", "lost"]); assert.ok(Number.isNaN(s.live.heart));
  const next = new FakeStick(); u.granted = [next]; u.fire("connect", { device: next }); await env.go(3000); assert.equal(next.ch[0].id, 777); next.air(120, hr(5), 777); await env.go(50); assert.equal(s.live.heart, 140);
});
test("the ANT+ stick is used again at page load, only for sensors found before", async () => { const stick = new FakeStick(), u = usb(stick, true), { env, s } = rig({ usb: u, storage: store({ ble: {}, ant: { trainer: 555 } }) }); await env.go(3000); assert.equal(u.prompts, 0); assert.deepEqual(s.devices.map((d) => d.name), ["ANT+ trainer 555"]); assert.equal(stick.ch[0].id, 555); });
test("adding again widens the search for what is still missing", async () => { const stick = new FakeStick(), u = usb(stick, true), { env, s } = rig({ usb: u, storage: store({ ble: {}, ant: { trainer: 555 } }) }); await env.go(3000); await env.until(s.addAnt({ kinds: ["trainer"] })); assert.equal(stick.ch[0].id, 0); assert.equal(s.devices.length, 1); });
test("removing ANT+ sensors one by one closes channels and then the stick", async () => { const { env, s, stick, storage } = await antRig(); stick.air(17, fe(1)); await env.go(50); s.setSlope({ grade: 0.08 }); await env.go(1500); await env.until(s.remove("ant:trainer")); assert.equal(tracks(stick).at(-1), 0); assert.equal(storage.saved.ant.trainer, undefined); assert.equal(stick.opened, true); await env.until(s.remove("ant:heart")); await env.until(s.remove("ant:power")); assert.equal(stick.opened, false); });
test("every ANT+ profile has its published channel settings", () => assert.deepEqual(Object.entries(PROFILES).map(([k, p]) => [k, p.type, p.period]), [["heart", 120, 8070], ["trainer", 17, 8192], ["power", 11, 8182], ["cadence", 122, 8102], ["speed", 123, 8118], ["both", 121, 8086]]));

// ================================================================= no hardware at all
test("simulated rider: plausible on the flat, harder uphill, coasting down, heart late, target power held", async () => {
  const { env, s } = rig(); s.addSimulated(); assert.equal(s.addSimulated().length, 2); assert.equal(s.devices.length, 2); s.setSlope({ grade: 0 }); await env.go(60000); const flat = s.live.power3, h = s.live.heart, v = s.live.speed; assert.ok(flat > 160 && flat < 210, `${flat}`); assert.ok(s.live.cadence > 80); assert.ok(v > 7 && v < 12, `${v}`); assert.deepEqual(s.has, { power: true, heart: true, pace: false, trainer: true, control: true });
  s.setSlope({ grade: 0.1 }); await env.go(8000); assert.ok(s.live.power3 > flat + 50); assert.ok(s.live.speed < 5); assert.ok(s.live.heart < h + 25); await env.go(90000); assert.ok(s.live.heart > h + 25); s.setSlope({ grade: -0.2 }); await env.go(15000); assert.equal(s.live.power, 0); s.setErg(250); await env.go(15000); near(s.live.power3, 250, 20);
  await s.close(); assert.deepEqual(s.devices, []); assert.ok(Number.isNaN(s.live.power)); assert.equal(env.jobs.size, 0, "no timers left behind");
});
test("simulated treadmill: a steady 10 km/h, next to the simulated trainer or without it", async () => {
  const { env, s } = rig(); const [v] = s.addSimulatedTreadmill(); assert.equal(s.addSimulatedTreadmill()[0], v); assert.equal(s.devices.length, 1); s.setSlope({ grade: 0.1 }); s.setErg(200); const seen = new Set();
  for (let i = 0; i < 60; i++) { await env.go(1000); near(s.live.pace * 3.6, 10, 0.2); near(s.live.steps, 168, 3); seen.add(s.live.pace); } assert.ok(seen.size > 30, "it varies a little"); assert.equal(v.kind, "treadmill"); assert.deepEqual(s.has, { power: false, heart: false, pace: true, trainer: false, control: false });
  assert.equal(s.addSimulated().length, 2); assert.equal(s.devices.length, 3); await env.go(1000); assert.equal(s.has.trainer, true); await s.close(); assert.ok(Number.isNaN(s.live.pace)); assert.equal(env.jobs.size, 0, "no timers left behind");
});
test("nothing connected: everything is safe to call", async () => { const { s, env } = rig(); s.setSlope({ grade: 0.1 }); s.setSlope(); s.setErg(100); s.setErg(null); await s.remove("nobody"); await s.ready; assert.deepEqual(s.supported, { ble: false, ant: false }); assert.deepEqual(s.devices, []); assert.ok(Number.isNaN(s.live.power)); assert.equal(s.has.control, false); await env.go(1000); });
test("listeners can be taken off", () => { const { s } = rig(); let n = 0; const f = () => n++; s.on("change", f); s.changed(); s.off("change", f); s.changed(); assert.equal(n, 1); });
test("the module loads and works in Node with no browser at all", () => { const s = new Sensors(); assert.equal(typeof s.supported.ble, "boolean"); });

test("FTMS sends smoothed draft in Cw once a second, or through grade with no wind command", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) });
  await env.until(s.addBluetooth("trainer"));
  const frames = () => d.sent.filter(bytes => bytes[0] === 0x11);
  const rider = { v: 12.5, mass: 70, bike: 8, grade: 0, cda: 0.3, crr: 0.004, trainerDraft: 0.7 };
  const air = { rho: 1.225, wind: 0, cross: 0 };
  for (let i = 0; i < 250; i++) {
    s.setSlope(roadLoad(rider, air, { feel: 0.5 }));
    rider.trainerDraft = trainerDraft(rider.trainerDraft, 0, 0.02);
    await env.go(20);
  }
  const values = frames().map(b => b[6]);
  assert.equal(values[0], 24);
  assert.ok(values.length >= 4 && values.length <= 6);
  for (let i = 1; i < values.length; i++) assert.ok(values[i] > values[i-1] && values[i] - values[i-1] <= 6);
  rider.trainerDraft = 0.7;
  s.difficulty = 0;
  s.setSlope(roadLoad(rider, air, { viaGrade: true }));
  await env.go(1200);
  near(sims(d).at(-1), -0.0131);
  assert.deepEqual(frames().at(-1).slice(1, 3), [0, 0]); assert.equal(frames().at(-1)[6], 37);
  s.setSlope(roadLoad(rider, air, { viaGrade: true, feel: 0 }));
  await env.go(1200); near(sims(d).at(-1), 0);
});

test("incline-only trainers automatically feel a draft after hill difficulty scaling", async () => {
  const d = trainer({ target: "02000000" }), { env, s } = rig({ bluetooth: bluetooth(d) });
  await env.until(s.addBluetooth("trainer"));
  s.difficulty = 0.5;
  s.setSlope({ grade: 0.06, wind: 3, factor: 0.65, aeroGrade: -0.013 });
  await env.go(1200); assert.deepEqual(d.sent.at(-1), [3, 17, 0]);
});

test("ANT+ sends page 50 when only the drafting factor changes and clears it on exit", async () => {
  const { env, s, stick } = await antRig(); stick.air(17, fe(1)); await env.go(100);
  const pages = () => stick.acks.filter(a => a[0] === 0x32).map(a => a.slice(5));
  for (const factor of [1, 0.65, 0.64, 0.98, 1, 1.06]) {
    s.setSlope({ grade: 0.02, cw: 0.44, factor }); await env.go(1200);
  }
  assert.deepEqual(pages(), [[44, 127, 100], [44, 127, 65], [44, 127, 98], [44, 127, 100], [47, 127, 100]]);
  assert.ok(tracks(stick).every(grade => grade === 0.02));
  s.setSlope({ grade: 0.02, cw: 0.44, factor: 0.65, wind: 3, viaGrade: true, aeroGrade: -0.01 }); await env.go(1200);
  assert.deepEqual(pages().at(-1), [44, 127, 100]); near(tracks(stick).at(-1), 0.01);
  await env.until(s.remove("ant:trainer")); assert.deepEqual(pages().at(-1), [51, 127, 100]);
});

test("leaving a wheel clears even the last small correction to Cw or slope", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) });
  await env.until(s.addBluetooth("trainer"));
  for (const viaGrade of [false, true]) {
    for (const factor of [0.90, 0.98, 1]) {
      s.setSlope({ grade: 0, cw: 0.44, factor, viaGrade, aeroGrade: factor === 0.90 ? -0.005 : factor < 1 ? -0.0008 : 0 });
      await env.go(1500);
    }
  }
  assert.deepEqual(sims(d), [0, 0, 0, -0.005, -0.0008, 0]);
  assert.deepEqual(d.sent.filter(b => b[0] === 0x11).map(b => b[6]), [40, 43, 44, 44, 44, 44]);
});

test("a trainer with half-percent steps holds either side of a noisy boundary", async () => {
  for (const target of ["02000000", "0C600000"]) {
    const d = trainer({ target, incline: "9CFF 9600 0500" }), { env, s } = rig({ bluetooth: bluetooth(d) });
    await env.until(s.addBluetooth("trainer"));
    const grades = () => target === "02000000" ? d.sent.filter(b => b[0] === 3).map(b => b[1] / 1000) : sims(d);
    const hold = async (grade, ms) => { s.setSlope({ grade }); await env.go(ms); };
    await hold(0.05, 1200);
    for (let i = 0; i < 6; i++) await hold(i % 2 ? 0.052 : 0.053, 1100);
    assert.deepEqual(grades(), [0.05], "noise around 5.25% does not lift the brake");
    for (let i = 0; i < 6; i++) { await hold(0.054, 400); await hold(0.0525, 200); }
    assert.deepEqual(grades(), [0.05], "even repeated brief excursions cancel");
    await hold(0.054, 1100);
    for (let i = 0; i < 6; i++) await hold(i % 2 ? 0.052 : 0.053, 1100);
    assert.deepEqual(grades(), [0.05, 0.055], "the same noise cannot undo the step");
    await hold(0.051, 1100);
    assert.deepEqual(grades(), [0.05, 0.055, 0.05]);
    await hold(0.08, 1100);
    assert.equal(grades().at(-1), 0.08);
  }
});

test("a changing hill cannot toggle a borderline draft or wind in the same FTMS packet", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) });
  await env.until(s.addBluetooth("trainer"));
  s.setSlope({ grade: 0.01, cw: 0.44, factor: 0.75, wind: 2 });
  await env.go(1100);
  for (let i = 0; i < 8; i++) {
    s.setSlope({ grade: 0.02 + i / 100, cw: 0.44, factor: i % 2 ? 0.76 : 0.764, wind: i % 2 ? 1.88 : 2.12 });
    await env.go(1100);
  }
  const packets = d.sent.filter(b => b[0] === 0x11);
  assert.equal(packets.length, 9);
  for (const b of packets) { assert.equal(b[6], 33); assert.deepEqual(b.slice(1, 3), [208, 7]); }
});

test("a brief ANT+ draft change across the threshold does not toggle page 50", async () => {
  const { env, s, stick } = await antRig(); stick.air(17, fe(1)); await env.go(100);
  const factors = () => stick.acks.filter(a => a[0] === 0x32).map(a => a[7]);
  s.setSlope({ grade: 0, factor: 0.8 }); await env.go(1200);
  for (let i = 0; i < 10; i++) {
    s.setSlope({ grade: 0, factor: 0.761 }); await env.go(400);
    s.setSlope({ grade: 0, factor: 0.78 }); await env.go(100);
  }
  assert.deepEqual(factors(), [80]);
  s.setSlope({ grade: 0, factor: 0.761 }); await env.go(1000);
  assert.deepEqual(factors(), [80, 76]);
});

test("missing or invalid incline increments still suppress noise without rounding to a guessed step", async () => {
  for (const incline of [undefined, "9CFF 9600 0000", "9CFF 9600 FFFF", "9CFF"]) {
    const d = trainer({ incline }), { env, s } = rig({ bluetooth: bluetooth(d) });
    await env.until(s.addBluetooth("trainer"));
    const hold = async (grade, ms = 1200) => { s.setSlope({ grade }); await env.go(ms); };
    await hold(0.0500);
    for (let i = 0; i < 6; i++) await hold(i % 2 ? 0.052 : 0.053);
    await hold(0.054, 400); await hold(0.0525);
    assert.deepEqual(sims(d), [0.05]);
    await hold(0.0542);
    for (let i = 0; i < 6; i++) await hold(i % 2 ? 0.052 : 0.053);
    await hold(0.05);
    assert.deepEqual(sims(d), [0.05, 0.0542, 0.05]);
  }
});

test("unreported steps across ANT+, incline-only Bluetooth and the simulator keep a steady folded grade", async () => {
  const ant = await antRig(); ant.stick.air(17, fe(1)); await ant.env.go(100);
  const d = trainer({ target: "02000000" }), ble = rig({ bluetooth: bluetooth(d) });
  await ble.env.until(ble.s.addBluetooth("trainer"));
  const sim = rig(); sim.s.addSimulated();
  for (const { s, env } of [ant, ble, sim]) {
    const hold = async grade => {
      s.setSlope({ grade: 0.06, viaGrade: true, aeroGrade: grade - 0.06, factor: 0.7 });
      await env.go(1200);
    };
    await hold(0.052);
    for (let i = 0; i < 6; i++) {
      await hold(i % 2 ? 0.051 : 0.053);
      near(s.list.find(x => x.view.kind === "trainer").sent.grade, 0.052);
    }
    await hold(0.048);
    s.setSlope({ grade: 0.002 }); await env.go(1200);
    s.setSlope({ grade: 0 }); await env.go(1500);
    const device = s.list.find(x => x.view.kind === "trainer");
    assert.equal(device.sent.grade, 0, device.view.via);
  }
  assert.deepEqual(tracks(ant.stick), [0.052, 0.048, 0.002, 0]);
  assert.deepEqual(d.sent.filter(b => b[0] === 3).map(b => b[1]), [52, 48, 2, 0]);
});

test("Quick uses real acknowledgements and fresh readings, then returns flat before saving", async () => {
  const d = trainer(), { env, s, storage } = rig({ bluetooth: bluetooth(d) });
  await env.until(s.addBluetooth("trainer"));
  const [device] = s.trainers;
  s.difficulty = 0;
  const trial = s.startTest(device);
  assert.throws(() => s.startTest(device));
  for (let i = 0; i < 150; i++) {
    const w = device.sent?.grade >= 0.005 ? 212 : 200;
    d.bike.notify([68, 0, 184, 11, 180, 0, w, 0]);
    await env.go(250);
  }
  assert.deepEqual(sims(d), [0, 0.0025, 0.005, 0.01, 0.015, 0]);
  assert.equal(trial.done, true);
  assert.deepEqual(trial.result, { step: 0.005, method: "power" });
  near(trial.rows[0].rollout, 30 / 3.6 * 60 / 90);
  assert.equal(s.profiles(device).active, undefined);
  s.selectProfile(device, "", trial.result);
  assert.equal(s.profiles(device).active.step, 0.005);
  const next = rig({ storage, bluetooth: bluetooth(trainer()) });
  await next.env.until(next.s.addBluetooth("trainer"));
  assert.equal(next.s.profiles(next.s.trainers[0]).active.step, 0.005);
});

test("Pro records a rider-marked gear profile, applies it only to that trainer and supports reset", async () => {
  const { env, s } = rig(); s.addSimulated();
  const [d] = s.trainers;
  await env.go(20000);
  const trial = s.startTest(d, "50 × 17");
  assert.equal(trial.levels.length, 16);
  trial.mark(); assert.equal(trial.done, false);
  await env.go(9500); trial.mark(); await env.go(1500);
  assert.deepEqual(trial.result, { step: 0.001, method: "felt" });
  near(d.grade, 0);
  s.selectProfile(d, trial.gear, trial.result);
  s.selectProfile(d, "34 × 22", { step: 0.01, method: "power" });
  assert.equal(s.profiles(d).entries.length, 2);
  assert.equal(s.profiles({ view: { id: "ble:elsewhere" } }).entries.length, 0);
  s.setSlope({ grade: 0.005 }); await env.go(2100); near(d.grade, 0);
  s.selectProfile(d, trial.gear);
  await env.go(1500); near(d.grade, 0.005);
  s.selectProfile(d, "auto"); assert.equal(s.profiles(d).active, undefined);
  s.selectProfile(d, null); assert.equal(s.profiles(d).entries.length, 0);
});

test("calibration respects reported steps, stops on stale readings and never resumes after a disconnect", async () => {
  const d = trainer({ incline: "9CFF 9600 0500" }), { env, s } = rig({ bluetooth: bluetooth(d) });
  await env.until(s.addBluetooth("trainer"));
  const [device] = s.trainers, trial = s.startTest(device, "34 × 19");
  assert.deepEqual(trial.levels, [0, 0.005, 0.01, 0.015]);
  for (let i = 0; i < 9; i++) { d.bike.notify("4400 B80B B400 FA00"); await env.go(1000); }
  assert.equal(sims(d).at(-1), 0.005);
  await env.go(5000);
  assert.match(trial.error, /readings/); assert.equal(trial.result, undefined);
  assert.equal(sims(d).at(-1), 0);
  const again = s.startTest(device);
  for (let i = 0; i < 9; i++) { d.bike.notify("4400 B80B B400 FA00"); await env.go(1000); }
  d.drop(); await env.go(6000);
  assert.ok(again.error); assert.equal(s.test, null);
  assert.equal(sims(d).at(-1), 0);
});

test("calibration rejects a non-trainer, target power and a failed command", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) });
  s.addSimulatedTreadmill();
  assert.throws(() => s.startTest(s.list[0]));
  await env.until(s.addBluetooth("trainer"));
  const [device] = s.trainers;
  s.setErg(180); await env.go(1100);
  assert.throws(() => s.startTest(device));
  s.setErg(null); await env.go(1500);
  const trial = s.startTest(device);
  for (let i = 0; i < 9; i++) {
    if (i === 5) d.refuse = 4;
    d.bike.notify("4400 B80B B400 FA00"); await env.go(1000);
  }
  d.refuse = 0; await env.go(5000);
  assert.ok(trial.error); assert.equal(sims(d).at(-1), 0);
  assert.equal(sims(d).filter(g => g > 0).length, 1);
});

test("Pro estimates repeated transitions from reported Bluetooth resistance levels, independently of power", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) });
  await env.until(s.addBluetooth("trainer"));
  const [device] = s.trainers, t = s.startTest(device, "50 × 17");
  for (let i = 0; i < 440 && !t.done; i++) {
    const level = 17 + 3 * Math.round((device.sent?.grade ?? 0) / 0.005);
    d.bike.notify([100, 0, 184, 11, 180, 0, level, 0, 200, 0]);
    await env.go(250);
  }
  await env.go(1300);
  assert.deepEqual(t.result, { step: 0.005, method: "spacing" });
  assert.equal(t.rows[0].level, 17);
  assert.equal(t.rows.at(-1).level, 26);
  assert.equal(sims(d).at(-1), 0);
});

test("ANT+ calibrates by trainer number, without borrowing readings from other devices", async () => {
  const { env, s, stick } = await antRig();
  stick.air(17, fe(1), 1234); await env.go(300);
  const [d] = s.trainers, t = s.startTest(d);
  for (let i = 0; i < 160 && !t.done; i++) {
    const level = d.sent?.grade >= 0.005 ? 10 : 6;
    stick.air(17, fe(i + 2), 1234);
    stick.air(17, [0x11, 0, 0, 0, 0, 0, level, 0x30], 1234);
    await env.go(250);
  }
  await env.go(1500);
  assert.deepEqual(t.result, { step: 0.005, method: "level" });
  s.selectProfile(d, "", t.result);
  assert.equal(s.profiles(d).active.step, 0.005);
  assert.equal(s.profiles({ view: d.view, number: 4567 }).active, undefined);
  assert.equal(tracks(stick).at(-1), 0);
});

test("Bluetooth taking over mid-calibration flattens both links before normal riding", async () => {
  const ble = trainer(), { env, s, stick } = await antRig({}, { bluetooth: bluetooth(ble) });
  stick.air(17, fe(1)); await env.go(300);
  const [ant] = s.trainers, trial = s.startTest(ant);
  for (let i = 0; i < 30; i++) {
    stick.air(17, fe(i + 2)); await env.go(250);
  }
  assert.deepEqual(tracks(stick), [0, 0.0025]);
  await env.until(s.addBluetooth("trainer"));
  await env.go(2500);
  assert.match(trial.error, /control changed/);
  assert.equal(ant.flatten, false);
  assert.deepEqual(tracks(stick), [0, 0.0025, 0]);
  assert.deepEqual(sims(ble), [0]);
  s.setSlope({ grade: 0.06 });
  await env.go(2000);
  assert.deepEqual(sims(ble), [0, 0.06]);
  assert.deepEqual(tracks(stick), [0, 0.0025, 0]);
});

test("cadence drift and single power spikes do not create a saved calibration", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) });
  await env.until(s.addBluetooth("trainer"));
  const [device] = s.trainers, t = s.startTest(device);
  for (let i = 0; i < 140; i++) {
    const grade = device.sent?.grade ?? 0;
    d.bike.notify([68, 0, 184, 11, grade >= 0.01 ? 204 : 170, 0, grade >= 0.005 ? 235 : 185, 0]);
    await env.go(250);
  }
  assert.equal(t.done, true); assert.equal(t.result, null);
  assert.equal(s.profiles(device).active, undefined);
});

test("a trainer that withdraws slope support during calibration still accepts ERG without slope retries", async () => {
  const d = trainer(), { env, s } = rig({ bluetooth: bluetooth(d) });
  await env.until(s.addBluetooth("trainer"));
  d.refuse = 2;
  const t = s.startTest(s.trainers[0]);
  await env.go(5000);
  assert.ok(t.error);
  d.refuse = 0; s.setErg(175); await env.go(3000);
  assert.deepEqual(sims(d), [0]);
  assert.equal(s.list[0].sent.erg, 175);
});

test("ANT+ rejection after an earlier success stops the ramp and requests flat", async () => {
  const { env, s, stick } = await antRig();
  stick.air(17, fe(1)); await env.go(300);
  const t = s.startTest(s.trainers[0]);
  for (let i = 0; i < 8; i++) {
    stick.air(17, fe(i + 2)); await env.go(1000);
    if (!i) stick.air(17, "47 33 01 00 FFFF4051");
  }
  assert.ok(tracks(stick).at(-1) > 0);
  stick.air(17, "47 33 02 03 FFFF4051"); await env.go(2000);
  assert.match(t.error, /rejected/);
  assert.equal(tracks(stick).at(-1), 0);
});

test("a coarse calibrated threshold cannot hold a residual climb on a flat road", async () => {
  const d = trainer({ incline: "9CFF 9600 0100" }), { env, s } = rig({ bluetooth: bluetooth(d) });
  await env.until(s.addBluetooth("trainer"));
  s.selectProfile(s.trainers[0], "", { step: 0.01, method: "felt" });
  s.setSlope({ grade: 0.004 }); await env.go(1500);
  s.setSlope({ grade: 0 }); await env.go(500);
  assert.deepEqual(sims(d), [0.004]);
  await env.go(1000);
  assert.deepEqual(sims(d), [0.004, 0]);
});
