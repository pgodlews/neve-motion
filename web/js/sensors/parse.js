// Bytes to numbers and back, for Bluetooth and ANT+ cycling devices, treadmills and footpods. No browser calls here, so Node can test it.
// Everything leaves in plain units: watts, turns a minute, metres a second, beats a minute, gradient as a fraction.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lo = (v) => v & 0xff, hi = (v) => (v >> 8) & 0xff;
export const WHEEL = 2.105;                                       // metres in one turn of a 700x25 wheel, as in rider.js
const view = (b) => (b instanceof DataView ? b : ArrayBuffer.isView(b) ? new DataView(b.buffer, b.byteOffset, b.byteLength) : new DataView(Uint8Array.from(b).buffer));

/** Reads little-endian fields in order. A field that is not all there reads as undefined, and so does everything after it. */
class Reader {
  constructor(b) { this.v = view(b); this.i = 0; }
  take(n, f) { if (this.i + n > this.v.byteLength) { this.i = Infinity; return undefined; } const x = f(this.i); this.i += n; return x; }
  u8() { return this.take(1, (i) => this.v.getUint8(i)); }
  u16() { return this.take(2, (i) => this.v.getUint16(i, true)); }
  s16() { return this.take(2, (i) => this.v.getInt16(i, true)); }
  u24() { return this.take(3, (i) => this.v.getUint16(i, true) | (this.v.getUint8(i + 2) << 16)); }
  u32() { return this.take(4, (i) => this.v.getUint32(i, true)); }
}
const times = (v, k) => (v === undefined ? undefined : v * k);

// --- Bluetooth: Fitness Machine (0x1826) ---------------------------------------------------
/** Indoor Bike Data, 0x2AD2. Bit 0 is upside down: speed is there when it is 0. A trainer may split its fields over several messages. */
export function parseIndoorBike(b) {
  const r = new Reader(b), f = r.u16() ?? 1, on = (bit) => f & (1 << bit), o = {};
  if (!on(0)) o.speed = times(r.u16(), 0.01 / 3.6);
  if (on(1)) o.avgSpeed = times(r.u16(), 0.01 / 3.6);
  if (on(2)) o.cadence = times(r.u16(), 0.5);
  if (on(3)) o.avgCadence = times(r.u16(), 0.5);
  if (on(4)) o.distance = r.u24();
  if (on(5)) o.resistance = r.s16();
  if (on(6)) o.power = r.s16();
  if (on(7)) o.avgPower = r.s16();
  if (on(8)) { o.energy = r.u16(); o.energyHour = r.u16(); o.energyMinute = r.u8(); }
  if (on(9)) o.heart = r.u8() || undefined;                       // 0 means no strap, not a stopped heart
  if (on(10)) o.met = times(r.u8(), 0.1);
  if (on(11)) o.elapsed = r.u16();
  if (on(12)) o.remaining = r.u16();
  return o;
}
// Bytes behind each flag bit of Treadmill Data, from bit 0. Pace is two bytes in the specification as it stands now.
const BELT = [2, 2, 3, 4, 4, 2, 2, 5, 1, 1, 2, 2, 4];
/** Treadmill Data, 0x2ACD. Bit 0 is upside down here too. Only what a runner needs comes out; the rest is stepped over.
 *  Other programs read pace as one byte, so some machines may send it so. The length of the whole message tells which it is, and matters only for what comes after pace. */
