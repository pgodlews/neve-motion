import { databaseName } from "./storage.js";
// Turns a rider's own GPX, TCX, FIT or KML file into a route document like the ones in web/routes, and keeps them in the browser.
import { decode, isFIT, MSG, SEMI } from "./fit.js";

const R = 6371008.8, D = Math.PI / 180, MIN_M = 300, MAX_KM = 200, NEAR = 12, REUSE = 60, APART = 120;
const km = (m) => (m / 1000).toFixed(m < 9950 ? 1 : 0) + " km";
const apart = (a, b) => R * Math.hypot((b[1] - a[1]) * D, (b[0] - a[0]) * D * Math.cos(((a[1] + b[1]) / 2) * D));   // [lon, lat] to metres
const lengthOf = (line) => { let m = 0; for (let i = 1; i < line.length; i++) m += apart(line[i - 1], line[i]); return m; };
const median = (a) => (a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : NaN);

// ---- XML ----------------------------------------------------------------------------------------
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (s) => (s.includes("&") ? s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
  if (name) return ENT[name.toLowerCase()] ?? all;
  const c = hex ? parseInt(hex, 16) : +dec; return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : "";
}) : s);
const local = (s) => s.slice(s.indexOf(":") + 1).toLowerCase();
/** A small forgiving XML reader. Nodes are { n: name in lower case without prefix, a: attributes, c: children, t: text }. An unfinished file gives what it has. */
export function xml(s) {
  const root = { n: "", a: {}, c: [], t: "" }, open = [root];
  for (let i = 0; i < s.length;) {
    const top = open[open.length - 1]; let j = s.indexOf("<", i); if (j < 0) j = s.length;
    if (j > i) top.t += plain(s.slice(i, j));
    const past = (end, from) => { const k = s.indexOf(end, from); return k < 0 ? s.length : k + end.length; };
    if (s.startsWith("<!--", j)) { i = past("-->", j + 4); continue; }
    if (s.startsWith("<![CDATA[", j)) { i = past("]]>", j + 9); top.t += s.slice(j + 9, s.startsWith("]]>", i - 3) ? i - 3 : i); continue; }
    if (s[j + 1] === "?") { i = past("?>", j); continue; }
    if (s[j + 1] === "!") { const b = s.indexOf("[", j), e = s.indexOf(">", j); i = b > 0 && b < e ? past(">", past("]", b)) : past(">", j); continue; }   // a DOCTYPE; its entities are not used
    let e = j + 1, q = "";                                        // the closing bracket, not one inside a quoted value
    for (; e < s.length; e++) { const c = s[e]; if (q) { if (c === q) q = ""; } else if (c === '"' || c === "'") q = c; else if (c === ">") break; }
    if (e >= s.length) break;
    i = e + 1;
    if (s[j + 1] === "/") { const n = local(s.slice(j + 2, e).trim()); let k = open.length - 1; while (k > 0 && open[k].n !== n) k--; if (k > 0) open.length = k; continue; }
    const shut = s[e - 1] === "/", body = s.slice(j + 1, shut ? e - 1 : e), m = /^\S+/.exec(body); if (!m) continue;
    const node = { n: local(m[0]), a: {}, c: [], t: "" };
    if (body.length > m[0].length) for (const [, k, , x, y] of body.slice(m[0].length).matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) node.a[local(k)] = plain(x ?? y);
    top.c.push(node); if (!shut) open.push(node);
  }
  return root;
}
const kid = (n, name) => n?.c.find((c) => c.n === name), kids = (n, name) => n?.c.filter((c) => c.n === name) ?? [];
const text = (n, name) => kid(n, name)?.t.trim() || null;
const all = (n, name, out = []) => { for (const c of n.c) { if (c.n === name) out.push(c); all(c, name, out); } return out; };
const num = (s) => (s == null || s === "" ? NaN : parseFloat(String(s).trim().replace(",", ".")));   // some programs write 54,3949
const when = (s) => { const t = s ? Date.parse(s.trim()) : NaN; return t === t ? t : null; };

// ---- The formats: each gives tracks [{ name, sport, segs: [[{ lon, lat, t }]] }], named points and warnings -----------
const markKind = (s = "") => (/summit|pass\b|peak|mountain|\bcol\b/i.test(s) ? "saddle" : /view|scenic|overlook/i.test(s) ? "viewpoint" : /food|caf|restaurant|coffee/i.test(s) ? "cafe" : /\b(pub|bar)\b/i.test(s) ? "pub" : "waypoint");
const mark = (name, lon, lat, about) => ({ kind: markKind(about), name, ele: null, lon, lat });

