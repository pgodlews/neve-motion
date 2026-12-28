import { preference } from "../storage.js";
// All sensors in one place: what is connected, the best reading of each thing right now, and the road's slope sent back to the trainer.
//   const sensors = new Sensors(); sensors.on("change", redrawList); button.onclick = () => sensors.addBluetooth("trainer");
//   each frame: const { power, heart } = sensors.live; sensors.setSlope({ grade });
import { realTime, READINGS as FIELDS } from "./source.js";
import { BleSource, choose } from "./ble.js";
import { Calibration, profiles, trainerKey } from "./calibration.js";
import { airChanged, steadyRoad } from "./road.js";
import { AntBase } from "./ant.js";
import { SimTrainer, SimStrap, SimTreadmill } from "./sim.js";

const OLD = 3000, EVERY = 1000, TICK = 250, KEY = "neve-motion.sensors";
// Who is believed first. A kind that is not listed may still answer when nobody better does.
const TRUST = { power: ["power", "trainer"], cadence: ["cadence", "power", "trainer"], speed: ["trainer", "cadence", "power"], heart: ["heart", "trainer", "treadmill"], rr: ["heart"], pace: ["treadmill", "footpod"], steps: ["footpod", "treadmill"] };
const clamp = (v, [a, b]) => Math.max(a, Math.min(b, v)), num = (v, d) => (Number.isFinite(v) ? v : d);
const safe = (fn) => { try { return fn(); } catch { return undefined; } };                    // storage and navigator parts may be blocked
function accepted(d, w) {
  const s = d.sent;
  if (!s) return false;
  if (w.erg !== undefined) return s.erg === w.erg;
  return s.grade === w.grade && (d.how === "incline" || (s.crr === w.crr && !airChanged(s, w)));
}

export class Sensors {
  /** Everything from outside can be replaced, for tests. */
  constructor({ antKey, bluetooth = globalThis.navigator?.bluetooth, usb = globalThis.navigator?.usb, storage = safe(() => globalThis.localStorage), env = realTime } = {}) {
    Object.assign(this, { bluetooth, env, storage, list: [], ears: { change: new Set(), data: new Set(), problem: new Set() }, difficulty: 1, slope: null, erg: null, rider: null, closed: false, using: {}, timer: null });
    this.out = { power: NaN, power3: NaN, cadence: NaN, speed: NaN, heart: NaN, rr: NaN, pace: NaN, steps: NaN, at: {}, sources: {} };
    const m = safe(() => JSON.parse(preference(storage, KEY))); this.memory = { ble: { ...m?.ble }, ant: { ...m?.ant }, calibration: { ...m?.calibration } };
    this.supported = { ble: !!bluetooth?.requestDevice, ant: !!usb?.requestDevice };
    this.ant = new AntBase(this, usb, antKey); this.ready = this.restore();
  }

  // --- telling the app
  on(name, fn) { this.ears[name].add(fn); return this; }
  off(name, fn) { this.ears[name].delete(fn); return this; }
  emit(name, x) { for (const fn of [...this.ears[name]]) try { fn(x); } catch (e) { console.error(e); } }
  problem(text) { if (this.ears.problem.size) this.emit("problem", Error(text)); else console.warn(text); }
  changed() { this.emit("change", this.devices); this.pump(); }
  fresh() { this.emit("data", this.live); }

