// Makes the fixture files beside it: `node tests/fixtures/make.mjs`. Every ride here is invented; none is anyone's real track.
import { writeFileSync } from "node:fs";
import { toWGS } from "../../web/js/geo.js";

/** Metres from a corner of the Peak District to [lon, lat]. */
export const place = (x, y) => { const [lat, lon] = toWGS(410000 + x, 370000 + y); return [lon, lat]; };
/** The same numbers every time, so a failing test fails again. */
export function random(s) { return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** A road up a hillside: straight legs joined by hairpins of radius r, a point every half metre. */
export function hairpins(r = 8, legs = 4, len = 150) {
  const out = []; let y = 0;
  for (let k = 0; k < legs; k++, y += 2 * r) {
    const right = k % 2 === 0; for (let s = 0; s < len; s += 0.5) out.push([right ? s : len - s, y]);
    if (k < legs - 1) for (let a = 0; a < Math.PI; a += 0.5 / r) out.push([(right ? len : 0) + (right ? 1 : -1) * r * Math.sin(a), y + r - r * Math.cos(a)]);
  }
  return out;
}
/** Ridden at v m/s with a fix a second and GPS wobble that drifts, as real wobble does. → [{ x, y, t }] with t in seconds */
export function ridden(road, v, wobble = 1.5, seed = 7) {
  const r = random(seed), normal = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()), out = []; let ex = 0, ey = 0;
  for (let s = 0, t = 0; s < (road.length - 1) / 2; s += v, t++) { const [x, y] = road[Math.floor(s * 2)]; ex = 0.9 * ex + 0.436 * wobble * normal(); ey = 0.9 * ey + 0.436 * wobble * normal(); out.push({ x: x + ex, y: y + ey, t }); }
  return out;
}
export const START = Date.UTC(2026, 4, 3, 9, 0, 0);
const iso = (t) => new Date(START + t * 1000).toISOString();
export const asGPX = (segs, { name = "Invented climb", type = "", times = true, wpt = "" } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="fixture" xmlns="http://www.topografix.com/GPX/1/1">${wpt}<trk><name>${name}</name>${type && `<type>${type}</type>`}
${segs.map((s) => "<trkseg>" + s.map((p) => { const [lon, lat] = place(p.x, p.y); return `<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}">${times ? `<time>${iso(p.t)}</time>` : ""}</trkpt>`; }).join("\n") + "</trkseg>").join("\n")}
</trk></gpx>`;

/** A FIT file put together by hand, without web/js/fit.js, so that the reader is not only tested against its own writer. Big-endian, with a
 *  developer field in each record, and most records under compressed timestamp headers. */
export function bigEndianFIT(pts, { sport = 2, corrupt = false } = {}) {
  const b = [], be = (x, n) => { for (let k = n - 1; k >= 0; k--) b.push(Math.floor((x < 0 ? x + 2 ** (8 * n) : x) / 256 ** k) % 256); }, t0 = START / 1000 - 631065600, semi = (d) => Math.round((d * 2 ** 31) / 180);
  b.push(0x40, 0, 1); be(0, 2); b.push(2, 0, 1, 0, 4, 4, 0x86, 0, 4); be(t0, 4);                         // file_id: activity, made at t0
  b.push(0x41, 0, 1); be(18, 2); b.push(1, 5, 1, 0, 1, sport);                                          // session: only its sport
  b.push(0x62, 0, 1); be(20, 2); b.push(3, 253, 4, 0x86, 0, 4, 0x85, 1, 4, 0x85, 1, 0, 3, 0);           // record with its time and 3 developer bytes
  b.push(0x63, 0, 1); be(20, 2); b.push(3, 0, 4, 0x85, 1, 4, 0x85, 99, 5, 0x0d, 1, 0, 3, 0);            // record without a time, with a field nobody knows
  pts.forEach((p, i) => {
    const [lon, lat] = place(p.x, p.y);
    if (i % 20 === 0) { b.push(2); be(t0 + p.t, 4); be(semi(lat), 4); be(semi(lon), 4); } else { b.push(0x80 | (3 << 5) | ((t0 + p.t) & 31)); be(semi(lat), 4); be(semi(lon), 4); b.push(1, 2, 3, 4, 5); }
    b.push(0xde, 0xad, 0x40);
  });
  const crc = (a) => { let c = 0; for (const x of a) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >> 1) ^ 0xa001 : c >> 1; } return c; };
  const all = [12, 0x10, 100, 0, b.length & 255, (b.length >> 8) & 255, b.length >> 16, 0, 46, 70, 73, 84, ...b], c = crc(all) ^ (corrupt ? 1 : 0);
  return Uint8Array.from([...all, c & 255, c >> 8]);
}

if (import.meta.main) {
  const put = (n, d) => writeFileSync(new URL(n, import.meta.url), d), road = hairpins(), coarse = road.filter((_, i) => i % 24 === 0).map(([x, y]) => place(x, y));
  put("hairpins.gpx", asGPX([ridden(road, 3)]));
  put("hairpins-big-endian.fit", bigEndianFIT(ridden(road, 3)));
  put("course.tcx", `<?xml version="1.0"?>\n<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Courses><Course><Name>Invented course</Name><Track>\n${coarse.map(([lon, lat], i) => `<Trackpoint><Time>${iso(i)}</Time><Position><LatitudeDegrees>${lat.toFixed(6)}</LatitudeDegrees><LongitudeDegrees>${lon.toFixed(6)}</LongitudeDegrees></Position></Trackpoint>`).join("\n")}\n</Track>
<CoursePoint><Name>Top bend</Name><Time>${iso(9)}</Time><Position><LatitudeDegrees>${coarse[9][1]}</LatitudeDegrees><LongitudeDegrees>${coarse[9][0]}</LongitudeDegrees></Position><PointType>Summit</PointType></CoursePoint>
<CoursePoint><Name>Turn left</Name><Time>${iso(5)}</Time><Position><LatitudeDegrees>${coarse[5][1]}</LatitudeDegrees><LongitudeDegrees>${coarse[5][0]}</LongitudeDegrees></Position><PointType>Left</PointType></CoursePoint></Course></Courses></TrainingCenterDatabase>\n`);
  put("path.kml", `<?xml version="1.0"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Map of paths</name><Placemark><name>Invented path</name><LineString><tessellate>1</tessellate><coordinates>\n${coarse.map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)},0`).join("\n")}\n</coordinates></LineString></Placemark>
<Placemark><name>Tea room and cafe</name><Point><coordinates>${coarse[4][0]},${coarse[4][1]},0</coordinates></Point></Placemark></Document></kml>\n`);
}