function gpx(root) {
  const g = kid(root, "gpx"), at = (p) => ({ lon: num(p.a.lon ?? p.a.lng), lat: num(p.a.lat), t: when(text(p, "time")), none: text(p, "fix") === "none" });
  const tracks = kids(g, "trk").map((t) => ({ name: text(t, "name"), sport: text(t, "type"), segs: kids(t, "trkseg").map((s) => kids(s, "trkpt").map(at)) }));
  // Garmin's planners keep only the stops as route points, with the road between them in extension points
  const routes = () => kids(g, "rte").map((r) => ({ name: text(r, "name"), sport: text(r, "type"), segs: [kids(r, "rtept").flatMap((p) => [at(p), ...all(p, "rpt").map(at)])] }));
  const some = tracks.some((t) => t.segs.some((s) => s.length));
  return { format: "GPX", name: text(kid(g, "metadata"), "name") ?? text(g, "name"), tracks: some ? tracks : routes(), points: kids(g, "wpt").filter((p) => text(p, "name")).map((p) => mark(text(p, "name"), num(p.a.lon), num(p.a.lat), `${text(p, "sym")} ${text(p, "type")}`)) };
}

function tcx(root) {
  const at = (p) => { const q = kid(p, "position"); return { lon: num(text(q, "longitudedegrees")), lat: num(text(q, "latitudedegrees")), t: when(text(p, "time")) }; };
  const one = (n) => ({ name: text(n, "name") ?? text(n, "notes"), sport: n.a.sport, planned: n.n === "course", segs: all(n, "track").map((s) => kids(s, "trackpoint").map(at)) });
  const points = all(root, "coursepoint").filter((p) => text(p, "name") && !/left|right|straight/i.test(text(p, "pointtype") ?? "")).map((p) => { const q = at(p); return mark(text(p, "name"), q.lon, q.lat, text(p, "pointtype") ?? ""); });
  return { format: "TCX", tracks: [...all(root, "activity"), ...all(root, "course")].map(one), points };
}

function kml(root) {
  const coords = (n) => all(n, "coordinates").map((c) => c.t.trim().replace(/\s*,\s*/g, ",").split(/\s+/).map((p) => { const [lon, lat] = p.split(","); return { lon: num(lon), lat: num(lat), t: null }; }));
  const marks = all(root, "placemark"), doc = all(root, "document")[0], gx = all(root, "track");
  // where a file has both a timed gx:Track and a drawn line, they are the same ride twice
  const timed = gx.map((t) => { const w = kids(t, "when"); return kids(t, "coord").map((c, i) => { const [lon, lat] = c.t.trim().split(/[\s,]+/); return { lon: num(lon), lat: num(lat), t: when(w[i]?.t) }; }); }).filter((s) => s.length);
  const lines = timed.length ? timed : marks.flatMap((m) => all(m, "linestring").flatMap(coords));
  const holder = marks.find((m) => all(m, timed.length ? "track" : "linestring").length);
  const points = marks.filter((m) => text(m, "name") && kid(m, "point")).map((m) => { const p = coords(kid(m, "point"))[0]?.[0] ?? {}; return mark(text(m, "name"), p.lon, p.lat, text(m, "name")); });
  return { format: "KML", name: text(holder, "name") ?? text(doc, "name"), tracks: [{ segs: lines }], points };
}

const FIT_SPORT = { 1: "running", 2: "cycling", 11: "walking", 17: "hiking", 21: "cycling" };
const FIT_MARK = { 0: "", 1: "summit", 2: "", 3: "", 4: "food", 5: "", 9: "" };      // the other numbers are turn instructions
function fit(bytes) {
  const { files, warnings } = decode(bytes), points = [], tracks = [];
  for (const f of files) {
    const first = (...n) => f.find((m) => n.includes(m.num))?.f ?? {}, course = first(MSG.course), where = (m, lat, lon) => ({ lon: m.f[lon] / SEMI, lat: m.f[lat] / SEMI, t: m.t });
    tracks.push({ name: course[5] ?? null, sport: FIT_SPORT[first(MSG.session)[5] ?? first(MSG.sport)[0] ?? course[4]], planned: first(MSG.file)[0] === 6, segs: [f.filter((m) => m.num === MSG.record && m.f[0] !== undefined).map((m) => where(m, 0, 1))] });
    for (const m of f) if (m.num === MSG.coursePoint && m.f[6] && (m.f[5] ?? 0) in FIT_MARK) { const p = where(m, 2, 3); points.push(mark(m.f[6], p.lon, p.lat, FIT_MARK[m.f[5] ?? 0])); }
  }
  if (files.length && !tracks.some((t) => t.segs[0].length)) throw Error("This FIT file has no positions in it. It may be an indoor ride or a workout; pick one recorded outdoors with GPS.");
  return { format: "FIT", tracks, points, warnings };
}