  // --- the devices
  get devices() { return this.list.map((d) => d.view); }
  get has() {
    const l = this.live, t = this.list.filter((d) => d.on && d.view.kind === "trainer");
    return { power: l.power === l.power, heart: l.heart === l.heart, pace: l.pace === l.pace, trainer: t.length > 0, control: t.some((d) => d.view.can.slope || d.view.can.erg) };
  }
  joined(d) { this.closed = false; this.list.push(d); this.beat(); this.changed(); }
  dropped(d) { const i = this.list.indexOf(d); if (i >= 0) { this.list.splice(i, 1); this.changed(); this.fresh(); } }
  /** From a click. Resolves with the device once it is connected; rejects with an Error whose message can be shown. */
  async addBluetooth(kind) {
    const device = await choose(this.bluetooth, kind), id = `ble:${device.id}`, old = this.list.find((d) => d.view.id === id);
    // A trainer is also a power meter and a cadence sensor, so asking for those does not turn it into less. A treadmill is not a trainer, whatever it was added as before.
    const keep = old?.view.kind === "trainer" && kind !== "treadmill" && kind !== "footpod";
    if (old && old.on && (old.view.kind === kind || keep)) return old.view;
    if (old) { this.dropped(old); await old.close(); }
    const d = new BleSource(this, device, keep ? "trainer" : kind); this.joined(d);
    try { await d.connect(); } catch (e) { if (this.list.includes(d)) this.dropped(d); await d.close(); throw e; }
    this.memory.ble[device.id] = { kind: d.view.kind, name: d.view.name }; this.remember(); return d.view;
  }
  /** From a click. Resolves when the stick is listening; sensors then show as "connected" one by one as they are heard. */
  async addAnt({ key, kinds = ["heart", "trainer", "power"] } = {}) {
    if (key != null) this.ant.setKey(key);
    return (await this.ant.add(kinds)).map(s => s.view);
  }
  addSimulated() {
    const have = this.list.filter((d) => d.view.via === "sim" && d.view.kind !== "treadmill"); if (have.length) return have.map((d) => d.view);
    const t = new SimTrainer(this).start(), s = new SimStrap(this, t).start(); this.joined(t); this.joined(s); return [t.view, s.view];
  }
  addSimulatedTreadmill() {
    const have = this.list.filter((d) => d.view.via === "sim" && d.view.kind === "treadmill"); if (have.length) return have.map((d) => d.view);
    const t = new SimTreadmill(this).start(); this.joined(t); return [t.view];
  }
  /** Lets a device go and forgets it. The trainer is put on a flat road first. */
  async remove(id) {
    const d = this.list.find((x) => x.view.id === id); if (!d) return; this.dropped(d);
    if (d.view.via === "ant") { const gone = this.ant.remove(d); delete this.memory.ant[d.sort]; this.remember(); await gone; return; }
    if (d.view.via === "ble") { delete this.memory.ble[d.device.id]; this.remember(); }
    await d.close(); if (d.view.via === "ble") await d.device.forget?.().catch(() => {});
  }
  /** Lets everything go but remembers it for next time. */
  async close() { this.stopTest(); this.closed = true; this.env.clear(this.timer); this.timer = null; const all = this.list.splice(0); await Promise.all(all.map((d) => (d.view.via === "ant" ? this.ant.remove(d) : d.close()).catch(() => {}))); this.changed(); }
  remember() { for (const s of this.ant.sources.values()) if (s.number) this.memory.ant[s.sort] = s.number; safe(() => this.storage?.setItem(KEY, JSON.stringify(this.memory))); }
  /** Devices from last time, where the browser allows it without asking again. */
  async restore() {
    await null;                                                   // let the app attach its listeners first
    await Promise.all([
      (async () => {
        if (!this.bluetooth?.getDevices || !Object.keys(this.memory.ble).length) return;
        for (const device of await this.bluetooth.getDevices()) {
          const m = this.memory.ble[device.id]; if (!m || this.closed || this.list.some((d) => d.view.id === `ble:${device.id}`)) continue;
          const d = new BleSource(this, device, m.kind, { restored: true }); this.joined(d); d.lost();
        }
      })(), this.ant.restore(),
    ].map((p) => p.catch((e) => this.problem(e.message))));
  }

