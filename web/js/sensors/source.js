// What every connected device has in common, whichever way it talks to us, and two small tools they share.

/** The clock and timers, in one place so that tests can run a minute in no time. */
export const realTime = { now: () => performance.now(), set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) };
export const sleep = (env, ms) => new Promise((ok) => env.set(ok, ms));
/** The promise, or an Error with this text if it takes longer than ms. */
export function within(env, promise, ms, text) {
  let id; const late = new Promise((_, no) => { id = env.set(() => no(Error(text)), ms); });
  return Promise.race([promise, late]).finally(() => env.clear(id));
}
/** One thing at a time, in order. A failure does not stop what comes after it. */
export class Queue {
  constructor() { this.tail = Promise.resolve(); }
  run(fn) { const p = this.tail.then(fn); this.tail = p.catch(() => {}); return p; }
}

/** speed is a bike's wheel; pace is a runner's speed over the ground, also in m/s. They are kept apart, so that a trainer never moves a runner. */
export const READINGS = ["power", "cadence", "speed", "heart", "rr", "pace", "steps"];

export class Source {
  constructor(hub, { id, name, kind, via, status = "connecting" }) {
    Object.assign(this, { hub, env: hub.env, closed: false, vals: {}, trail: [], limits: { grade: [-0.25, 0.25], watts: [0, 2000] } });
    this.view = { id, name, kind, via, status, can: { power: false, cadence: false, speed: false, heart: false, slope: false, erg: false } };
    this.renew();
  }
  get rank() { return this.view.kind; }                           // what this counts as when several devices give the same value
  get on() { return this.view.status === "connected"; }
  /** Forget what the trainer was told: after a break it must be told again. */
  renew() { this.pendingRoad = {}; this.sent = null; this.sentAt = -Infinity; this.fails = 0; this.busy = false; this.epoch = (this.epoch ?? 0) + 1; }
  status(s) {
    if (this.view.status === s) return; const was = this.on; this.view.status = s;
    if (was !== this.on) { this.vals = {}; this.trail = []; this.renew(); }          // a lost device keeps no old values
    this.hub.changed(this);
  }
  able(can) { let news = false; for (const k in can) if (this.view.can[k] !== can[k]) { this.view.can[k] = can[k]; news = true; } if (news) this.hub.changed(this); }
  battery({ battery, batteryLow }) {
    const v = this.view, low = batteryLow ?? (battery !== undefined ? battery <= 15 : v.batteryLow);
    if ((battery === undefined || v.battery === battery) && v.batteryLow === low) return;
    if (battery !== undefined) v.battery = battery; v.batteryLow = low; this.hub.changed(this);
  }
  /** New readings. Undefined ones are left alone. `mean` is a better power for the average than the instant one, when known. */
  push(o) {
    if (!this.on) return; const at = this.env.now(); let any = false;
    if (Number.isFinite(o.resistance) && this.hub.test?.device === this) this.hub.test.observe(o.resistance, at);
    for (const k of READINGS) if (Number.isFinite(o[k])) { this.vals[k] = { v: Math.max(0, o[k]), at }; any = true; }
    if (Number.isFinite(o.power)) { this.trail.push([at, Math.max(0, o.mean ?? o.power)]); while (at - this.trail[0][0] > 3000) this.trail.shift(); }
    if (any) this.hub.fresh(this);
  }
  /** Overridden by devices that can be controlled. `want` is { erg } or { grade, crr, wind, cw, draft }. Rejects if the trainer did not take it. */
  async apply(want) {}
  tick(now) {}
  async close() { this.closed = true; }
}
