// Bluetooth devices through Web Bluetooth: smart trainers (FTMS), power meters, cadence sensors, heart straps, treadmills, footpods.
import { Source, Queue, within, sleep } from "./source.js";
import * as P from "./parse.js";

const S = { ftms: 0x1826, power: 0x1818, cadence: 0x1816, heart: 0x180d, battery: 0x180f };
const RUNNING = 0x1814;                                           // not in S: only a footpod needs it, and there the chooser's filter already opens it
const C = { feature: 0x2acc, treadmill: 0x2acd, bike: 0x2ad2, inclineRange: 0x2ad5, powerRange: 0x2ad8, control: 0x2ad9, status: 0x2ada, power: 0x2a63, cadence: 0x2a5b, heart: 0x2a37, running: 0x2a53, battery: 0x2a19 };
// What the chooser lists. ThinkRider trainers are also matched by name, in case FTMS is missing from their advertisement.
const FILTERS = { trainer: [{ services: [S.ftms] }, { namePrefix: "THINK" }, { namePrefix: "Think" }], power: [{ services: [S.power] }], cadence: [{ services: [S.cadence] }, { services: [S.power] }], heart: [{ services: [S.heart] }], treadmill: [{ services: [S.ftms] }], footpod: [{ services: [RUNNING] }] };
export const KINDS = Object.keys(FILTERS);
const plain = { trainer: "Smart trainer", power: "Power meter", cadence: "Cadence sensor", heart: "Heart-rate strap", treadmill: "Treadmill", footpod: "Footpod" };

/** Shows Chrome's chooser. Must run inside a click. */
export async function choose(bluetooth, kind) {
  if (!bluetooth?.requestDevice) throw Error("This browser cannot use Bluetooth sensors. Use Chrome or Edge on a computer or Android, over https or on localhost.");
  if (!FILTERS[kind]) throw Error(`Unknown kind of sensor: ${kind}`);
  try { return await bluetooth.requestDevice({ filters: FILTERS[kind], optionalServices: Object.values(S) }); } catch (e) {
    if (/adapter|not available|turned off|disabled/i.test(e.message)) throw Error("Bluetooth is off, blocked or missing on this computer. Turn it on and try again.");
    if (e.name === "NotFoundError") throw Object.assign(Error("No device was chosen."), { cancelled: true });
    if (e.name === "SecurityError") throw Error("The browser blocked Bluetooth here. Open the page over https or on localhost, and start from a click.");
    if (e.name === "NotAllowedError") throw Error("The browser is not allowed to use Bluetooth. On a Mac, allow it in System Settings, Privacy & Security, Bluetooth.");
    throw Error(`Bluetooth did not start: ${e.message}`);
  }
}

export class BleSource extends Source {
  constructor(hub, device, kind, { restored = false } = {}) {
    super(hub, { id: `ble:${device.id}`, name: device.name || plain[kind], kind, via: "ble", status: restored ? "searching" : "connecting" });
    this.device = device; this.unseen = restored; this.opening = false; this.loop = null;
    this.drop = () => { if (!this.opening && !this.trying && !device.gatt.connected) this.lost(); };       // the news can be late, after a new connection
    device.addEventListener("gattserverdisconnected", this.drop);
  }

  /** First connection, from the chooser: a few tries, then give up and say so. */
  async connect() { this.trying = true; try { await this.attempt(); } finally { this.trying = false; } }
  async attempt() {
    for (let n = 1; ; n++) try { return await this.open(); } catch (e) {
      if (this.closed) throw Error("The device was removed.");
      if (n >= 3 || e.wrong) throw e.wrong ? e : Error(`${this.view.name} did not connect. Wake it, bring it closer, and close other apps that may be using it. (${e.message})`);
      await sleep(this.env, 700 * n);
    }
  }
  /** After a drop, or for a device remembered from last time: keep trying, more and more slowly, until it is removed. */
  lost() {
    if (this.closed) return; this.status(this.unseen ? "searching" : "lost"); this.hush();
    this.loop ??= (async () => {
      for (let n = 0; !this.closed; n++) { try { await this.open(); if (this.device.gatt.connected) break; } catch {} await sleep(this.env, Math.min(30000, 1000 * 2 ** n)); }
    })().finally(() => { this.loop = null; });
  }
  hush() { this.reply?.no(Error("The trainer disconnected.")); this.reply = null; this.point = null; }

