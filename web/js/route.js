// A route: the road line as an even string of points on the National Grid, its surveyed heights,
// and the named things along it.
import { readRegion, regionalGrid, survey } from "./region.js";
import { toBNG, toWGS } from "./geo.js";
import { SECTORS, OPEN, share } from "./shelter.js";

export const STEP = 0.5;                                          // metres between points

/** Centripetal Catmull-Rom through the map's points, then resampled evenly. */
function even(raw) {
  const pts = [raw[0]];
  for (const p of raw) { const q = pts[pts.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 1.5) pts.push(p); }
  const P = [pts[0], ...pts, pts[pts.length - 1]];
  // points are laid down every STEP as the curve is drawn, so that a course of hundreds of kilometres needs no more than its own arrays
  let cap = 1 << 15, E = new Float64Array(cap), N = new Float64Array(cap), n = 0, px = pts[0][0], py = pts[0][1], need = STEP, first = true;
  const put = (x, y) => { if (n === cap) { cap *= 2; const e = new Float64Array(cap), m = new Float64Array(cap); e.set(E); m.set(N); E = e; N = m; } E[n] = x; N[n++] = y; };
  const draw = (x1, y1) => {
    if (first) { first = false; px = x1; py = y1; put(x1, y1); return; }
    let x0 = px, y0 = py, l = Math.hypot(x1 - x0, y1 - y0);
    while (l >= need) { const f = need / l; x0 += (x1 - x0) * f; y0 += (y1 - y0) * f; put(x0, y0); l -= need; need = STEP; }
    need -= l; px = x1; py = y1;
  };
  for (let i = 1; i < P.length - 2; i++) {
    const [a, b, c, d] = [P[i - 1], P[i], P[i + 1], P[i + 2]], len = Math.hypot(c[0] - b[0], c[1] - b[1]), m = Math.max(2, Math.ceil(len / 0.2));
    const k = (u, v) => Math.max(1e-3, Math.hypot(v[0] - u[0], v[1] - u[1]) ** 0.5), t0 = 0, t1 = t0 + k(a, b), t2 = t1 + k(b, c), t3 = t2 + k(c, d);
    for (let j = 0; j < m; j++) {
      const t = t1 + ((t2 - t1) * j) / m, out = [0, 0];
      for (let q = 0; q < 2; q++) {
        const A1 = (a[q] * (t1 - t) + b[q] * (t - t0)) / (t1 - t0), A2 = (b[q] * (t2 - t) + c[q] * (t - t1)) / (t2 - t1), A3 = (c[q] * (t3 - t) + d[q] * (t - t2)) / (t3 - t2);
        const B1 = (A1 * (t2 - t) + A2 * (t - t0)) / (t2 - t0), B2 = (A2 * (t3 - t) + A3 * (t - t1)) / (t3 - t1);
        out[q] = (B1 * (t2 - t) + B2 * (t - t1)) / (t2 - t1);
      }
      draw(out[0], out[1]);
    }
  }
  draw(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  return [E.slice(0, n), N.slice(0, n)];
}

export class Route {
  constructor(doc) {
    Object.assign(this, { id: doc.id, name: doc.name, where: doc.where, blurb: doc.blurb, kind: doc.kind, doc });
    this.grid = doc.terrain ? regionalGrid(doc.terrain) : null;
    this.project = this.grid?.project ?? toBNG;
    this.toWGS = this.grid?.toWGS ?? toWGS;
    [this.E, this.N] = even(doc.line.map(([lon, lat]) => this.project(lat, lon)));
    this.n = this.E.length; this.length = (this.n - 1) * STEP;
    this.raw = new Float32Array(this.n).fill(NaN); this.z = new Float32Array(this.n).fill(NaN); this.ready = 0; this.version = 0;
    this.trafficSide = doc.traffic === "right" ? -1 : 1;
    this.half = doc.halfWidth ?? 1.75;                            // half the width of the tarmac, metres
    // direction and bend at each point
    this.hx = new Float32Array(this.n); this.hy = new Float32Array(this.n); this.bend = new Float32Array(this.n);
    const k = 6;
    for (let i = 0; i < this.n; i++) {
      const a = Math.max(0, i - k), b = Math.min(this.n - 1, i + k), dx = this.E[b] - this.E[a], dy = this.N[b] - this.N[a], l = Math.hypot(dx, dy) || 1;
      this.hx[i] = dx / l; this.hy[i] = dy / l;
    }
    for (let i = 0; i < this.n; i++) {
      const a = Math.max(0, i - k), b = Math.min(this.n - 1, i + k);
      this.bend[i] = (this.hx[a] * this.hy[b] - this.hy[a] * this.hx[b]) / ((b - a) * STEP);   // 1/radius, left positive
    }
    // which points of the road lie in each 8 m square, to ask quickly how far something is from it
    this.cells = new Map();
    for (let i = 0; i < this.n; i += 2) { const k = Math.floor(this.E[i] / 8) + ":" + Math.floor(this.N[i] / 8); let c = this.cells.get(k); if (!c) this.cells.set(k, (c = [])); c.push(i); }
    this.marks = this.place(doc.points ?? []);
    let w = Infinity, so = Infinity, e = -Infinity, no = -Infinity; for (let i = 0; i < this.n; i++) { const x = this.E[i], y = this.N[i]; if (x < w) w = x; if (x > e) e = x; if (y < so) so = y; if (y > no) no = y; }
    this.box = [w, so, e, no];
    if (doc.heights) this.bake(doc.heights);
    if (doc.shelter) this.lee(doc.shelter);
  }
  /** How many places along the road have their shelter worked out, one every `step` metres and one at the end. */
  sites(step = 20) { return Math.ceil(((this.n - 1) * STEP) / step) + 1; }
  /** The point of the line a shelter site stands on. */
  site(k, step = 20) { return Math.min(this.n - 1, Math.round((k * step) / STEP)); }
  /** Shelter worked out beforehand (tools/bake.mjs): sixteen bytes a site, as web/js/shelter.js writes them. Kept only if it is of this line. */
  lee({ step, of, b64 }) {
    if (of !== this.n || !(step > 0) || typeof b64 !== "string") return false;
    const raw = atob(b64), want = this.sites(step) * SECTORS; if (raw.length !== want) return false;
    const t = new Uint8Array(want); for (let i = 0; i < want; i++) t[i] = raw.charCodeAt(i);
    this.shelter = { step, table: t }; return true;
  }
  /** The share of the wind at 10 m that reaches the road here, for a wind coming FROM `bearing` (degrees clockwise from north). */
  exposed(s, bearing) {
    const sh = this.shelter; if (!sh || !(bearing === bearing)) return OPEN;
    const last = sh.table.length / SECTORS - 1, f = Math.max(0, Math.min(last, s / sh.step)), k = Math.min(last - 1, Math.floor(f)), u = f - k;
    if (last < 1) { const only = share(sh.table, 0, bearing); return only === only ? only : OPEN; }
    const a = share(sh.table, k * SECTORS, bearing), b = share(sh.table, (k + 1) * SECTORS, bearing);
    return (a === a ? a : OPEN) * (1 - u) + (b === b ? b : OPEN) * u;
  }
  /** Flat list of E, N for the height survey. */
  points() { const p = new Float64Array(this.n * 2); for (let i = 0; i < this.n; i++) { p[i * 2] = this.E[i]; p[i * 2 + 1] = this.N[i]; } return p; }
  /** A stretch of surveyed heights has arrived. Clean it: a road has no one-metre spikes or holes. */
  heights(from, h) {
    this.raw.set(h, from); const end = from + h.length, a = Math.max(0, from - 60), b = end;
    const med = new Float32Array(b - a), w = 12, buf = [];
    for (let i = a; i < b; i++) { buf.length = 0; for (let j = Math.max(0, i - w); j <= Math.min(end - 1, i + w); j++) buf.push(this.raw[j]); buf.sort((x, y) => x - y); med[i - a] = buf[buf.length >> 1]; }
    const g = 14, wt = Array.from({ length: 2 * g + 1 }, (_, j) => Math.exp(-(((j - g) / 7) ** 2)));
    for (let i = a; i < b; i++) { let s = 0, q = 0; for (let j = -g; j <= g; j++) { const k = i + j; if (k >= a && k < b) { s += med[k - a] * wt[j + g]; q += wt[j + g]; } } this.z[i] = s / q; }
    this.ready = Math.max(this.ready, end); this.version++;
    if (this.ready >= this.n) { this.span(); this.summary(); }
  }
  /** Walked or run, not ridden. A run keeps to the road; a hike is on paths. */
  get foot() { return this.kind === "hike" || this.kind === "run"; }
  /** Heights worked out beforehand and kept in the route's file (tools/bake.mjs): cleaned, every `step` metres, in centimetres,
   *  the first whole and the rest as differences. A long course could not be surveyed while you wait. */
  bake({ step, n, cm }) {
    const k = step / STEP, m = cm?.length ?? 0; if (n !== this.n || !(k >= 1) || m !== Math.ceil((this.n - 1) / k) + 1) return false;      // made for another line
    const h = new Float32Array(m); let at = 0; for (let i = 0; i < m; i++) { at += cm[i]; h[i] = at / 100; }
    for (let i = 0; i < this.n; i++) { const f = i / k, a = Math.min(m - 1, Math.floor(f)), b = Math.min(m - 1, a + 1), u = f - a; this.z[i] = h[a] * (1 - u) + h[b] * u; }
    this.raw.set(this.z); this.ready = this.n; this.baked = true; this.version++; this.summary(); return true;
  }
  /** The heights as bake() reads them. */
  pack(step = 2) {
    const k = step / STEP, cm = []; let last = 0;
    for (let i = 0; ; i += k) { const j = Math.min(this.n - 1, i), v = Math.round(this.z[j] * 100); cm.push(v - last); last = v; if (j >= this.n - 1) break; }
    return { step, n: this.n, cm };
  }
  /** Bridges: the survey is of the ground, so under a bridge it drops to the stream. Carry the road straight across. */
  span() {
    for (const b of this.doc.bridges ?? []) {
      const p = (b.pts ?? []).map(([lon, lat]) => this.project(lat, lon)); if (p.length < 2) continue;
      let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      const mid = p[p.length >> 1], at = this.nearest((p[0][0] + p[p.length - 1][0]) / 2, (p[0][1] + p[p.length - 1][1]) / 2), near = this.nearest(mid[0], mid[1]), hit = at.d < near.d ? at : near; if (hit.d > 7 || len > 120) continue;
      const half = Math.round((len / 2 + 7) / STEP), a = Math.max(0, hit.i - half), c = Math.min(this.n - 1, hit.i + half), za = this.z[a], zc = this.z[c];
      for (let i = a + 1; i < c; i++) { const line = za + ((zc - za) * (i - a)) / (c - a); if (this.z[i] < line) this.z[i] = line; }
    }
    // no road is steeper than about one in three (a path may be): what is left of survey noise, banks cut by the line
    // on the inside of a hairpin and the like becomes a ramp instead of a wall
    const most = (this.kind === "hike" ? 0.75 : 0.36) * STEP, z = this.z, n = this.n;
    for (let i = 1; i < n; i++) if (z[i] < z[i - 1] - most) z[i] = z[i - 1] - most; for (let i = n - 2; i >= 0; i--) if (z[i] < z[i + 1] - most) z[i] = z[i + 1] - most;
    for (let i = 1; i < n; i++) if (z[i] > z[i - 1] + most) z[i] = z[i - 1] + most; for (let i = n - 2; i >= 0; i--) if (z[i] > z[i + 1] + most) z[i] = z[i + 1] + most;
    this.version++;
  }
  summary() {
    let up = 0, lo = 1e9, hi = -1e9, steep = 0;
    for (let i = 20; i < this.n; i += 20) { const d = this.z[i] - this.z[i - 20]; if (d > 0) up += d; if (i >= 100) steep = Math.max(steep, (this.z[i] - this.z[i - 100]) / (100 * STEP)); }      // steepest over 50 m
    for (let i = 0; i < this.n; i++) { lo = Math.min(lo, this.z[i]); hi = Math.max(hi, this.z[i]); }
    this.climb = up; this.low = lo; this.high = hi; this.steepest = steep;
  }
  index(s) { return Math.max(0, Math.min(this.n - 1, s / STEP)); }
  /** Position, direction, height and gradient at a distance along the road. */
  at(s, out = {}) {
    const f = this.index(s), i = Math.min(this.n - 2, Math.floor(f)), u = f - i, L = (a) => a[i] * (1 - u) + a[i + 1] * u;
    out.E = L(this.E); out.N = L(this.N); out.hx = L(this.hx); out.hy = L(this.hy); out.bend = L(this.bend); out.z = L(this.z);
    const k = 10, a = Math.max(0, i - k), b = Math.min(this.n - 1, i + k); out.grade = (this.z[b] - this.z[a]) / ((b - a) * STEP);
    if (!(out.grade === out.grade)) out.grade = 0;
    return out;
  }
  /** Distance from the middle of the road, or 99 if more than about 8 m away. `this.hit` is the nearest point. */
  dist(E, N) {
    const ci = Math.floor(E / 8), cj = Math.floor(N / 8); let best = 9801;
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) { const c = this.cells.get(i + ":" + j); if (c) for (const k of c) { const d = (this.E[k] - E) ** 2 + (this.N[k] - N) ** 2; if (d < best) { best = d; this.hit = k; } } }
    return Math.sqrt(best);
  }
  /** Every time the course comes within `reach` metres of a place: [{ i, d }] in riding order, the nearest point of each pass.
   *  A race that laps a circuit passes the same summit many times. */
  passes(E, N, reach = 80, apart = 200) {
    const r = Math.ceil(reach / 8), ci = Math.floor(E / 8), cj = Math.floor(N / 8), found = [], r2 = reach * reach;
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) { const c = this.cells.get(i + ":" + j); if (c) for (const k of c) { const d = (this.E[k] - E) ** 2 + (this.N[k] - N) ** 2; if (d <= r2) found.push(k); } }
    found.sort((a, b) => a - b); const out = [];
    for (let a = 0; a < found.length; ) {
      let b = a; while (b + 1 < found.length && found[b + 1] - found[b] < apart / STEP) b++;        // one pass: points less than `apart` metres apart along the road
      let best = 1e18, at = found[a];
      for (let i = Math.max(0, found[a] - 2); i <= Math.min(this.n - 1, found[b] + 2); i++) { const d = (this.E[i] - E) ** 2 + (this.N[i] - N) ** 2; if (d < best) { best = d; at = i; } }
      out.push({ i: at, d: Math.sqrt(best) }); a = b + 1;
    }
    return out;
  }
  /** The road point nearest to a place: { i, d }. For things placed once. */
  nearest(E, N) {
    const near = this.passes(E, N, 240); if (near.length) return near.reduce((a, b) => (b.d < a.d ? b : a));
    let best = 1e18, at = 0;                                        // far from the road: look at all of it
    for (let i = 0; i < this.n; i += 4) { const d = (this.E[i] - E) ** 2 + (this.N[i] - N) ** 2; if (d < best) { best = d; at = i; } }
    for (let i = Math.max(0, at - 4); i <= Math.min(this.n - 1, at + 4); i++) { const d = (this.E[i] - E) ** 2 + (this.N[i] - N) ** 2; if (d < best) { best = d; at = i; } }
    return { i: at, d: Math.sqrt(best) };
  }
  /** Height gained, length, mean and steepest 100 m gradient between two distances along the road. */
  measure(from, to) {
    const a = Math.round(from / STEP), b = Math.min(this.n - 1, Math.round(to / STEP)), k = Math.round(100 / STEP); let up = 0, steep = 0;
    for (let i = a + 20; i <= b; i += 20) { const d = this.z[i] - this.z[i - 20]; if (d > 0) up += d; }
    for (let i = a; i + k <= b; i += 20) steep = Math.max(steep, (this.z[i + k] - this.z[i]) / 100);
    return { length: to - from, gain: this.z[b] - this.z[a], up, mean: (this.z[b] - this.z[a]) / Math.max(1, to - from), steep };
  }
  /** The climbs of the road, found from its heights: each rises at least `min` metres without dropping `dip` on the way. */
  climbs(min = 60, dip = 18) {
    const out = [], k = 100; let lo = 0, hi = 0;
    const end = () => { if (this.z[hi] - this.z[lo] >= min && (this.z[hi] - this.z[lo]) / ((hi - lo) * STEP) >= 0.03) out.push({ from: lo * STEP, to: hi * STEP }); };
    for (let i = k; i < this.n; i += k) {
      if (this.z[i] > this.z[hi]) hi = i;
      if (this.z[i] < this.z[lo] && hi === lo) { lo = hi = i; continue; }
      if (this.z[i] < this.z[hi] - dip || i + k >= this.n) { end(); lo = hi = i; }
    }
    // start each climb where the road really tips up, not on the flat before it
    for (const c of out) { let a = Math.round(c.from / STEP); const b = Math.round(c.to / STEP); while (a + 2 * k < b && this.z[a + 2 * k] - this.z[a] < 2.5) a += k; c.from = a * STEP; }
    return out;
  }
  /** Named points of the map, placed at the nearest point of the road if they are close to it, once for each time it comes by. */
  place(points) {
    const out = [];
    for (const p of points) {
      const [E, N] = this.project(p.lat, p.lon), reach = { cattle_grid: 8, gate: 6, passing_place: 10 }[p.kind] ?? 160;
      for (const hit of this.passes(E, N, reach, 800)) out.push({ ...p, E, N, s: hit.i * STEP, off: hit.d });
    }
    return out.sort((a, b) => a.s - b.s);
  }
}

export async function load(id) {
  if (id.startsWith("region-")) {
    const { doc,data } = await readRegion(id);
    const route = new Route(doc);
    survey(route,data);
    return route;
  }
  const r = await fetch(new URL(`../routes/${id}.json`, import.meta.url)); if (!r.ok) throw Error(`route ${id}: HTTP ${r.status}`);
  return new Route(await r.json());
}
