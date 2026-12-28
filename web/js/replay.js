// Reconstruct the rider on the route, independently of physics, scoring and devices.
// Older rides only have wall timestamps. Shorten long gaps to one sample interval
// and integrate the recorded cadence so that seeking also restores the pedal phase.
export class Replay {
  constructor(rec) {
    const foot = /run|walk|hik/.test(rec.sport);
    let time = 0, crank = 0;
    this.frames = rec.samples.map((s, i, samples) => {
      const prev = samples[i - 1];
      if (prev) {
        const gap = (s.t - prev.t) / 1000;
        const dt = s.elapsed > time ? s.elapsed - time : gap > 10 ? 1 : gap;
        time += dt;
        crank += ((prev.cadence ?? 0) + (s.cadence ?? 0)) * Math.PI * dt / (foot ? 120 : 60);
      }
      crank = s.crank ?? crank;
      return { time, crank, dist: s.dist, v: s.speed ?? 0, lane: s.lane, lean: s.lean ?? 0,
        power: s.power ?? 0, cadence: s.cadence ?? 0 };
    });
    if (!(time > 0)) throw Error("That ride is too short to replay.");
    this.duration = time;
  }

  // Interpolate on distance along the road, never across a hairpin.
  at(seconds, lane) {
    const frames = this.frames;
    let lo = 0, hi = frames.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].time <= seconds) lo = mid;
      else hi = mid;
    }
    const a = frames[lo], b = frames[hi];
    const u = Math.max(0, Math.min(1, (seconds - a.time) / (b.time - a.time)));
    const mix = (k, fallback) => (a[k] ?? fallback) * (1 - u) + (b[k] ?? fallback) * u;
    return { dist: mix("dist"), v: mix("v"), lane: mix("lane", lane), lean: mix("lean"),
      crank: mix("crank"), power: mix("power"), cadence: mix("cadence") };
  }
}