export function parseTreadmill(b) {
  const r = new Reader(b), f = r.u16() ?? 1, on = (bit) => f & (1 << bit), o = {};
  const paces = !!on(5) + !!on(6), full = BELT.reduce((n, w, bit) => n + (!on(bit) === !bit ? w : 0), 2), pace = () => (paces && r.v.byteLength === full - paces ? r.u8() : r.u16());
  if (!on(0)) o.speed = times(r.u16(), 0.01 / 3.6);
  if (on(1)) o.avgSpeed = times(r.u16(), 0.01 / 3.6);
  if (on(2)) o.distance = r.u24();
  if (on(3)) { o.incline = times(r.s16(), 0.001); r.s16(); }      // then the ramp angle
  if (on(4)) { r.u16(); r.u16(); }                                // metres climbed and descended
  if (on(5)) pace();
  if (on(6)) pace();
  if (on(7)) { r.u16(); r.u16(); r.u8(); }                        // energy: total, an hour, a minute
  if (on(8)) o.heart = r.u8() || undefined;                       // 0 means no strap
  if (on(9)) r.u8();                                              // metabolic equivalent
  if (on(10)) o.elapsed = r.u16();
  return o;                                                       // time left, force on the belt and power are not read
}
/** Fitness Machine Feature, 0x2ACC: what it measures, then what can be set. */
export function parseFeatures(b) {
  const r = new Reader(b), m = r.u32(), t = r.u32(); if (t === undefined) return null;
  const on = (v, bit) => !!((v >>> bit) & 1);
  return { cadence: on(m, 1), heart: on(m, 10), power: on(m, 14), setIncline: on(t, 1), setResistance: on(t, 2), setPower: on(t, 3), simulation: on(t, 13) };
}
/** Supported ranges: { min, max, step }, or null when the answer is short or makes no sense (this happens on real trainers). */
export function parseRange(b, k = 1) {
  const r = new Reader(b), min = r.s16(), max = r.s16(), step = r.u16();
  return step === undefined || !(max > min) ? null : { min: min * k, max: max * k, step: step * k };
}
export const parseInclineRange = (b) => parseRange(b, 0.001);     // 0x2AD5, tenths of a percent
export const parsePowerRange = (b) => parseRange(b, 1);           // 0x2AD8, watts

export const FTMS = { control: 0x00, reset: 0x01, incline: 0x03, power: 0x05, start: 0x07, stop: 0x08, simulate: 0x11, reply: 0x80 };
export const RESULT = { 1: "done", 2: "not supported", 3: "bad value", 4: "failed", 5: "control not permitted" };
export const encodeControl = () => Uint8Array.of(FTMS.control);
export const encodeReset = () => Uint8Array.of(FTMS.reset);
export const encodeStart = () => Uint8Array.of(FTMS.start);
export function encodeTargetPower(w) { const v = clamp(Math.round(w), 0, 32767); return Uint8Array.of(FTMS.power, lo(v), hi(v)); }
export function encodeTargetIncline(grade) { const v = clamp(Math.round(grade * 1000), -32768, 32767); return Uint8Array.of(FTMS.incline, lo(v), hi(v)); }
/** Set Indoor Bike Simulation Parameters. wind in m/s, a headwind is positive; grade 0.08 = 8%; cw = rho x CdA, kg/m (the trainer halves it: force = cw / 2 x air speed squared, as ANT+ FE-C states it). */
export function encodeSimulation({ grade = 0, crr = 0.004, wind = 0, cw = 0.51 } = {}) {
  const w = clamp(Math.round(wind * 1000), -32768, 32767), g = clamp(Math.round(grade * 10000), -32768, 32767);
  return Uint8Array.of(FTMS.simulate, lo(w), hi(w), lo(g), hi(g), clamp(Math.round(crr * 10000), 0, 255), clamp(Math.round(cw * 100), 0, 255));
}
/** The indication that answers every control point write. */
export function parseControlReply(b) { const r = new Reader(b); if (r.u8() !== FTMS.reply) return null; const op = r.u8(), result = r.u8(); return result === undefined ? null : { op, result, ok: result === 1, text: RESULT[result] ?? `code ${result}` }; }
/** Fitness Machine Status, 0x2ADA. Only the parts that matter here. */
export function parseMachineStatus(b) {
  const r = new Reader(b), code = r.u8(), o = { code, event: { 1: "reset", 2: "stopped", 3: "safety stop", 4: "started", 6: "incline", 7: "resistance", 8: "power", 0x12: "simulation", 0xff: "control lost" }[code] ?? "other" };
  if (code === 8) o.power = r.s16();
  if (code === 0x12) { o.wind = times(r.s16(), 0.001); o.grade = times(r.s16(), 0.0001); o.crr = times(r.u8(), 0.0001); o.cw = times(r.u8(), 0.01); }
  return o;
}