async function gunzip(bytes) {
  if (typeof DecompressionStream === "undefined") throw Error("This browser cannot open .gz files. Unzip the file first, then drop it in again.");
  try { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()); }
  catch { throw Error("This .gz file is damaged and cannot be opened. Try downloading it again."); }
}
function words(b) {
  const by = (l) => new TextDecoder(l).decode(b);
  if (b[0] === 0xff && b[1] === 0xfe) return by("utf-16le"); if (b[0] === 0xfe && b[1] === 0xff) return by("utf-16be");
  const said = /^[^>]*encoding=["']([\w-]+)["']/.exec(new TextDecoder("latin1").decode(b.subarray(0, 200)))?.[1];
  if (said && !/^utf-?16/i.test(said)) try { return by(said); } catch { /* a name this browser does not know: take it as UTF-8 */ }
  return by("utf-8");
}
/** Told apart by what is in the file, as names are often wrong. */
async function parse(bytes) {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzip(bytes);
  if (isFIT(bytes)) return fit(bytes);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw Error("This is a zip or KMZ file. Unzip it and drop in the GPX, TCX, FIT or KML file from inside.");
  const s = words(bytes), root = /<\s*[a-z]/i.test(s.slice(0, 5000)) ? xml(s) : { c: [] }, has = (n) => kid(root, n);
  if (has("gpx")) return gpx(root); if (has("trainingcenterdatabase")) return tcx(root); if (has("kml")) return kml(root);
  if (has("html")) throw Error("This is a web page, not a route. The site may have asked you to sign in; download the file again and check it.");
  throw Error("This file is not a GPX, TCX, FIT or KML file, so there is no route to read in it.");
}

// ---- Cleaning -----------------------------------------------------------------------------------
/** Points as [x, y] metres around the middle of the file, where a degree of longitude has one length. */
function flat(pts) {
  const lon0 = pts[0].lon, lat0 = pts.reduce((s, p) => s + p.lat, 0) / pts.length, kx = R * D * Math.cos(lat0 * D), ky = R * D;
  for (const p of pts) { p.x = (p.lon - lon0) * kx; p.y = (p.lat - lat0) * ky; }
  return (x, y) => [+(lon0 + x / kx).toFixed(6), +(lat0 + y / ky).toFixed(6)];
}
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function offLine(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy);
}

/** GPS spikes: a jump no rider could make and come back from, or one point far to the side of a line that goes on without it. */
export function despike(pts) {
  const fast = (a, b) => a.t !== null && b.t !== null && b.t >= a.t && gap(a, b) / Math.max(1, (b.t - a.t) / 1000) > 40;
  let from = 0; while (from < Math.min(5, pts.length - 3) && fast(pts[from], pts[from + 1]) && !fast(pts[from + 1], pts[from + 2])) from++;   // the first fix is often the wild one
  const out = [pts[from]];
  for (let i = from + 1; i < pts.length; i++) {
    const a = out[out.length - 1];
    if (fast(a, pts[i])) { let k = i + 1; while (k < pts.length && k < i + 30 && fast(a, pts[k])) k++; if (k < pts.length && k < i + 30) i = k; else if (k >= pts.length && pts.length - i < 30) break; }   // no way back: a real jump, kept
    out.push(pts[i]);
  }
  const step = out.map((p, i) => (i ? gap(out[i - 1], p) : 0));
  return out.filter((p, i) => {
    const a = out[i - 1], b = out[i + 1]; if (!a || !b || offLine(p, a, b) <= 60) return true;
    const usual = median(step.slice(Math.max(1, i - 6), i).concat(step.slice(i + 2, i + 8)));   // a sharp corner of a sparse route also stands out, but so do its neighbours
    return !(Math.min(gap(a, p), gap(p, b)) > 3 * usual && gap(a, b) < 3 * usual);
  });
}

