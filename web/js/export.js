// Keeps a ride as it happens and writes it as TCX, GPX or FIT, the files Strava, Garmin Connect and intervals.icu read.
import { encode, fitTime, MSG, SEMI, T } from "./fit.js";

const ok = Number.isFinite, PAUSE = 10;                           // seconds without a sample that count as a pause
/** Active seconds between samples. Older recordings have wall timestamps only. */
export function activeSeconds(a, b) {
  if (ok(a.elapsed) && ok(b.elapsed) && b.elapsed >= a.elapsed) return b.elapsed - a.elapsed;
  const gap = (b.t - a.t) / 1000;
  return gap > 0 && gap <= PAUSE ? gap : 0;
}

// Samples bracket a pause. The first one after resuming can include riding time.
// Ignore subsecond clock jitter when marking breaks in whole-second file formats.
function resumedAt(a, b) {
  const resume = b.t - 1000 * activeSeconds(a, b);
  return resume - a.t >= 500 ? resume : null;
}
const D = Math.PI / 180, apart = (a, b) => 6371008.8 * Math.hypot((b.lat - a.lat) * D, (b.lon - a.lon) * D * Math.cos(((a.lat + b.lat) / 2) * D));

export class Recorder {
  constructor({ name = "Névé Motion", sport = "cycling", virtual = true, startedAt = Date.now() } = {}) {
    Object.assign(this, { name, sport, virtual, startedAt }); this.samples = []; this.marks = [{ i: 0, name: null }]; this.from = NaN;
  }
  /** One sample, about once a second: { t, lat, lon, ele, dist, speed, power, cadence, heart, grade, temp }, with the grade as a
   *  fraction (0.25 is 25 %), as Route.at gives it, and NaN or nothing for what is not known. The distance kept starts at 0 and never goes back, even if the rider restarts the route. */
  add(s) {
    const p = this.samples[this.samples.length - 1]; if (!ok(s.t) || (p && s.t <= p.t)) return;
    let step = ok(s.dist) && ok(this.from) ? Math.max(0, s.dist - this.from) : 0; if (ok(s.dist)) this.from = s.dist;
    if (!ok(s.dist) && p && ok(s.lat + s.lon + p.lat + p.lon)) step = apart(p, s);
    this.samples.push({ ...s, dist: (p?.dist ?? 0) + step });
  }
  /** Ends the lap being ridden and starts one with this name. */
  lap({ name = null } = {}) {
    const i = Math.max(0, this.samples.length - 1), m = this.marks[this.marks.length - 1];
    if (i > m.i) this.marks.push({ i, name }); else m.name = name;
  }
  laps() {
    const end = this.samples.length - 1;
    return this.marks.map((m, k) => ({ name: m.name, a: m.i, b: this.marks[k + 1]?.i ?? end })).filter((l, k) => k === 0 || l.b > l.a);
  }
  /** Totals and averages of the whole ride, or of samples a to b. Seconds, km, metres, watts, m/s; null where nothing was measured. */
  summary(a = 0, b = this.samples.length - 1) {
    const S = this.samples, sum = { power: [0, 0], heart: [0, 0], cadence: [0, 0] }, max = { power: null, heart: null, cadence: null, speed: null }, watts = [];
    let timer = 0, moving = 0, work = 0, climb = 0, descent = 0, ref = NaN, clock = 0;
    for (let i = a; i <= b; i++) {
      const s = S[i], dt = i > a ? activeSeconds(S[i - 1], s) : 0;
      for (const k in max) if (ok(s[k])) max[k] = Math.max(max[k] ?? 0, s[k]);
      // heights count once they have moved a metre, so that ripples in the road do not add up to a hill
      if (ok(s.ele)) { if (!ok(ref)) ref = s.ele; else if (s.ele >= ref + 1) { climb += s.ele - ref; ref = s.ele; } else if (s.ele <= ref - 1) { descent += ref - s.ele; ref = s.ele; } }
      if (!dt) continue;
      timer += dt; if ((ok(s.speed) ? s.speed : (s.dist - S[i - 1].dist) / dt) > 0.5) moving += dt;
      if (s.heart > 0) { sum.heart[0] += s.heart * dt; sum.heart[1] += dt; }
      if (s.cadence > 0) { sum.cadence[0] += s.cadence * dt; sum.cadence[1] += dt; }   // freewheeling is left out, as bike computers do
      if (ok(s.power)) {
        sum.power[0] += s.power * dt; sum.power[1] += dt; work += s.power * dt;
        for (let left = dt; left > 1e-9;) { const k = Math.floor(clock + 1e-9), take = Math.min(left, k + 1 - clock); watts[k] = (watts[k] ?? 0) + s.power * take; clock += take; left -= take; }
      }
    }
    // normalized power: 30-second rolling mean, fourth power, mean, fourth root
    let roll = 0, four = 0, n = 0; const secs = Math.floor(clock + 1e-6);
    for (let i = 0; i < secs; i++) { roll += watts[i] - (i >= 30 ? watts[i - 30] : 0); if (i >= 29) { four += (roll / 30) ** 4; n++; } }
    const mean = ([x, w]) => (w ? x / w : null), m = b > a ? S[b].dist - S[a].dist : 0, power = sum.power[1] > 0;
    return {
      time: b > a ? (S[b].t - S[a].t) / 1000 : 0, timer, moving, km: m / 1000, climb, descent, avgPower: mean(sum.power), np: n ? (four / n) ** 0.25 : null, maxPower: max.power,
      avgHeart: mean(sum.heart), maxHeart: max.heart, avgCadence: mean(sum.cadence), maxCadence: max.cadence, kj: power ? work / 1000 : null, avgSpeed: moving ? m / moving : 0, maxSpeed: max.speed,
    };
  }
}

