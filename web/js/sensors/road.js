// Trainer load is independent of the ride's speed calculation. Let the brake
// ease off faster than it comes back on when a rider leaves the bunch.
export function trainerDraft(current, target, dt) {
  const next = current + (target - current) * (1 - Math.exp(-dt / (target > current ? 1.2 : 2)));
  // Finish the decay explicitly so even a small last correction clears the brake.
  return target === 0 && Math.abs(next) < 0.004 ? 0 : next;
}

/** Air force along the road, expressed as equivalent headwind for simulation
 * trainers, or as a change in grade relative to solo still air for simpler ones. */
export function roadLoad(rider, { wind, cross, rho }, { feel = 0.5, viaGrade = false }) {
  const { v, cda, grade, crr, mass, bike, trainerDraft: draft } = rider;
  const air = v - wind, flow = air * Math.hypot(air, cross), cw = rho * cda;
  const head = Math.sign(flow) * Math.sqrt(Math.abs(flow)) - v;
  const delta = 0.5 * cw * feel * ((1 - draft) * flow - v * v) / ((mass + bike) * 9.81);
  return { grade, crr, cw, wind: feel * head, factor: 1 - feel * draft, viaGrade, aeroGrade: Math.max(-0.04, Math.min(0.04, delta)) };
}

// Hold each channel independently so a hill update cannot also switch
// the wind or drafting setting back and forth across a boundary.
const DWELL = 650; // ms continuously beyond the threshold for a small change
// With no usable increment, use half a percentage point as a reference
// for hysteresis only. Keep the radio's precision for the value we send.
const FALLBACK_STEP = 0.005;
export function steadyRoad(device, want, now, calibratedStep) {
  const last = device.sent, pending = device.pendingRoad;
  const ant = device.view.via === "ant", incline = device.how === "incline";
  const [lo, hi] = device.limits.grade;
  const reported = device.limits.gradeStep;
  const known = reported > 0 && reported <= hi - lo;
  const gradeStep = Math.max(known ? reported : 0, incline ? 0.001 : 0.0001);
  // A perceived threshold changes filtering only. It must never round
  // commands to a guessed grid, or bypass the hardware's actual increment.
  const reference = Math.max(gradeStep, calibratedStep ?? (known ? 0 : FALLBACK_STEP));
  const clearing = last?.drafting && !want.drafting;

  function hold(key, step, minimum) {
    const raw = want[key], target = Math.round(raw / step) * step;
    const prev = last?.[key];
    if (prev === undefined) { delete pending[key]; return target; }
    const delta = raw - prev, direction = Math.sign(delta);
    // A coarse step changes at 70% on the way up and 30% on the way back.
    // On finer controls we also keep a minimum useful difference.
    const fallback = key === "grade" && !known;
    const band = Math.max(0.7 * (key === "grade" ? reference : step), minimum);
    const restore = (key === "grade" && raw === 0) ||
      (clearing && (key === "cw" || key === "draft" || (key === "grade" && step < minimum)));
    if (target === prev || (!restore && Math.abs(delta) + 1e-9 < band)) {
      delete pending[key];
      return prev;
    }
    if (Math.abs(delta) < (fallback ? Math.max(reference, 2 * minimum) : 2 * band)) {
      if (pending[key]?.direction !== direction) pending[key] = { direction, since: now };
      if (now - pending[key].since < DWELL) {
        // Another field could cause a write while the final correction waits.
        if (restore && clearing) want.drafting = true;
        return prev;
      }
    }
    return target;
  }

  want.grade = Math.max(lo, Math.min(hi, hold("grade", gradeStep, 0.001)));
  if (incline) return want;
  want.cw = hold("cw", 0.01, 0.01);
  want.wind = hold("wind", ant ? 1 / 3.6 : 0.001, 0.3);
  want.draft = hold("draft", 0.01, 0.03);
  want.crr = hold("crr", ant ? 0.00005 : 0.0001, 0.0005);
  return want;
}

export const airChanged = (a, b) => a.wind !== b.wind || a.cw !== b.cw || a.draft !== b.draft;