/** Whether points i to j mostly end up within 6 m of where they were 20 seconds before. */
function idle(pts, i, j) {
  const d = []; for (let a = i, b = i; a < j; a++) { while (b < j && pts[b].t - pts[a].t < 20000) b++; if (b === j) break; d.push(gap(pts[a], pts[b])); }
  return median(d) < 6;
}
/** A stop: the trace wanders around one place. It becomes a single point in the middle of the wandering. */
export function unstop(pts) {
  const out = [];
  for (let i = 0; i < pts.length;) {
    let j = i + 1, x = pts[i].x, y = pts[i].y, path = 0;
    for (; j < pts.length; j++) { const p = pts[j], n = j - i; if (Math.hypot(p.x - x / n, p.y - y / n) > 12) break; x += p.x; y += p.y; path += gap(pts[j - 1], p); }
    const a = pts[i], b = pts[j - 1], secs = a.t !== null && b.t !== null ? (b.t - a.t) / 1000 : 0;
    // someone walking slowly round a hairpin also stays near for a while, but keeps moving on; without times only a dense tangle counts
    if (secs >= 30 ? j - i >= 5 && idle(pts, i, j) : a.t === null && j - i >= 25 && path > 60 && gap(a, b) < 15) {
      const c = pts.slice(i, j); out.push({ ...a, x: median(c.map((p) => p.x)), y: median(c.map((p) => p.y)), still: true }); i = j;
    } else { out.push(a); i++; }
  }
  return out;
}

/** Takes out GPS wobble. Each point moves to a curve fitted through its neighbours, which bends with a hairpin where a plain average would cut it. */
export function smooth(pts) {
  const n = pts.length, s = [0]; for (let i = 1; i < n; i++) s.push(s[i - 1] + gap(pts[i - 1], pts[i]));
  return pts.map((p, i) => {
    if (!i || i === n - 1) return p;
    const near = median([1, 2, 3].flatMap((k) => [i - k >= 0 ? s[i - k + 1] - s[i - k] : 0, i + k < n ? s[i + k] - s[i + k - 1] : 0])), W = p.t === null ? 8 : Math.max(12, Math.min(30, 2.6 * near));
    // weighted least squares for a + b u + c u², u the distance along; a is the new place
    const m = [0, 0, 0, 0, 0], X = [0, 0, 0], Y = [0, 0, 0]; let k = 0;
    const take = (j) => { const u = (s[j] - s[i]) / W, w = (1 - u * u) ** 2; k++; let q = w; for (let e = 0; e < 5; e++) { m[e] += q; if (e < 3) { X[e] += q * (pts[j].x - p.x); Y[e] += q * (pts[j].y - p.y); } q *= u; } };
    for (let j = i; j >= 0 && s[i] - s[j] < W; j--) take(j);
    for (let j = i + 1; j < n && s[j] - s[i] < W; j++) take(j);
    if (k < 5) return p;
    const c0 = m[2] * m[4] - m[3] * m[3], c1 = m[2] * m[3] - m[1] * m[4], c2 = m[1] * m[3] - m[2] * m[2], det = m[0] * c0 + m[1] * c1 + m[2] * c2;
    if (!(Math.abs(det) > 1e-9)) return p;
    return { ...p, x: p.x + (c0 * X[0] + c1 * X[1] + c2 * X[2]) / det, y: p.y + (c0 * Y[0] + c1 * Y[1] + c2 * Y[2]) / det };
  });
}

/** Douglas-Peucker: keeps the points that matter to within `tol` metres, and then more of them around each bend, because
 *  the app draws a curve through the points and needs a few on both sides of a corner to hold it to the road. */