  async open() {
    this.opening = true; const { gatt } = this.device;
    try {
      if (this.unseen && this.device.watchAdvertisements) await this.heard();       // Chrome cannot connect to a remembered device before it has heard it
      this.q = new Queue();
      const server = await within(this.env, gatt.connect(), 15000, "no answer");
      this.unseen = false; if (this.closed) { gatt.disconnect(); return; }
      this.turns = { crank: new P.Turns(16), wheel: new P.Turns(32) };
      await this[this.view.kind](server);
      if (!gatt.connected) throw Error("it disconnected again");
      this.status("connected"); if (this.point) await this.takeControl().catch(() => {});
      if (this.view.kind !== "treadmill") await this.level(server);
      if (!gatt.connected) throw Error("it disconnected again");
    } catch (e) { this.hush(); try { gatt.disconnect(); } catch {} if (this.on) this.status("lost"); throw e; } finally { this.opening = false; }
  }
  async heard() {
    const stop = new AbortController(); let on;
    try {
      const news = new Promise((ok) => this.device.addEventListener("advertisementreceived", (on = ok)));
      await this.device.watchAdvertisements({ signal: stop.signal }); await within(this.env, news, 60000, "not in range");
    } finally { stop.abort(); this.device.removeEventListener("advertisementreceived", on); }
  }

  // --- plumbing: Chrome allows one GATT operation at a time per device, so everything goes through one queue
  op(fn, ms = 10000) {
    return this.q.run(async () => { for (let n = 0; ; n++) try { return await within(this.env, fn(), ms, "the device stopped answering"); } catch (e) { if (n < 4 && /in progress/i.test(e.message)) await sleep(this.env, 120); else throw e; } });
  }
  /** A service or characteristic, or null if the device does not have it. */
  async part(parent, get, uuid) { if (!parent) return null; try { return await this.op(() => parent[get](uuid)); } catch (e) { if (e.name === "NotFoundError") return null; throw e; } }
  service(server, id) { return this.part(server, "getPrimaryService", id); }
  char(service, id) { return this.part(service, "getCharacteristic", id); }
  async read(service, id) { try { const c = await this.char(service, id); return c && (await this.op(() => c.readValue())); } catch (e) { if (!this.device.gatt.connected) throw e; return null; } }
  async listen(c, fn) {
    if (!c) return false;
    c.addEventListener("characteristicvaluechanged", (e) => { try { fn(e.target.value); } catch (err) { console.warn("sensor message ignored", err); } });
    await this.op(() => c.startNotifications()); return true;
  }
  need(ok, what) { if (!ok) throw Object.assign(Error(`${this.view.name} has no ${what}. Choose it as another kind of sensor.`), { wrong: true }); }

  // --- the kinds
  async heart(server) {
    this.need(await this.listen(await this.char(await this.service(server, S.heart), C.heart), (v) => { const h = P.parseHeartRate(v); this.push({ heart: h.heart, rr: h.rr.at(-1) }); }), "heart rate");
    this.able({ heart: true });
  }
  async power(server) { this.need(await this.meter(server), "power service"); }
  async cadence(server) { this.need((await this.spinner(server)) || (await this.meter(server)), "cadence service"); }
  meterMessage(v, only) {
    const m = P.parseCyclingPower(v), t = this.env.now(), cadence = m.crank && this.turns.crank.add(m.crank, t), rpm = m.wheel && this.turns.wheel.add(m.wheel, t);
    if (m.crank) this.able({ cadence: true }); if (m.wheel && !only) this.able({ speed: true });
    this.push(only ? { power: only.power ? m.power : undefined, cadence: only.cadence ? cadence : undefined } : { power: m.power, cadence, speed: rpm === undefined ? undefined : (rpm * P.WHEEL) / 60 });
  }
  async meter(server, only) { const ok = await this.listen(await this.char(await this.service(server, S.power), C.power), (v) => this.meterMessage(v, only)); if (ok && (!only || only.power)) this.able({ power: true }); return ok; }
  async spinner(server) {
    return this.listen(await this.char(await this.service(server, S.cadence), C.cadence), (v) => {
      const m = P.parseSpeedCadence(v), t = this.env.now(), cadence = m.crank && this.turns.crank.add(m.crank, t), rpm = m.wheel && this.turns.wheel.add(m.wheel, t);
      this.able({ cadence: this.view.can.cadence || !!m.crank, speed: this.view.can.speed || !!m.wheel }); this.push({ cadence, speed: rpm === undefined ? undefined : (rpm * P.WHEEL) / 60 });
    });
  }
  async trainer(server) {
    this.able({ slope: false, erg: false });                      // nothing may be sent before control is granted, also on a second connection
    const ftms = await this.service(server, S.ftms);
    if (!ftms) { this.need(await this.meter(server), "fitness machine service"); return; }     // an old trainer: readings only
    const raw = await this.read(ftms, C.feature), f = raw && P.parseFeatures(raw); this.features = f;
    const incline = await this.read(ftms, C.inclineRange), watts = await this.read(ftms, C.powerRange), g = incline && P.parseInclineRange(incline), w = watts && P.parsePowerRange(watts);
    // Some machines report zero or an increment larger than their whole range.
    const gradeStep = g && g.step > 0 && g.step <= g.max - g.min ? g.step : 0;
    this.limits = { gradeStep, grade: g ? [g.min, g.max] : [-0.25, 0.25], watts: w ? [Math.max(0, w.min), w.max] : [0, 2000] };
    this.point = await this.char(ftms, C.control);
    if (this.point) await this.listen(this.point, (v) => { const r = P.parseControlReply(v); if (r && this.reply?.op === r.op) { this.reply.ok(r); this.reply = null; } });
    await this.listen(await this.char(ftms, C.status), (v) => { if (P.parseMachineStatus(v).event === "control lost") this.stolen(); });
    // Some trainers leave the feature bits empty, so readings are believed whatever the bits say.
    this.need(await this.listen(await this.char(ftms, C.bike), (v) => { const d = P.parseIndoorBike(v); this.push(d); this.able({ power: this.view.can.power || d.power !== undefined, cadence: this.view.can.cadence || d.cadence !== undefined, speed: this.view.can.speed || d.speed !== undefined }); }), "indoor bike data");
    this.able({ power: !!f?.power, cadence: !!f?.cadence, speed: true });
    // What the trainer says it leaves out of FTMS may still be in its plain power service.
    if (f && !(f.power && f.cadence)) await this.meter(server, { power: !f.power, cadence: !f.cadence });
  }
  /** Listens to one characteristic and touches nothing else: no control point, no status, no features. `point` stays empty, so no command can go out. */
  async treadmill(server) {
    this.need(await this.listen(await this.char(await this.service(server, S.ftms), C.treadmill), (v) => { const d = P.parseTreadmill(v); if (d.heart) this.able({ heart: true }); this.push({ pace: d.speed, heart: d.heart }); }), "treadmill data");
    this.able({ pace: true });
  }
  async footpod(server) {
    this.need(await this.listen(await this.char(await this.service(server, RUNNING), C.running), (v) => { const d = P.parseRunning(v); this.push({ pace: d.speed, steps: d.steps }); }), "running speed service");
    this.able({ pace: true, steps: true });
  }
  async level(server) {                                            // battery: nice to have, never a reason to fail
    const show = (v) => this.battery({ battery: v.getUint8(0) });
    try { const c = await this.char(await this.service(server, S.battery), C.battery); if (!c) return; show(await this.op(() => c.readValue())); if (c.properties?.notify) await this.listen(c, show); } catch {}
  }

