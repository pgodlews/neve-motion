// Shared motion model. No renderer, browser or device dependencies.
const G = 9.81;
export const DEFAULT_CDA = 0.36;
export const GEARS = [34 / 32, 34 / 28, 34 / 25, 34 / 22, 34 / 19, 34 / 17, 34 / 15, 50 / 19, 50 / 17, 50 / 15, 50 / 13, 50 / 11];
const WHEEL = 2.105;                                              // metres travelled by one turn of a 700x25 wheel

export class Rider {
  constructor() { this.mass = 75; this.bike = 9; this.cda = DEFAULT_CDA; this.crr = 0.006; this.reset(0); }
  reset(s) { Object.assign(this, { s, v: 0, power: 0, target: 180, goal: 2.78, brake: 0, gear: 2, cadence: 0, crank: 0, lean: 0, grade: 0, work: 0, moving: 0, climbed: 0, stopped: false, holding: 0 }); }
  /** One step. `road` is the route's answer for this place; `wind` the air's speed along the road, tail positive, `cross` its speed across it. */
  step(dt, road, ahead, { wind = 0, cross = 0, rho = 1.2, brake = 0, auto = true, direct = false, cadence = NaN, draft = 0, speed = NaN } = {}) {
    if (this.pace) return this.run(dt, road, { speed, cadence });
    if (this.foot) return this.walk(dt, road, { direct, cadence });
    const m = this.mass + this.bike, th = Math.atan(road.grade), v = this.v;
    if (direct) this.power = this.target; else this.power += (this.target - this.power) * Math.min(1, dt * 2.2);          // legs do not change effort in an instant; a power meter already says what they did
    const air = v - wind, drive = Math.min((this.power * 0.975) / Math.max(v, 0.25), 470 * Math.min(1, this.power / 120)),      // legs can only push so hard on the pedal
       drag = 0.5 * rho * this.cda * (1 - draft) * air * Math.hypot(air, cross);      // `draft`: the share of the air those ahead are taking; a side wind adds to the air met, and so to the pull along the road
    const slope = m * G * Math.sin(th), roll = m * G * this.crr * Math.cos(th);
    // brakes: the rider's own hand, and a careful one that slows for the bends ahead
    let hold = 0;
    if (auto) { let cap = road.grade < -0.08 ? Math.max(9, 19 - (-road.grade - 0.08) * 55) : 21;      // nobody lets go of the brakes on a one-in-four
       for (const [d, bend] of ahead) { const corner = Math.sqrt(4.6 / Math.max(Math.abs(bend), 1e-4)); cap = Math.min(cap, Math.sqrt(corner * corner + 2 * 3.2 * d)); } if (v > cap) hold = Math.min(1, (v - cap) * 0.9 + 0.15); }
    this.holding = hold; this.brake = Math.max(brake, hold);
    let a = (drive - drag - slope - (v > 0.02 ? roll : 0)) / m - this.brake * 5.5 * (v > 0.02 ? 1 : 0);
    let nv = v + a * dt;
    if (nv < 0) nv = 0;                                                          // a foot goes down; nobody rolls backwards here
    this.stopped = nv === 0 && this.target > 0 && drive < slope + roll;
    this.v = nv; this.s += nv * dt; this.grade = road.grade;
    if (nv > 0.3) { this.moving += dt; this.work += this.power * dt; if (road.grade > 0) this.climbed += road.grade * nv * dt; }
    // gears: keep the legs near 85 turns a minute, one click at a time
    const rpm = (g) => (nv / (GEARS[g] * WHEEL)) * 60; this.shift = (this.shift ?? 0) - dt;
    if (this.shift < 0) { if (rpm(this.gear) > 98 && this.gear < GEARS.length - 1) { this.gear++; this.shift = 0.7; } else if (rpm(this.gear) < 72 && this.gear > 0) { this.gear--; this.shift = 0.5; } }
    const want = cadence === cadence ? cadence : this.power > 15 && !this.brake ? rpm(this.gear) : 0; this.cadence += (want - this.cadence) * Math.min(1, dt * 4);
    this.crank += (this.cadence / 60) * Math.PI * 2 * dt;
    const lean = Math.atan((nv * nv * road.bend) / G); this.lean += (Math.max(-0.6, Math.min(0.6, lean)) - this.lean) * Math.min(1, dt * 5);
  }
  /** Running by pace. A treadmill belt or a footpod says how fast (`speed`, m/s), or else `goal` does, which the keys set.
   *  The hills of the road are shown and not felt: no treadmill is told to tilt, so a metre of belt is a metre of road.
   *  The watts are an estimate for the record: about 1.04 W for each kg at 1 m/s on the level, the climb's own work on
   *  top of it going up, and a third of that given back coming down. */
  run(dt, road, { speed, cadence }) {
    const belt = speed === speed, want = belt ? speed : this.goal, v = this.v, th = Math.atan(road.grade);
    const nv = Math.max(0, belt ? v + (want - v) * Math.min(1, dt * 4) : v + Math.max(-2.5 * dt, Math.min(1.6 * dt, want - v)));
    this.power = nv < 0.1 ? 0 : Math.max(0, this.mass * nv * (1.04 + G * Math.sin(th) * (road.grade < 0 ? 0.35 : 1)));
    this.stopped = false; this.holding = 0; this.brake = 0; this.v = nv; this.s += nv * dt; this.grade = road.grade; this.lean = 0; this.gear = 0;
    if (nv > 0.2) { this.moving += dt; this.work += this.power * dt; if (road.grade > 0) this.climbed += road.grade * nv * dt; }
    const steps = nv < 0.15 ? 0 : nv < 2.2 ? 70 + 26 * nv : Math.min(196, 152 + 9 * (nv - 2.2));
    this.cadence += ((cadence === cadence ? cadence : steps) - this.cadence) * Math.min(1, dt * 4); this.crank += (this.cadence / 120) * Math.PI * 2 * dt;
  }
  /** On foot. Walking has no freewheel: the legs pay for every metre, about 0.085 of body weight on the level, and they
   *  brake on the way down rather than roll. 180 W is a 10 km/h jog on the flat, or 600 m of height an hour on a steep path. */
  walk(dt, road, { direct, cadence }) {
    const m = this.mass + 4, th = Math.atan(road.grade), v = this.v;                  // a rucksack
    if (direct) this.power = this.target; else this.power += (this.target - this.power) * Math.min(1, dt * 2.2);
    const down = road.grade < 0, drive = Math.min((this.power * 0.96) / Math.max(v, 0.3), m * 4.5), slope = m * G * Math.sin(th) * (down ? 0.35 : 1), cost = m * G * (0.085 + (down ? Math.max(0, -road.grade - 0.1) * 0.5 : 0)) * Math.cos(th);
    const cap = down ? Math.max(1.1, 4.6 + road.grade * 11) : 5.6;                    // nobody runs down a 30% scree path
    let nv = v + ((drive - slope - (v > 0.02 ? cost : 0)) / m) * dt - 6 * v * dt * (this.power < 5 ? 1 : 0); nv = Math.max(0, Math.min(cap, nv));
    this.stopped = false; this.holding = 0; this.brake = 0; this.v = nv; this.s += nv * dt; this.grade = road.grade; this.lean = 0; this.gear = 0;
    if (nv > 0.2) { this.moving += dt; this.work += this.power * dt; if (road.grade > 0) this.climbed += road.grade * nv * dt; }
    const steps = nv < 0.15 ? 0 : nv < 2.2 ? 70 + 26 * nv : 150 + 9 * (nv - 2.2);      // steps a minute: a walk breaks into a jog at about 8 km/h
    this.cadence += ((cadence === cadence ? cadence : steps) - this.cadence) * Math.min(1, dt * 4); this.crank += (this.cadence / 120) * Math.PI * 2 * dt;      // one turn of `crank` is a full stride, two steps
  }
}