export function thin(pts, tol = 0.75) {
  const keep = new Uint8Array(pts.length), todo = [[0, pts.length - 1]]; keep[0] = keep[pts.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop(); let far = tol, at = 0;
    for (let i = a + 1; i < b; i++) { const d = offLine(pts[i], pts[a], pts[b]); if (d > far) { far = d; at = i; } }
    if (at) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  const main = pts.map((_, i) => i).filter((i) => keep[i]);
  for (let k = 1; k < main.length - 1; k++) {
    const [a, i, b] = [main[k - 1], main[k], main[k + 1]], p = pts[i], u = [p.x - pts[a].x, p.y - pts[a].y], v = [pts[b].x - p.x, pts[b].y - p.y];
    if (u[0] * v[0] + u[1] * v[1] > Math.cos(15 * D) * Math.hypot(...u) * Math.hypot(...v)) continue;
    for (const dir of [-1, 1]) for (let j = i + dir, l = 0, far = 0; j > a && j < b && far < 25; j += dir) { const g = gap(pts[j], pts[j - dir]); l += g; far += g; if (l >= 5) { keep[j] = 1; l = 0; } }
  }
  return pts.filter((_, i) => keep[i]);
}

/** A short dead end ridden there and back, or a planner's stop just off the road. Longer ones are real and are reported instead. */
export function unspur(pts) {
  const out = pts.slice();
  for (let i = 1; i < out.length - 1; i++) {
    const p = out[i], a = out[i - 1], b = out[i + 1], ax = a.x - p.x, ay = a.y - p.y, bx = b.x - p.x, by = b.y - p.y;
    if (ax * bx + ay * by < Math.cos(20 * D) * Math.hypot(ax, ay) * Math.hypot(bx, by) || !(ax || ay) || !(bx || by)) continue;
    const walk = (dir) => { let k = i, l = 0; return (s) => { while (out[k + dir] && l + gap(out[k], out[k + dir]) < s) { l += gap(out[k], out[k + dir]); k += dir; } const q = out[k + dir], u = q ? (s - l) / gap(out[k], q) : 0; return q ? { x: out[k].x + (q.x - out[k].x) * u, y: out[k].y + (q.y - out[k].y) * u, k } : null; }; };
    const back = walk(-1), on = walk(1); let s = 1, A = null, B = null;
    for (; s <= REUSE; s++) { const x = back(s), y = on(s); if (!x || !y || gap(x, y) > 5) break; A = x; B = y; }
    if (s > REUSE || !A) continue;
    out.splice(A.k, B.k - A.k + 1, { ...p, x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }); i = Math.max(0, A.k - 1);
  }
  return out;
}

// ---- Roads used twice ---------------------------------------------------------------------------
/** Runs of the line that lie along an earlier part of it: [{ from, to, was, back }] in metres. With `cut`, each run starts a new part and only that part is looked at from there on. */
function reuse(line, cut = false) {
  const STEP = 4, pts = line.map(([lon, lat]) => ({ lon, lat })); flat(pts);
  const P = [], at = []; let s = 0, need = 0;
  for (let i = 1; i < pts.length; i++) { const l = gap(pts[i - 1], pts[i]); for (; need < l; need += STEP) { P.push([pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * need) / l, pts[i - 1].y + ((pts[i].y - pts[i - 1].y) * need) / l]); at.push(s + need); } need -= l; s += l; }
  const n = P.length, H = P.map((_, i) => { const a = P[Math.max(0, i - 2)], b = P[Math.min(n - 1, i + 2)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
  const runs = []; let cells = new Map(), run = null, base = 0;
  const cell = (x, y) => Math.floor(x / NEAR) * 1e6 + Math.floor(y / NEAR), end = () => { if (run && run.hit - run.i >= REUSE / STEP) runs.push(run); run = null; };
  for (let i = 0; i < n; i++) {
    const [x, y] = P[i]; let hit = -1, best = NEAR * NEAR, way = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of cells.get(cell(x + a * NEAR, y + b * NEAR)) ?? []) {
      if (i - j < APART / STEP) break;                            // still the same bend; lists are in order, so the rest are nearer yet
      const d = (P[j][0] - x) ** 2 + (P[j][1] - y) ** 2, c = H[i][0] * H[j][0] + H[i][1] * H[j][1];
      if (d < best && Math.abs(c) > 0.85) { best = d; hit = j; way = c; }   // a crossing is no trouble, only going along it is
    }
    if (hit >= 0) { run ??= { i, was: hit, back: way < 0 }; run.hit = i; } else if (run && i - run.hit > 5) end();
    if (cut && run && run.hit - run.i >= REUSE / STEP) {           // begin again where the old road was joined
      const c = turned(run); runs.push({ ...run, c }); base = c; cells = new Map(); run = null; i = c - 1; continue;
    }
    const k = cell(x, y); if (i >= base) cells.has(k) ? cells.get(k).push(i) : cells.set(k, [i]);
  }
  end();
  // turning round is seen only once the way back is APART from the way out: the turn itself is half-way between
  function turned(r) { return r.back && r.i - r.was < (APART + 80) / STEP ? (r.i + r.was) >> 1 : r.i; }
  return runs.map((r) => ({ from: at[r.c ?? turned(r)], to: at[r.hit], was: at[r.was], back: r.back }));
}

function check(line) {
  const out = [], runs = reuse(line), far = line.filter(([lon, lat]) => !inEngland(lon, lat)).length / line.length;
  if (far > 0) out.push(`${far > 0.995 ? "All" : `About ${Math.max(1, Math.round(far * 100))}%`} of this route is outside England, where there is no terrain to ride on.`);
  for (const r of runs.slice(0, 3)) out.push(`At ${km(r.from)} the route ${r.back ? "turns back along" : "joins"} road it has already used, for ${km(r.to - r.from)}. It can be ridden in parts.`);
  if (runs.length > 3) out.push(`It uses the same road again in ${runs.length - 3} more place${runs.length > 4 ? "s" : ""}.`);
  return out;
}

/** Cuts a route into parts that never use the same road twice. Ends shorter than 300 m are left out. A route with no such road comes back as it is. */
export function split(doc) {
  const cuts = reuse(doc.line, true).map((r) => r.from); if (!cuts.length) return [doc];
  const lines = [[]]; let s = 0, k = 0;
  doc.line.forEach((p, i) => {
    if (i) {
      const a = doc.line[i - 1], l = apart(a, p);
      for (; k < cuts.length && cuts[k] <= s + l; k++) { const u = l ? Math.max(0, (cuts[k] - s) / l) : 0, c = [0, 1].map((q) => +(a[q] + (p[q] - a[q]) * u).toFixed(6)); lines[lines.length - 1].push(c); lines.push([c]); }
      s += l;
    }
    lines[lines.length - 1].push(p);
  });
  const long = lines.filter((l) => lengthOf(l) >= MIN_M), left = lines.reduce((m, l) => m + (lengthOf(l) < MIN_M ? lengthOf(l) : 0), 0);
  const parts = long.length ? long : [lines.reduce((a, b) => (lengthOf(b) > lengthOf(a) ? b : a))];
  return parts.map((line, i) => {
    const m = lengthOf(line), many = parts.length > 1, warnings = check(line); if (left && !i) warnings.push(`${Math.round(left / 10) * 10} m that use the same road again are left out.`);
    return { ...doc, id: `${doc.id}-${i + 1}`, name: many ? `${doc.name}, part ${i + 1}` : doc.name, line, warnings, source: { ...doc.source, km: +(m / 1000).toFixed(2), part: i + 1, of: parts.length } };
  });
}

// ---- England ------------------------------------------------------------------------------------
// A hand-drawn outline, a little outside the coast and close to the Welsh and Scottish borders. [lon, lat], clockwise from Berwick.
const ENGLAND = [[-2.03, 55.83], [-1.5, 55.68], [-1.35, 55.05], [-1.05, 54.7], [-0.4, 54.55], [0.02, 54.12], [0.25, 53.6], [0.45, 53.12], [0.95, 53.05], [1.45, 52.97], [1.88, 52.55], [1.7, 52.05], [1.4, 51.75], [1.15, 51.48],
  [1.55, 51.42], [1.5, 51.08], [1.05, 50.83], [0.3, 50.66], [-0.75, 50.65], [-1.3, 50.5], [-2.0, 50.52], [-2.45, 50.44], [-2.9, 50.62], [-3.4, 50.45], [-3.5, 50.12], [-3.95, 50.15], [-4.7, 50.2], [-5.0, 50.02], [-5.2, 49.88], [-5.75, 49.95],
  [-6.45, 49.8], [-6.45, 50.02], [-5.8, 50.2], [-5.2, 50.5], [-4.7, 50.85], [-4.62, 51.08], [-4.25, 51.27], [-3.4, 51.3], [-3.05, 51.42], [-2.78, 51.53], [-2.67, 51.65], [-2.68, 51.83], [-3.05, 51.93], [-3.15, 52.12], [-3.02, 52.25], [-3.02, 52.35],
  [-3.25, 52.46], [-3.12, 52.53], [-3.02, 52.72], [-3.17, 52.85], [-3.0, 52.95], [-2.88, 53.0], [-2.9, 53.12], [-3.08, 53.23], [-3.27, 53.37], [-3.2, 53.6], [-3.15, 53.95], [-3.32, 54.03], [-3.7, 54.5], [-3.5, 54.85], [-3.1, 54.95], [-2.98, 55.04],
  [-2.7, 55.2], [-2.65, 55.29], [-2.35, 55.39], [-2.2, 55.46], [-2.3, 55.65], [-2.1, 55.78]];
/** Roughly whether a place is in England: good to a few kilometres, and generous at the edges. */
export function inEngland(lon, lat) {
  let inside = false;
  for (let i = 0, j = ENGLAND.length - 1; i < ENGLAND.length; j = i++) { const [x, y] = ENGLAND[i], [u, v] = ENGLAND[j]; if (y > lat !== v > lat && lon < ((u - x) * (lat - y)) / (v - y) + x) inside = !inside; }
  return inside;
}

// ---- The route document -------------------------------------------------------------------------
const tidy = (s) => String(s ?? "").replace(/[\u0000-\u001f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
const fromFile = (s) => tidy(String(s ?? "").split(/[\\/]/).pop().replace(/(\.(gpx|tcx|fit|kml|xml|gz))+$/i, "").replace(/[_+]+|-(?!\d)|(?<!\d)-/g, " "));
function hash(line) { let a = 0xdeadbeef, b = 0x41c6ce57; for (const c of JSON.stringify(line)) { const k = c.charCodeAt(0); a = Math.imul(a ^ k, 2654435761); b = Math.imul(b ^ k, 1597334677); } return ((a ^ (a >>> 15)) >>> 0).toString(16).padStart(8, "0") + ((b ^ (b >>> 13)) >>> 0).toString(16).padStart(8, "0"); }
const usable = (p) => Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && !p.none && !(Math.abs(p.lat) < 1e-3 && Math.abs(p.lon) < 1e-3);

/** A file the rider chose, as a route document. Throws an Error whose message says what to do. */
export async function read(file) {
  const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(await file.arrayBuffer());   // a browser's File has a bytes() of its own
  if (!bytes.length) throw Error("This file is empty. Try exporting or downloading it again.");
  const got = await parse(bytes), warnings = [...(got.warnings ?? [])];
  let tracks = got.tracks.map((t) => ({ ...t, segs: t.segs.map((s) => s.filter(usable)).filter((s) => s.length) })).filter((t) => t.segs.length);
  // several tracks are one ride if each begins where the last ended, and otherwise separate rides: take the longest
  const long = (t) => t.segs.reduce((m, s) => m + lengthOf(s.map((p) => [p.lon, p.lat])), 0), sets = [];
  for (const t of tracks) { const q = sets.at(-1)?.at(-1)?.segs.at(-1).at(-1), p = t.segs[0][0]; if (q && apart([q.lon, q.lat], [p.lon, p.lat]) < 1000) sets.at(-1).push(t); else sets.push([t]); }
  if (sets.length > 1) { warnings.push(`This file has ${sets.length} separate tracks. The longest one is used.`); sets.sort((a, b) => b.reduce((m, t) => m + long(t), 0) - a.reduce((m, t) => m + long(t), 0)); }
  tracks = sets[0] ?? [];
  let pts = [];
  for (const seg of tracks.flatMap((t) => t.segs)) seg.forEach((p, i) => { const q = pts.at(-1); if (!q || q.lon !== p.lon || q.lat !== p.lat) pts.push({ lon: p.lon, lat: p.lat, t: p.t ?? null, join: !i && pts.length > 0 }); });
  const count = pts.length; if (count < 10) throw Error(`This file has only ${count} usable position${count === 1 ? "" : "s"}, which is too few to make a road. Export the full track, not just the waypoints.`);
  const back = flat(pts);

  // what the times say, before anything is taken out. Planned courses often carry made-up ones
  const speeds = []; for (let i = 1; i < pts.length; i++) { const dt = pts[i].t !== null && pts[i - 1].t !== null ? (pts[i].t - pts[i - 1].t) / 1000 : 0, v = gap(pts[i - 1], pts[i]) / dt; if (dt > 0 && v > 0.3) speeds.push(v); }
  const pace = median(speeds), planned = tracks.every((t) => t.planned), real = !planned && speeds.length > 0 && speeds.filter((v) => v > 40).length < speeds.length / 5;
  const start = real ? pts.find((p) => p.t !== null)?.t ?? null : null;
  if (!real) for (const p of pts) p.t = null;
  const sport = tracks.map((t) => t.sport).find(Boolean) ?? "", kind = /run|walk|hik|foot/i.test(sport) ? "hike" : /cycl|bik|ride/i.test(sport) ? "ride" : pace < 2.5 ? "hike" : "ride";

  pts = unstop(despike(pts));
  let far = 0; const holes = []; for (let i = 1; i < pts.length; i++) { const l = gap(pts[i - 1], pts[i]); if (l > (pts[i].join ? 200 : real ? 500 : Infinity)) holes.push([far, l]); far += l; }
  if (holes.length) warnings.push(`The track has a gap of ${km(holes[0][1])} at ${km(holes[0][0])}${holes.length > 1 ? ` and ${holes.length - 1} more` : ""}, filled with a straight line that may leave the road.`);
  const usual = median(pts.slice(1).map((p, i) => gap(pts[i], p)));
  const line = unspur(thin(smooth(pts))).map((p) => back(p.x, p.y)), m = lengthOf(line);
  if (usual > 150) warnings.push(`This file has only one point about every ${Math.round(usual / 10) * 10} m, so the line will cut corners. A recorded track or a detailed export follows the road better.`);
  if (m < MIN_M) throw Error(`This route is only ${Math.round(m)} m long. It needs to be at least ${MIN_M} m.`);
  if (m > MAX_KM * 1000) throw Error(`This route is ${Math.round(m / 1000)} km long and the limit is ${MAX_KM} km. Cut it into shorter files and import them one at a time.`);

  const points = got.points.filter((p) => p.lat === p.lat && p.lon === p.lon && usable(p)).slice(0, 200).map((p) => ({ ...p, name: tidy(p.name) }));
  const name = tidy(tracks.map((t) => t.name).find(Boolean)) || tidy(got.name) || fromFile(file.name) || "My route", recorded = start === null ? null : new Date(start).toISOString();
  const blurb = `Your own ${kind}, ${km(m)}, ${recorded ? `recorded on ${new Date(start).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}` : `from a ${got.format} file`}.`;
  return { id: "my-" + hash(line), name, where: "", blurb, kind, line, ...(points.length ? { points } : {}), own: true, source: { format: got.format, points: count, km: +(m / 1000).toFixed(2), recorded }, warnings: [...warnings, ...check(line)] };
}

/** The graph supplies an ordered road centreline, with no GPS stops to clean up. */
export function planned(line, pins) {
  const m = lengthOf(line);
  if (!(m >= MIN_M && m <= MAX_KM * 1000)) throw Error(`Choose a track between ${MIN_M} m and ${MAX_KM} km.`);
  const start = pins[0]?.name, finish = pins.at(-1)?.name;
  const name = start && finish ? `${start} to ${finish}` : `My track · ${km(m)}`;
  return {
    id: "my-" + hash(line), name: tidy(name), where: "England", kind: "ride", own: true,
    blurb: `Planned on Névé Roads · ${pins.length} pins. Uses the OSRM car network for virtual riding.`,
    line, pins, warnings: check(line),
    source: { format: "Névé Roads", points: line.length, km: +(m / 1000).toFixed(2), recorded: null },
  };
}

// ---- Keeping them -------------------------------------------------------------------------------
const STORE = "routes", memory = new Map(); let opened;
const asked = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(Error("Close the other tabs with this app open, then try again.")); });
/** The database is opened at whatever version it has, and only raised if another part of the app made it without this store. */
function database() {
  return (opened ??= (async () => {
    const name = await databaseName();
    const at = (v) => { const r = indexedDB.open(name, v); r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "id" }); }; return asked(r); };
    let db = await at(); if (!db.objectStoreNames.contains(STORE)) { const v = db.version + 1; db.close(); db = await at(v); }
    db.onversionchange = () => { db.close(); opened = null; }; return db;
  })().catch((e) => { opened = null; throw Error(`Your routes cannot be stored in this browser (${e.message}). A private window may not allow it.`); }));
}
async function store(mode, act) {
  const t = (await database()).transaction(STORE, mode), done = new Promise((ok, no) => { t.oncomplete = ok; t.onabort = t.onerror = () => no(Error(t.error?.name === "QuotaExceededError" ? "There is no room left to store this route. Remove one you no longer need." : `The route could not be stored (${t.error?.message}).`)); });
  const r = act(t.objectStore(STORE)); await done; return r.result;
}
const kept = typeof indexedDB === "undefined" ? null : true;       // in Node there is no IndexedDB; the tests use a plain Map
export async function save(doc) { const d = { ...doc, saved: Date.now() }; if (kept) await store("readwrite", (s) => s.put(d)); else memory.set(d.id, structuredClone(d)); return d; }
export async function get(id) { return (kept ? await store("readonly", (s) => s.get(id)) : structuredClone(memory.get(id))) ?? null; }
export async function remove(id) { if (kept) await store("readwrite", (s) => s.delete(id)); else memory.delete(id); }
/** Newest first. */
export async function list() { return (kept ? await store("readonly", (s) => s.getAll()) : [...memory.values()].map((d) => structuredClone(d))).sort((a, b) => b.saved - a.saved); }