  // --- control: every command is a write and then an indication that says whether the trainer did it
  command(bytes) {
    return this.op(async () => {
      if (!this.point) throw Error("The trainer cannot be controlled."); const c = this.point;
      const answer = new Promise((ok, no) => { this.reply = { op: bytes[0], ok, no }; }); answer.catch(() => {});
      await (c.writeValueWithResponse ? c.writeValueWithResponse(bytes) : c.writeValue(bytes));
      try { return await within(this.env, answer, 4000, "the trainer did not answer the command"); } finally { this.reply = null; }
    });
  }
  async takeControl(quiet) {
    const r = await this.command(P.encodeControl()), f = this.features;
    if (!r.ok) { this.able({ slope: false, erg: false }); if (!quiet) this.hub.problem(`${this.view.name} refused control: ${r.text}. Close other apps or bike computers that control it.`); return false; }
    await this.command(P.encodeStart()).catch(() => {});           // some answer "failed" when already started, which is fine
    this.how = !f || f.simulation || !f.setIncline ? "simulation" : "incline";
    this.renew(); this.able({ slope: !f || f.simulation || f.setIncline, erg: !f || f.setPower }); return true;
  }
  /** Another program took the trainer. Ask for it back a few times, but do not fight over it for ever. */
  stolen() {
    if (this.regain || this.closed) return; this.able({ slope: false, erg: false });
    this.regain = (async () => { for (let n = 0; n < 4 && !this.closed; n++) { await sleep(this.env, 2000 * 2 ** n); if (!this.point || (await this.takeControl(n < 3).catch(() => false))) return; } })().finally(() => { this.regain = null; });
  }
  async apply(want) {
    const erg = want.erg !== undefined, bytes = erg ? P.encodeTargetPower(want.erg) : this.how === "incline" ? P.encodeTargetIncline(want.grade) : P.encodeSimulation(want);
    let r = await this.command(bytes);
    if (r.result === 5 && (await this.command(P.encodeControl())).ok) r = await this.command(bytes);        // it forgot that we are in charge
    if (r.result === 2) this.able(erg ? { erg: false } : { slope: false });
    if (!r.ok) throw Error(`${this.view.name}: ${r.text}`);
  }
  async close() {
    const held = this.point && this.on && this.sent; this.closed = true;
    if (held) await this.apply({ grade: 0, crr: 0.004, wind: 0, cw: 0.51 }).catch(() => {});       // hanging up does not let go of the brake: ask for a flat road first
    this.device.removeEventListener("gattserverdisconnected", this.drop); this.hush(); try { this.device.gatt.disconnect(); } catch {}
  }
}