// --- Bluetooth: power, cadence, heart --------------------------------------------------------
/** Cycling Power Measurement, 0x2A63. Turn counters come out raw; Turns makes a rate of them. */
export function parseCyclingPower(b) {
  const r = new Reader(b), f = r.u16(), o = { power: r.s16() }, on = (bit) => f & (1 << bit);
  if (on(0)) o.balance = times(r.u8(), 0.5);
  if (on(2)) o.torque = times(r.u16(), 1 / 32);
  if (on(4)) o.wheel = { turns: r.u32(), time: r.u16(), hz: 2048 };    // twice as fine as the same field of 0x2A5B
  if (on(5)) o.crank = { turns: r.u16(), time: r.u16(), hz: 1024 };
  if (o.wheel?.time === undefined) delete o.wheel; if (o.crank?.time === undefined) delete o.crank;
  return o;
}
/** CSC Measurement, 0x2A5B. */
export function parseSpeedCadence(b) {
  const r = new Reader(b), f = r.u8(), o = {};
  if (f & 1) o.wheel = { turns: r.u32(), time: r.u16(), hz: 1024 };
  if (f & 2) o.crank = { turns: r.u16(), time: r.u16(), hz: 1024 };
  if (o.wheel?.time === undefined) delete o.wheel; if (o.crank?.time === undefined) delete o.crank;
  return o;
}
/** Running Speed and Cadence Measurement, 0x2A53. steps: both feet, a minute.
 *  The specification counts how often "the foot with the sensor" lands, so one foot, and the number is doubled here.
 *  Some devices send both feet all the same. No one foot lands more than 120 times a minute, so a higher number is taken as both already. */
export function parseRunning(b) {
  const r = new Reader(b), f = r.u8() ?? 0, o = { speed: times(r.u16(), 1 / 256) }, n = r.u8();
  o.steps = times(n, n > 120 ? 1 : 2);
  if (f & 1) o.stride = times(r.u16(), 0.01);                     // metres, from one landing of a foot to the next of the same foot
  if (f & 2) o.distance = times(r.u32(), 0.1);
  o.running = !!(f & 4); return o;                                // false also when the sensor cannot tell
}
/** Heart Rate Measurement, 0x2A37. rr: beat-to-beat times in ms. contact: null when the strap cannot tell. */
export function parseHeartRate(b) {
  const r = new Reader(b), f = r.u8() ?? 0, o = { heart: (f & 1 ? r.u16() : r.u8()) || undefined, contact: f & 4 ? !!(f & 2) : null, rr: [] };
  if (f & 8) o.energy = r.u16();                                  // kilojoules
  if (f & 16) for (let v; (v = r.u16()) !== undefined; ) o.rr.push((v * 1000) / 1024);
  return o;
}

/** Turns a minute from a rolling count of turns and the time of the last one. Counts and times wrap round.
 *  A sensor repeats its last event while nothing turns, so a repeat holds the rate for `hold` ms and then means zero. */
export class Turns {
  constructor(bits = 16, hold = 2500) { this.span = 2 ** bits; this.hold = hold; this.last = null; this.rate = undefined; }
  add({ turns, time, hz }, now) {
    const p = this.last; if (!p) { this.last = { turns, time, now }; return undefined; }
    const n = (turns - p.turns + this.span) % this.span, t = (time - p.time + 65536) % 65536;
    if (!t) { if (now - p.now > this.hold) this.rate = 0; return this.rate; }
    this.last = { turns, time, now };
    if (now - p.now > 30000) return (this.rate = undefined);      // the clock may have wrapped more than once: start again
    const rate = (n * 60 * hz) / t; if (rate > 2000) return this.rate;   // a glitch, or a sensor that restarted its count
    return (this.rate = rate);
  }
}

