// A pretend trainer, heart strap and treadmill, to try everything without hardware. A steady rider on an even effort:
// a little harder uphill, coasting on steep descents, legs that slow on a climb, a heart that follows half a minute late.
import { Source } from "./source.js";

const STEP = 250;
/** Repeatable noise, so that tests give the same ride every time. */
const noise = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1; };

class Sim extends Source {
  start() { const run = () => { if (this.closed) return; this.step(STEP / 1000); this.timer = this.env.set(run, STEP); }; this.timer = this.env.set(run, STEP); return this; }
  async close() { this.closed = true; this.env.clear(this.timer); }
}

export class SimTrainer extends Sim {
  constructor(hub) {
    super(hub, { id: "sim:trainer", name: "Pretend trainer", kind: "trainer", via: "sim" });
    Object.assign(this, { base: 185, grade: 0, cw: 0.44, wind: 0, crr: 0.004, erg: null, power: 0, cadence: 0, speed: 0, t: 0, rnd: noise(7), wander: 0 });
    this.able({ power: true, cadence: true, speed: true, slope: true, erg: true }); this.status("connected");
  }
  async apply(want) { this.erg = want.erg ?? null; if (want.grade !== undefined) Object.assign(this, { grade: want.grade, cw: want.cw, wind: want.wind, crr: want.crr }); }
  step(dt) {
    this.t += dt; this.wander += (this.rnd() * 14 - this.wander) * dt * 0.8;
    const g = this.grade, coast = this.erg === null && g < -0.05;
    const aim = this.erg ?? (coast ? 0 : this.base * Math.min(1.7, Math.max(0.5, 1 + g * 6)) + 8 * Math.sin(this.t / 11)), legs = coast ? 0 : Math.max(58, 88 - Math.max(0, g) * 190);
    this.power += (aim - this.power) * Math.min(1, dt * 1.1); this.cadence += (legs - this.cadence) * Math.min(1, dt * 1.5);
    // the flywheel: 84 kg on this slope, with the air and shelter the trainer was sent
    const v = Math.max(this.speed, 1), air = v + this.wind, pull = this.power / v - 84 * 9.81 * (g + this.crr) - 0.5 * this.cw * air * Math.abs(air); this.speed = Math.max(0, this.speed + (pull / 84) * dt);
    this.push({ power: Math.max(0, Math.round(this.power + (this.power > 20 ? this.wander + this.rnd() * 5 : 0))), cadence: Math.round(this.cadence * 2) / 2, speed: this.speed });
  }
}

/** A belt at a steady 10 km/h. Like a real one here, it only reports: nobody can set it. */
export class SimTreadmill extends Sim {
  constructor(hub) { super(hub, { id: "sim:treadmill", name: "Pretend treadmill", kind: "treadmill", via: "sim" }); Object.assign(this, { t: 0, rnd: noise(5) }); this.able({ pace: true, steps: true }); this.status("connected"); }
  step(dt) { this.t += dt; const slow = Math.sin(this.t / 9); this.push({ pace: (10 + 0.1 * slow + 0.05 * this.rnd()) / 3.6, steps: Math.round(168 + slow + this.rnd()) }); }
}

export class SimStrap extends Sim {
  constructor(hub, trainer) { super(hub, { id: "sim:strap", name: "Pretend heart strap", kind: "heart", via: "sim" }); Object.assign(this, { trainer, heart: 72, rnd: noise(11) }); this.able({ heart: true }); this.status("connected"); this.battery({ battery: 80 }); }
  step(dt) { const aim = Math.min(188, 68 + this.trainer.power * 0.42); this.heart += ((aim - this.heart) * dt) / (aim > this.heart ? 28 : 40); const heart = Math.round(this.heart + this.rnd()); this.push({ heart, rr: 60000 / heart }); }
}
