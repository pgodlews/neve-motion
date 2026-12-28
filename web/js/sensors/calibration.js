// A short slope test measures a useful change at the pedals. It cannot
// identify the trainer's internal brake settings or the teeth on the bike.
export const HOLD = 6000;
const MAX_GRADE = 0.015;
const median = xs => {
  const sorted = xs.filter(Number.isFinite).sort((a, b) => a - b), n = sorted.length;
  return n ? (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2 : null;
};
const fresh = (device, key, now) => {
  const sample = device.vals[key];
  return sample && now - sample.at <= 3000 ? sample.v : null;
};

export function trainerKey(d) {
  return d.view.via === "ant" ? (d.number ? "ant:" + d.number : null) : d.view.id;
}

export function levels(d, pro) {
  const [lo, hi] = d.limits.grade;
  if (lo > 0) return [];
  const step = d.limits.gradeStep || (d.how === "incline" ? 0.001 : 0.0001);
  const points = pro ? Array.from({ length: 16 }, (_, i) => i / 1000) : [0, 0.0025, 0.005, 0.01, MAX_GRADE];
  return [...new Set(points.map(g => Math.round(Math.round(g / step) * step * 10000) / 10000))]
    .filter(g => g <= MAX_GRADE && g <= hi);
}

export function readings(d, now) {
  return { watts: fresh(d, "power", now), rpm: fresh(d, "cadence", now), speed: fresh(d, "speed", now) };
}

// Require steady cadence and a rise above the observed power spread on two
// consecutive levels. The first of them is a detection threshold, not proof
// of a mechanical step. Never infer a result from an unstable baseline.
export function estimate(rows) {
  const base = rows[0];
  if (!base?.steady || !base.watts) return null;
  let previous = null;
  for (const row of rows.slice(1)) {
    const steady = row.steady && Math.abs(row.rpm - base.rpm) <= 3;
    const rise = row.watts - base.watts;
    if (steady && rise >= Math.max(5, base.watts * 0.025, 3 * base.noise, 3 * row.noise)) {
      if (previous) return previous.grade;
      previous = row;
    } else previous = null;
  }
  return null;
}

// Raw resistance units vary by device. Compare the positions of repeated
// transitions in the ramp, never interpret a resistance value as a grade.
function response(rows, pro) {
  if (rows.every(r => r.level != null)) {
    const rises = rows.filter((r, i) => i && r.level > rows[i - 1].level);
    const increasing = rows.every((r, i) => !i || r.level >= rows[i - 1].level);
    if (increasing && pro && rises.length >= 3) {
      const gaps = rises.slice(1).map((r, i) => r.grade - rises[i].grade);
      const step = Math.round(median(gaps) * 10000) / 10000;
      if (gaps.every(x => Math.abs(x - step) < 0.0006)) return { step, method: "spacing" };
    }
    if (increasing && rises.length) return { step: rises[0].grade, method: "level" };
  }
  const step = estimate(rows);
  return step ? { step, method: "power" } : null;
}

function summarise(grade, samples, resistance) {
  const watts = median(samples.map(x => x.watts)), rpm = median(samples.map(x => x.rpm));
  const noise = median(samples.map(x => Math.abs(x.watts - watts)));
  const steady = samples.length >= 3 && rpm >= 30 && samples.every(x => x.rpm && Math.abs(x.rpm - rpm) <= 3);
  const rollout = median(samples.filter(x => x.speed > 0 && x.rpm > 0).map(x => 60 * x.speed / x.rpm));
  const level = resistance.length >= 2 && resistance.every(x => x === resistance[0]) ? resistance[0] : null;
  return { grade, watts, rpm, noise, steady, rollout, level };
}

export class Calibration {
  constructor(device, gear, now) {
    this.device = device; this.epoch = device.epoch; this.key = trainerKey(device);
    this.gear = gear; this.levels = levels(device, !!gear);
    if (this.levels.length < 2) throw Error("This trainer has no usable incline between flat and 1.5%.");
    this.rows = []; this.samples = []; this.resistance = []; this.requested = now; this.since = null; this.done = false;
  }
  get grade() { return this.levels[this.rows.length]; }
  get command() { return { grade: this.grade, wind: 0, cw: 0.44, draft: 1, crr: 0.004 }; }
  get canMark() { return !this.done && this.grade > 0 && this.elapsed >= 2000; }
  stop(error = "Test stopped.") {
    if (this.done) return;
    this.done = true; this.error = error;
  }
  mark() {
    if (!this.canMark) return;
    this.result = { step: this.grade, method: "felt" };
    this.stop(null);
  }
  observe(level, now) {
    if (!this.done && this.since !== null && now >= this.since + 2500) this.resistance.push(level);
  }
  tick(now, accepted) {
    if (this.done) return;
    const d = this.device;
    if (!d.on || !d.view.can.slope || d.epoch !== this.epoch || trainerKey(d) !== this.key)
      return this.stop("Trainer connection or control changed. Reconnect and try again.");
    const sample = readings(d, now);
    const pedalling = sample.rpm != null ? sample.rpm > 0 : sample.watts > 0;
    if (!pedalling && (this.since !== null || this.rows.length)) return this.stop("Pedalling or trainer readings stopped.");
    if (this.since === null) {
      if (now - this.requested > 15000) return this.stop("No steady trainer response. Check the connection and try again.");
      if (!pedalling || d.busy || !accepted) return;
      this.since = now;
    }
    this.elapsed = now - this.since;
    // Discard the settling period and count each power notification only once.
    const at = d.vals.power?.at;
    if (at >= this.since + 2500 && at !== this.lastSample && sample.watts != null) {
      this.lastSample = at;
      this.samples.push(sample);
    }
    if (this.elapsed < HOLD) return;
    this.rows.push(summarise(this.grade, this.samples, this.resistance));
    if (this.rows.length === this.levels.length) {
      this.result = response(this.rows, !!this.gear);
      return this.stop(null);
    }
    this.samples = []; this.resistance = []; this.elapsed = 0; this.since = null; this.requested = now;
  }
}

// Only the selected combination is applied. Trainer speed can be virtual,
// so an apparent speed/cadence ratio alone cannot tell us which gear is in use.
export function profiles(memory, d) {
  const saved = memory.calibration?.[trainerKey(d)];
  const entries = Array.isArray(saved?.entries) ? saved.entries.filter(p =>
    p && typeof p.gear === "string" && Number.isFinite(p.step) && p.step >= 0.001 && p.step <= MAX_GRADE) : [];
  return { entries, active: entries.find(e => e.gear === saved?.active) };
}