// --- ANT: serial messages --------------------------------------------------------------------
export const SYNC = 0xa4;
export const ANT = {
  event: 0x40, unassign: 0x41, assign: 0x42, period: 0x43, searchTimeout: 0x44, frequency: 0x45, networkKey: 0x46, reset: 0x4a, open: 0x4b, close: 0x4c,
  request: 0x4d, broadcast: 0x4e, acknowledged: 0x4f, burst: 0x50, channelId: 0x51, lowPrioritySearch: 0x63, startup: 0x6f,
};
export const EVENT = { searchTimeout: 1, rxFail: 2, transferDone: 5, transferFailed: 6, closed: 7, goToSearch: 8, busy: 31 };
/** sync, length, id, payload, checksum. The checksum is every byte before it, XORed. */
export function frame(id, payload) { const m = Uint8Array.of(SYNC, payload.length, id, ...payload, 0); let x = 0; for (const b of m) x ^= b; m[m.length - 1] = x; return m; }
/** Finds whole messages in whatever pieces USB hands over, and gets back in step after rubbish. */
export class Deframer {
  constructor() { this.buf = []; this.bad = 0; }
  push(bytes) {
    const b = this.buf, out = [], v = view(bytes); for (let k = 0; k < v.byteLength; k++) b.push(v.getUint8(k));
    let i = 0;
    while (i < b.length) {
      if (b[i] !== SYNC) { i++; continue; }
      if (i + 1 >= b.length) break;
      const n = b[i + 1]; if (n > 41) { i++; this.bad++; continue; }              // no ANT message is longer than this
      if (i + n + 4 > b.length) break;
      let x = 0; for (let k = 0; k < n + 4; k++) x ^= b[i + k];
      if (x) { i++; this.bad++; continue; }                                       // step one byte: the real start may be inside
      out.push({ id: b[i + 2], data: Uint8Array.from(b.slice(i + 3, i + 3 + n)) }); i += n + 4;
    }
    b.splice(0, i); return out;
  }
}