const need = (rec) => { if (!rec.samples.length) throw Error("Nothing has been recorded yet."); return rec.samples; };
const esc = (s) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const iso = (t) => new Date(t).toISOString(), tag = (n, x, digits = 0) => (ok(x) ? `<${n}>${x.toFixed(digits)}</${n}>` : "");
const placed = (s) => ok(s.lat) && ok(s.lon), foot = (rec) => /run|walk|hik/.test(rec.sport);

/** Garmin Training Center XML. The order of the elements is fixed by its schema. */
export function toTCX(rec) {
  const S = need(rec), beat = (n, x) => (x > 0 ? `<${n}><Value>${Math.round(x)}</Value></${n}>` : "");
  const point = (s) => {
    const more = tag("ns3:Speed", s.speed, 3) + tag("ns3:Watts", s.power);
    return `<Trackpoint><Time>${iso(s.t)}</Time>${placed(s) ? `<Position><LatitudeDegrees>${s.lat.toFixed(7)}</LatitudeDegrees><LongitudeDegrees>${s.lon.toFixed(7)}</LongitudeDegrees></Position>` : ""}`
      + tag("AltitudeMeters", s.ele, 1) + tag("DistanceMeters", s.dist, 1) + beat("HeartRateBpm", s.heart) + tag("Cadence", ok(s.cadence) ? Math.min(254, s.cadence) : NaN)
      + (more ? `<Extensions><ns3:TPX>${more}</ns3:TPX></Extensions>` : "") + "</Trackpoint>";
  };
  const laps = rec.laps().map((l, k, all) => {
    const q = rec.summary(l.a, l.b), more = tag("ns3:AvgSpeed", q.timer ? (q.km * 1000) / q.timer : NaN, 3) + tag("ns3:AvgWatts", q.avgPower) + tag("ns3:MaxWatts", q.maxPower);
    return `<Lap StartTime="${iso(S[l.a].t)}"><TotalTimeSeconds>${q.timer.toFixed(1)}</TotalTimeSeconds><DistanceMeters>${(q.km * 1000).toFixed(1)}</DistanceMeters>${tag("MaximumSpeed", q.maxSpeed, 3)}<Calories>${Math.round(q.kj ?? 0)}</Calories>`
      + beat("AverageHeartRateBpm", q.avgHeart) + beat("MaximumHeartRateBpm", q.maxHeart) + "<Intensity>Active</Intensity>" + tag("Cadence", q.avgCadence)
      + `<TriggerMethod>Manual</TriggerMethod>\n<Track>\n${S.slice(l.a + (k ? 1 : 0), l.b + 1).map(point).join("\n")}\n</Track>`
      + (l.name ? `<Notes>${esc(l.name)}</Notes>` : "") + (more ? `<Extensions><ns3:LX>${more}</ns3:LX></Extensions>` : "") + "</Lap>";
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
<Activities><Activity Sport="${rec.sport === "running" ? "Running" : foot(rec) ? "Other" : "Biking"}"><Id>${iso(S[0].t)}</Id>
${laps.join("\n")}
<Notes>${esc(rec.name)}</Notes></Activity></Activities>
</TrainingCenterDatabase>
`;
}

/** GPX 1.1, with a new track segment after each pause. GPX has no standard place for power; <power> is where Strava itself puts it. */
export function toGPX(rec) {
  const S = need(rec), segs = [[]];
  for (const [i, s] of S.entries()) { if (i && resumedAt(S[i - 1], s) !== null) segs.push([]); if (placed(s)) segs[segs.length - 1].push(s); }
  const point = (s) => {
    const tpx = tag("gpxtpx:atemp", s.temp, 1) + (s.heart > 0 ? tag("gpxtpx:hr", s.heart) : "") + tag("gpxtpx:cad", s.cadence);
    const more = tag("power", s.power) + (tpx ? `<gpxtpx:TrackPointExtension>${tpx}</gpxtpx:TrackPointExtension>` : "");
    return `<trkpt lat="${s.lat.toFixed(7)}" lon="${s.lon.toFixed(7)}">${tag("ele", s.ele, 1)}<time>${iso(s.t)}</time>${more ? `<extensions>${more}</extensions>` : ""}</trkpt>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Neve Motion" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
<metadata><time>${iso(S[0].t)}</time></metadata>
<trk><name>${esc(rec.name)}</name><type>${esc(rec.sport)}</type>
${segs.filter((g) => g.length).map((g) => `<trkseg>\n${g.map(point).join("\n")}\n</trkseg>`).join("\n")}
</trk></gpx>
`;
}

/** A FIT activity: the one format here that can say the ride was virtual. */
export function toFIT(rec) {
  const all = need(rec), { enum: en, s8, u8, s16, u16, s32, u32, u32z, str } = T, by = (x, k) => (ok(x) ? x * k : NaN);
  const first = fitTime(all[0].t), last = fitTime(all[all.length - 1].t), serial = (first ^ 0x4e455645) >>> 0 || 1, out = [], say = (num, ...f) => out.push({ num, f });
  const sport = { cycling: 2, running: 1, walking: 11, hiking: 17 }[rec.sport] ?? 0, sub = rec.virtual ? 58 : 0, NAME = "Neve Motion";
  const at = (s, a, b) => [[a, s32, by(s.lat, SEMI)], [b, s32, by(s.lon, SEMI)]];
  say(MSG.file, [0, en, 4], [1, u16, 255], [2, u16, 1], [3, u32z, serial], [4, u32, first], [8, str, NAME]);
  say(MSG.device, [253, u32, first], [0, u8, 0], [2, u16, 255], [4, u16, 1], [3, u32z, serial], [5, u16, 100], [27, str, NAME]);
  const timer = (t, type) => say(MSG.event, [253, u32, t], [0, en, 0], [1, en, type], [4, u8, 0]);
  timer(first, 0);
  for (let i = 0, was = null; i < all.length; i++) {
    const s = all[i], t = fitTime(s.t); if (i + 1 < all.length && fitTime(all[i + 1].t) === t) continue;   // FIT counts whole seconds: one record in each
    const resume = was && resumedAt(was, s);
    if (resume !== null && fitTime(resume) > fitTime(was.t)) { timer(fitTime(was.t), 4); timer(fitTime(resume), 0); }
    say(MSG.record, [253, u32, t], ...at(s, 0, 1), [2, u16, by(s.ele + 500, 5)], [5, u32, by(s.dist, 100)], [6, u16, by(s.speed, 1000)], [7, u16, s.power], [4, u8, s.cadence], [3, u8, s.heart > 0 ? s.heart : NaN], [13, s8, s.temp], [9, s16, by(s.grade, 1e4)]);
    was = s;
  }
  timer(last, 4);
  // laps and the session hold the same totals under different numbers
  const span = (l) => { const q = rec.summary(l.a, l.b); return { q, a: all[l.a], b: all[l.b], pace: q.timer ? (q.km * 1e6) / q.timer : NaN }; }, laps = rec.laps();
  laps.forEach((l, k) => {
    const { q, a, b, pace } = span(l);
    say(MSG.lap, [254, u16, k], [253, u32, fitTime(b.t)], [0, en, 9], [1, en, 1], [2, u32, fitTime(a.t)], ...at(a, 3, 4), ...at(b, 5, 6), [7, u32, q.time * 1000], [8, u32, q.timer * 1000], [9, u32, q.km * 1e5], [11, u16, q.kj],
      [13, u16, pace], [14, u16, by(q.maxSpeed, 1000)], [15, u8, q.avgHeart], [16, u8, q.maxHeart], [17, u8, q.avgCadence], [18, u8, q.maxCadence], [19, u16, q.avgPower], [20, u16, q.maxPower], [21, u16, q.climb], [22, u16, q.descent],
      [23, en, 0], [24, en, k === laps.length - 1 ? 7 : 0], [25, en, sport], [33, u16, q.np], [39, en, sub], [41, u32, by(q.kj, 1000)], [52, u32, q.moving * 1000]);
  });
  const { q, a, pace } = span({ a: 0, b: all.length - 1 });
  say(MSG.session, [254, u16, 0], [253, u32, last], [0, en, 8], [1, en, 1], [2, u32, first], ...at(a, 3, 4), [5, en, sport], [6, en, sub], [7, u32, q.time * 1000], [8, u32, q.timer * 1000], [9, u32, q.km * 1e5], [11, u16, q.kj],
    [14, u16, pace], [15, u16, by(q.maxSpeed, 1000)], [16, u8, q.avgHeart], [17, u8, q.maxHeart], [18, u8, q.avgCadence], [19, u8, q.maxCadence], [20, u16, q.avgPower], [21, u16, q.maxPower], [22, u16, q.climb], [23, u16, q.descent],
    [25, u16, 0], [26, u16, laps.length], [28, en, 0], [34, u16, q.np], [48, u32, by(q.kj, 1000)], [59, u32, q.moving * 1000]);
  const zone = -new Date(all[all.length - 1].t).getTimezoneOffset() * 60;
  say(MSG.activity, [253, u32, last], [0, u32, q.timer * 1000], [1, u16, 1], [2, en, 0], [3, en, 26], [4, en, 1], [5, u32, last + zone]);
  return encode(out);
}

const MIME = { fit: "application/vnd.ant.fit", gpx: "application/gpx+xml", tcx: "application/vnd.garmin.tcx+xml" };
/** Hands the file to the browser as a download. */
export function download(name, data, mime = MIME[name.split(".").pop().toLowerCase()] ?? "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([data], { type: mime })), a = document.createElement("a");
  a.href = url; a.download = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-"); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);              // later, as some browsers read it after the click returns
}