  // --- readings
  /** The best source of one reading: the most trusted kind, and among equals the one already in use, so that two straps do not take turns. */
  pick(k, now) {
    let best = null, score = 1e9;
    for (const d of this.list) {
      const r = d.vals[k]; if (!r || now - r.at > OLD) continue; const i = TRUST[k].indexOf(d.rank), s = (i < 0 ? 9 : i) - (this.using[k] === d ? 0.5 : 0);
      if (s < score) { best = d; score = s; }
    }
    return (this.using[k] = best);
  }
  /** The same object every time, brought up to date. speed (a bike's wheel) and pace (a runner) in m/s, steps of both feet a minute, rr in ms, at in performance.now() ms. */
  get live() {
    const o = this.out, now = this.env.now();
    for (const k of FIELDS) { const d = this.pick(k, now); o[k] = d ? d.vals[k].v : NaN; o.at[k] = d ? d.vals[k].at : NaN; o.sources[k] = d ? d.view : null; }
    const d = this.using.power; let sum = 0, n = 0; if (d) for (const [at, w] of d.trail) if (now - at <= OLD) { sum += w; n++; }
    o.power3 = n ? sum / n : NaN; return o;
  }
  get sources() { return this.live.sources; }

  // --- device-local trainer calibration
  get trainers() {
    const devices = this.list.filter(d => d.on && d.view.kind === "trainer" && d.view.can.slope && trainerKey(d));
    const ble = this.list.some(d => d.on && d.view.via === "ble" && (d.view.can.slope || d.view.can.erg));
    return devices.filter(d => !ble || d.view.via !== "ant");
  }
  profiles(d) { return profiles(this.memory, d); }
  selectProfile(d, gear, result = null) {
    if (!this.trainers.includes(d) || this.test) throw Error("Connect the trainer and finish the test first.");
    let { entries } = this.profiles(d);
    if (result) entries = [...entries.filter(e => e.gear !== gear), { ...result, gear }];
    const id = trainerKey(d);
    if (gear === null) delete this.memory.calibration[id];
    else this.memory.calibration[id] = { entries, active: gear };
    d.pendingRoad = {};
    this.remember();
  }
  startTest(d, gear = "") {
    if (!this.trainers.includes(d) || d.flatten || this.test || this.erg !== null)
      throw Error("Wait for trainer control and a flat road, then try again.");
    const test = new Calibration(d, gear, this.env.now());
    this.slope = null; this.test = test; d.pendingRoad = {};
    this.pump();
    return test;
  }
  stopTest(message) {
    if (this.test) { this.test.stop(message); this.pump(); }
  }