// --- ANT+: what the eight bytes mean ---------------------------------------------------------
const u16 = (d, i) => d[i] | (d[i + 1] << 8), known = (v, none) => (v === none ? undefined : v);
/** Heart rate, device type 120. The last four bytes are the same on every page. */
export function parseAntHeart(d) {
  const page = d[0] & 0x7f, o = { page, beatTime: u16(d, 4), beats: d[6], heart: d[7] || undefined };
  if (page === 4) o.rr = (((o.beatTime - u16(d, 2) + 65536) % 65536) * 1000) / 1024;
  if (page === 7 && d[1] <= 100) o.battery = d[1];
  return o;
}
/** Fitness equipment (FE-C), device type 17. */
export function parseFec(d) {
  const page = d[0];
  if (page === 0x10) return { page, type: d[1] & 0x1f, elapsed: d[2] / 4, distance: d[7] & 4 ? d[3] : undefined, speed: times(known(u16(d, 4), 0xffff), 0.001), heart: known(d[6], 0xff) || undefined, virtualSpeed: !!(d[7] & 8), state: (d[7] >> 4) & 7 };
  if (page === 0x11) { const g = u16(d, 4); return { page, cycle: times(known(d[3], 0xff), 0.01), grade: g === 0x7fff ? undefined : ((g << 16) >> 16) / 10000, resistance: times(known(d[6], 0xff), 0.5), state: (d[7] >> 4) & 7 }; }
  if (page === 0x19) return { page, event: d[1], cadence: known(d[2], 0xff), accumulated: u16(d, 3), power: known(d[5] | ((d[6] & 0x0f) << 8), 0xfff), needs: { powerCalibration: !!(d[6] & 0x10), resistanceCalibration: !!(d[6] & 0x20), userConfig: !!(d[6] & 0x40) }, target: d[7] & 3, state: (d[7] >> 4) & 7 };
  if (page === 0x36) return { page, maxResistance: known(u16(d, 5), 0xffff), basic: !!(d[7] & 1), power: !!(d[7] & 2), simulation: !!(d[7] & 4) };
  if (page === 0x37) return { page, ...parseUserConfig(d) };
  if (page === 0x47) return { page, command: known(d[1], 0xff), sequence: d[2], status: { 0: "pass", 1: "fail", 2: "not supported", 3: "rejected", 4: "pending" }[d[3]] };
  return { page, ...parseCommon(d) };
}
/** FE-C also covers treadmills, on the same channel as trainers: type 19 on page 16, or the treadmill's own page 19. */
export const isTreadmill = (d) => d[0] === 0x13 || (d[0] === 0x10 && (d[1] & 0x1f) === 19);
const parseUserConfig = (d) => ({ mass: times(known(u16(d, 1), 0xffff), 0.01), bike: times(known((d[4] >> 4) | (d[5] << 4), 0xfff), 0.05) });
/** Pages every ANT+ device may send. Page 82 is the battery. */
export function parseCommon(d) {
  if (d[0] === 0x50) return { maker: u16(d, 4), model: u16(d, 6) };
  if (d[0] === 0x52) { const s = (d[7] >> 4) & 7; return s >= 1 && s <= 5 ? { batteryLow: s >= 4 } : {}; }
  return {};
}
/** Bike power, device type 11, page 0x10: power only. */
export function parseBikePower(d) {
  if (d[0] !== 0x10) return { page: d[0], ...parseCommon(d) };
  return { page: 0x10, event: d[1], balance: d[2] === 0xff ? undefined : d[2] & 0x7f, cadence: known(d[3], 0xff), accumulated: u16(d, 4), power: u16(d, 6) };
}
/** Mean watts between two pages, from the running total: right even when messages between them were missed. Both counters wrap. */
export function meanPower(a, b) { const n = (b.event - a.event + 256) % 256; return n ? ((b.accumulated - a.accumulated + 65536) % 65536) / n : undefined; }
/** Speed and cadence sensors: 121 both, 122 cadence, 123 speed. */
export function parseAntSpeedCadence(d, type) {
  if (type === 121) return { crank: { time: u16(d, 0), turns: u16(d, 2), hz: 1024 }, wheel: { time: u16(d, 4), turns: u16(d, 6), hz: 1024 } };
  return { [type === 122 ? "crank" : "wheel"]: { time: u16(d, 4), turns: u16(d, 6), hz: 1024 } };
}

/** Control pages for FE-C. They go out as acknowledged messages. */
export const encodeBasicResistance = (fraction) => Uint8Array.of(0x30, 255, 255, 255, 255, 255, 255, clamp(Math.round(fraction * 200), 0, 200));
export function encodeFecPower(w) { const v = clamp(Math.round(w * 4), 0, 16000); return Uint8Array.of(0x31, 255, 255, 255, 255, 255, lo(v), hi(v)); }
export const encodeFecWind = ({ wind = 0, cw = 0.51, draft = 1 } = {}) => Uint8Array.of(0x32, 255, 255, 255, 255, clamp(Math.round(cw * 100), 0, 186), clamp(Math.round(wind * 3.6) + 127, 0, 254), clamp(Math.round(draft * 100), 0, 100));
export function encodeFecTrack({ grade = 0, crr = 0.004 } = {}) { const g = clamp(Math.round(grade * 10000) + 20000, 0, 40000); return Uint8Array.of(0x33, 255, 255, 255, 255, lo(g), hi(g), clamp(Math.round(crr / 5e-5), 0, 254)); }
export function encodeUserConfig({ mass = 75, bike = 9 } = {}) { const m = clamp(Math.round(mass * 100), 0, 65534), b = clamp(Math.round(bike * 20), 0, 1000); return Uint8Array.of(0x37, lo(m), hi(m), 255, ((b & 15) << 4) | 15, b >> 4, 255, 0); }
/** Common page 70: please send me this page. */
export const encodeRequestPage = (page, times = 4) => Uint8Array.of(0x46, 255, 255, 255, 255, times, page, 1);
