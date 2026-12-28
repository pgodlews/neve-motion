// Coordinates in metres. Both lane and crosswind are positive to the rider's LEFT, as in put().
// s is the bike centre, so a 0.5 m wheel gap is a 2.25 m separation on a 1.75 m bike.
const clamp = (x, limit) => Math.max(-limit, Math.min(limit, x));
const gaussian = (x, width) => Math.exp(-0.5 * (x / width) ** 2);
export const homeLane = ({ half, trafficSide = 1 }) => trafficSide * (half < 1.2 ? 0 : half > 2.55 ? half * 0.5 : 0.55);

/** Fraction of solo aerodynamic drag saved. Can be slightly negative when passing.
 * Two-channel wake model from Cycling Peloton Physics and Simulation, section 6.
 * Each entry has { s, lane }, optionally cda in m² and weight for fading remote reports. */
export function slipstream(ego, riders, air, cross = 0, lane = ego.lane) {
  const speed = Math.hypot(air, cross);
  if (!(air > 0.1 && speed >= 0.5)) return 0;
  const cos = air / speed, sin = cross / speed;
  let core = 0, left = 0, right = 0, push = 0, side = 0;
  for (const p of riders) {
    if (p === ego || p.kind === "ghost" || p.weight === 0) continue;
    const ds = p.s - ego.s, dy = lane - p.lane;
    const x = ds * cos + dy * sin, y = dy * cos - ds * sin, b = Math.abs(y);
    if (!(x >= -8 && x <= 25 && b <= 4.5)) continue;
    // Taper the last metres so crossing the search boundary costs no sudden watts.
    const weight = (p.weight ?? 1) * Math.min(1, (25 - x) / 10);
    if (x > 0.35) {
      const size = Math.max(0.5, Math.min(1.8, (p.cda ?? 0.30) / 0.30));
      const d = Math.max(0, x - 1.2), ramp = Math.min(1, (x - 0.35) / 0.85);
      core += weight * ramp * 0.70 * size ** 0.75 * (1 + d / 0.65) ** -0.72 * gaussian(b, 0.21 + 0.05 * d);
      if (x < 22 && b > 0.30 && b < 4) {
        const flank = weight * Math.sqrt(size) * Math.exp(-d / 8) * gaussian(b - 0.85, 1.10);
        if (y > 0) right += flank; else left += flank;
      }
    } else if (x < -0.35) {
      push += weight * Math.min(1, (-x - 0.35) / 0.85) * Math.exp(-Math.max(0, -x - 1.4) / 1.6) * gaussian(b, 0.90);
    }
    if (Math.abs(x) < 1.2 && b > 0.2 && b < 1.6) {
      side += weight * 0.065 * Math.min(1, (b - 0.2) / 0.25) * gaussian(x, 0.55) * gaussian(b - 0.45, 0.40);
    }
  }
  // Both flanks have to be filled to get the deep shelter of the middle of a bunch.
  const l = 1 - Math.exp(-left / 2.7), r = 1 - Math.exp(-right / 2.7);
  const bunch = 0.85 * Math.sqrt(l * r) + 0.075 * (l + r);
  const wake = core + 0.0875 * bunch * (left + right);
  const deficit = (0.48 + 0.30 * bunch) * wake / (wake + 0.38);
  const drag = (1 - deficit) ** 2 * (1 - 0.195 * (1 - Math.exp(-push / 3.2))) * (1 + Math.min(0.08, side));
  return Math.min(0.95, Math.min(1, (air - 0.1) / 1.4) * (1 - drag));
}

export function resetPack(rider, route) {
  Object.assign(rider, { lane: homeLane(route), aimLane: homeLane(route), lateral: 0, draft: 0, trainerDraft: 0, chooseIn: 0 });
}

// Aim at the actual wake centres, including those blown across the road. A fast
// overtake gets room early. Stay on the passing side until the back wheel is clear.
function chooseLane(rider, peers, route, air, cross, limit) {
  const yaw = air > 0.1 ? cross / air : 0;
  let wheel = null, passing = null, followed = false;
  for (const p of peers) {
    if (p === rider || p.kind === "ghost" || p.weight < 0.5) continue;
    const d = p.s - rider.s, closing = rider.v - p.v;
    if (d < 0 && d > -8) followed = true;
    // A diagonal wheel overlap in a crosswind can be a good place to sit.
    const overlap = d >= 0 && d < 1.7 && closing >= 0 && Math.abs(d * yaw) < 0.55;
    if (d > -1.9 && (overlap || (closing > 0.45 && d < 1.6 + closing * 1.3))) {
      if (!passing || Math.abs(d) < Math.abs(passing.s - rider.s)) passing = p;
    }
    if (d > 0.35 && d < 18 && (!wheel || p.s < wheel.s)) wheel = p;
  }
  if (passing) {
    let side = Math.abs(rider.lane - passing.lane) > 0.4 ? Math.sign(rider.lane - passing.lane) : -(route.trafficSide ?? 1);
    if (Math.abs(passing.lane + side * 0.9) > limit) side *= -1;
    return clamp(passing.lane + side * 0.9, limit);
  }
  if (!wheel || air <= 0.1) {
    if (followed && Math.abs(yaw) > 0.18) return -Math.sign(yaw) * limit;
    return homeLane(route);
  }
  // Follow a staggered line right out to the verge. The next rider then
  // runs out of road and can no longer sit on the wake centre.
  if (Math.abs(yaw) > 0.18) return clamp(wheel.lane + (wheel.s - rider.s) * yaw, limit);
  const score = (lane) => {
    let value = slipstream(rider, peers, air, cross, lane) - 0.03 * Math.abs(lane - rider.lane);
    for (const p of peers) {
      if (p === rider || p.kind === "ghost" || p.weight < 0.5) continue;
      const d = Math.abs(p.s - rider.s), b = Math.abs(p.lane - lane);
      if (d < 1.9 && b < 0.75) value -= 0.22 * (1 - b / 0.75) * (1 - d / 1.9);
    }
    return value;
  };
  let best = rider.aimLane, value = score(best) + 0.035;
  for (const p of peers) {
    const d = p.s - rider.s;
    if (p.kind === "ghost" || p.weight < 0.5 || d <= 0.35 || d >= 18) continue;
    const lane = clamp(p.lane + d * cross / air, limit), gain = score(lane);
    if (gain > value) { best = lane; value = gain; }
  }
  return best;
}

/** Choose a wheel five times a second, but move and recalculate drag at each physics step. */
export function position(rider, peers, route, wind, cross, dt) {
  const air = rider.v - wind, limit = Math.max(0, route.half - 0.4);
  rider.chooseIn -= dt;
  if (rider.chooseIn <= 0) {
    rider.aimLane = chooseLane(rider, peers, route, air, cross, limit);
    rider.chooseIn += 0.2;
  }
  const desired = clamp((rider.aimLane - rider.lane) * 1.8, 1.25);
  rider.lateral += clamp(desired - rider.lateral, 2.5 * dt);
  rider.lane = clamp(rider.lane + rider.lateral * dt, limit);
  const target = slipstream(rider, peers, air, cross);
  rider.draft += (target - rider.draft) * (1 - Math.exp(-dt / 0.4));
  return target;
}