  // --- the road
  /** Safe to call every frame. wind in m/s along the road, a HEADWIND is positive. */
  setSlope({ grade, crr = 0.004, wind = 0, cw = 0.51, factor = 1, aeroGrade = 0, viaGrade = false } = {}) {
    if (!Number.isFinite(grade)) return;
    this.test?.stop();
    this.slope = { grade, crr: num(crr, 0.004), wind: num(wind, 0), cw: num(cw, 0.51), factor: num(factor, 1), aeroGrade: num(aeroGrade, 0), viaGrade };
    this.pump();
  }
  /** Hold this many watts whatever the cadence; null goes back to the road. */
  setErg(watts) { this.test?.stop(); this.erg = Number.isFinite(watts) ? Math.max(0, watts) : null; this.pump(); }
  /** Weights in kg, for ANT+ trainers, which work out the pull of a slope themselves. */
  setRider({ mass = 75, bike = 9 } = {}) { this.rider = { mass, bike }; for (const d of this.list) if (d.on && d.tellRider && d.sort === "trainer") d.tellRider(); }
  want(d) {
    const c = d.view.can; if (this.erg !== null && c.erg) return { erg: Math.round(clamp(this.erg, d.limits.watts)) };
    if (!c.slope) return null; const s = this.slope ?? (d.sent?.erg !== undefined ? { grade: 0, crr: 0.004, wind: 0, cw: 0.51 } : null); if (!s) return null;
    // Apply hill difficulty only to the road. A draft on the flat must not
    // be halved as a descent, nor counted twice by a trainer that honours wind.
    const k = clamp(num(this.difficulty, 1), [0, 1]), folded = s.viaGrade || d.how === "incline";
    const grade = clamp(s.grade * (s.grade > 0 ? k : k / 2) + (folded ? s.aeroGrade ?? 0 : 0), d.limits.grade);
    const factor = folded ? 1 : s.factor ?? 1;
    // FE-C has its own remaining-drag field, capped at 1. Passing penalties go into Cw.
    const native = d.view.via === "ant" && factor <= 1;
    const draft = native ? factor : 1, cw = native ? s.cw : Math.max(0.04, s.cw * factor);
    return { grade, crr: s.crr, wind: folded ? 0 : s.wind, cw, draft, drafting: (s.factor ?? 1) !== 1 };
  }
  /** Sends each trainer what it should do, if that has changed enough and the last command was long enough ago. */
  pump() {
    const now = this.env.now(), able = this.list.filter((d) => d.on && (d.view.can.slope || d.view.can.erg)), ble = able.some((d) => d.view.via === "ble");
    if (this.test) {
      const t = this.test;
      if (!this.trainers.includes(t.device)) t.stop("Trainer disconnected or control changed.");
      t.tick(now, accepted(t.device, t.command));
      if (t.done) {
        this.test = null;
        t.device.flatten = true;
        // A different link may take control before the original one can reset.
        // Leave a neutral request for that link too, until the ride takes over.
        if (t.device.view.via !== "sim")
          this.slope ??= { grade: 0, wind: 0, cw: 0.44, crr: 0.004 };
      }
    }
    for (const d of able) {
      // Bluetooth normally owns the brake. The two radios may be distinct
      // trainers, so let the old link finish its pending calibration reset.
      const flat = d.flatten && d.view.can.slope;
      if (d.view.via === "ant" && ble && !flat) { d.sent = null; continue; }
      if (d.busy) continue;
      const trial = this.test?.device === d ? this.test : null;
      const w = flat ? { grade: 0, wind: 0, cw: 0.44, draft: 1, crr: 0.004 } : trial ? trial.command : this.want(d);
      const s = d.sent; if (!w) continue;
      // Observe the input even between allowed writes. Brief threshold
      // crossings must cancel a pending step before the next radio slot.
      // Test levels already respect the hardware increment. Applying the
      // ride filter here would hide the very steps we are trying to measure.
      if (!trial && !flat && w.erg === undefined) steadyRoad(d, w, now, this.profiles(d).active?.step);
      if (now - d.sentAt < EVERY * 2 ** Math.min(d.fails, 4)) continue;
      if (accepted(d, w)) { if (flat) d.flatten = false; continue; }
      const { epoch } = d; d.busy = true; d.sentAt = now;
      d.apply(w).then(() => {
        if (d.epoch !== epoch) return;
        // Keep timers for other fields that were held in this packet.
        for (const key in d.pendingRoad) if (w[key] !== s?.[key]) delete d.pendingRoad[key];
        d.sent = w; d.fails = 0;
        if (flat) d.flatten = false;
      }, (e) => {
        if (d.epoch !== epoch) return;
        trial?.stop("The trainer did not accept the test command.");
        d.sent = null;
        if (++d.fails === 3) this.problem(`The trainer is not following the road. ${e.message}`);
      }).finally(() => { if (d.epoch === epoch) d.busy = false; });
    }
  }
  /** A slow heartbeat while there are devices: sends what was held back, and lets old readings go. */
  beat() {
    if (this.timer !== null || this.closed) return;
    const run = () => {
      this.timer = null; if (!this.list.length || this.closed) return; const now = this.env.now(), was = FIELDS.map((k) => this.out[k] === this.out[k]);
      for (const d of this.list) safe(() => d.tick(now)); const l = this.live; if (FIELDS.some((k, i) => was[i] && l[k] !== l[k])) this.fresh();
      this.pump(); this.timer = this.env.set(run, TICK);
    };
    this.timer = this.env.set(run, TICK);
  }
}
