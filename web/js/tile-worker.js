// Builds one landscape tile from streamed Névé terrain, crop classes and OpenStreetMap.
// Levels: 0 = 1 km at 1 m (LiDAR), 1 = 4 km at 4 m, 2 = 16 km at 16 m (50 m ground).
import init, * as wasm from "../neve/wasm/neve_wasm.js";
import { PMTiles, VectorTile, PbfReader, earcut } from "../vendor/tiles.js";
import { source, stats, LIDAR, MAP } from "./io.js";
import { Raster } from "./grid.js";
import { toWGS, toBNG, mercator, unmercator, square } from "./geo.js";
import { forestSquare, forestType, form } from "./woodland.js";
import { ORCHARD } from "./crops.js";
import { fieldEvidence, grazingGrid } from "./grazing.js";
import { groundAt, localFeatures } from "./region.js";
import { palette, LAND } from "./colours.js";

const ready = init();
const lidar = source(LIDAR, "LiDAR"), local = source(null, "background");
const fine = { dtm: new Raster(lidar, wasm, { step: 1, headGuess: 42000 }), top: new Raster(lidar, wasm, { step: 1, headGuess: 42000 }) };
const ground50 = new Raster(local, wasm, { step: 50, headGuess: 300000 }), crops20 = new Raster(source(null, "crops"), wasm, { step: 20, headGuess: 480000 });

const mapFile = source(MAP, "map");
const osm = new PMTiles({ getKey: () => "uk", async getBytes(off, len) { const { bytes } = await mapFile.range(MAP.path, off, off + len, { allowShort: true }); return { data: bytes.buffer }; } });
const mvt = new Map();
function vector(z, x, y) {
  const k = z + "/" + x + "/" + y;
  if (!mvt.has(k)) {
    mvt.set(k, osm.getZxy(z, x, y).then((t) => (t ? new VectorTile(new PbfReader(new Uint8Array(t.data))) : null)).catch(() => { mvt.delete(k); return null; }));
    if (mvt.size > 90) mvt.delete(mvt.keys().next().value);
  }
  return mvt.get(k);
}

// --- noise, continuous across tiles because it uses grid coordinates -------------------
const R = new Float32Array(65536);
{ let s = 12345; for (let i = 0; i < 65536; i++) { s = (s * 1664525 + 1013904223) >>> 0; R[i] = s / 2147483648 - 1; } }
const at = (x, y) => R[((y & 255) << 8) | (x & 255)];
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j;
  u *= u * (3 - 2 * u); v *= v * (3 - 2 * v);
  const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const hash = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

async function lidarWindow(layer, e, n, w) {
  const out = new Float32Array(w * w).fill(NaN), r = layer === "dtm" ? fine.dtm : fine.top, jobs = [];
  for (let E = Math.floor(e / 10000) * 10000; E < e + w; E += 10000)
    for (let N = Math.floor((n - w) / 10000) * 10000; N < n; N += 10000) {
      const s = square(E, N);
      if (s) jobs.push(r.paste(`compact/${layer}/${s}.nvpk`, E, N + 10000, out, e, n, w, w));
    }
  await Promise.all(jobs);
  return out;
}
async function coarse(raster, path, e, n, w, step) {
  const S = raster.step, x = Math.floor(e / S) - 1, y = Math.floor((700000 - n) / S) - 1, c = Math.ceil((w * step) / S) + 4;
  const out = new Float32Array(c * c).fill(NaN);
  await raster.paste(path, 0, 700000, out, x * S, 700000 - y * S, c, c);
  return { a: out, c, x, y, S };
}
/** Bilinear ground from the 50 m pack at grid position; sea is zero. */
function ground(g, E, N) {
  if (g.spec) return groundAt(g,E,N);
  const fx = Math.max(0, Math.min(g.c - 1.001, E / g.S - 0.5 - g.x)), fy = Math.max(0, Math.min(g.c - 1.001, (700000 - N) / g.S - 0.5 - g.y));
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * g.c + i, q = (t) => (t === t ? t : 0);
  return (q(g.a[k]) * (1 - u) + q(g.a[k + 1]) * u) * (1 - v) + (q(g.a[k + g.c]) * (1 - u) + q(g.a[k + g.c + 1]) * u) * v;
}

/** Map features of the area, with a function from tile units to pixels of this tile. */
async function features(e, n, size, zoom, margin) {
  const pts = [[e - margin, n + margin], [e + size + margin, n + margin], [e - margin, n - size - margin], [e + size + margin, n - size - margin]]
    .map(([E, N]) => mercator(...toWGS(E, N), zoom));
  const x0 = Math.floor(Math.min(...pts.map((p) => p[0]))), x1 = Math.floor(Math.max(...pts.map((p) => p[0])));
  const y0 = Math.floor(Math.min(...pts.map((p) => p[1]))), y1 = Math.floor(Math.max(...pts.map((p) => p[1])));
  const jobs = [], M = zoom > 13 ? 1 : 4;
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(vector(zoom, x, y).then((t) => {
    if (!t) return null;
    // projected corners of an M x M mesh, bilinear inside each cell
    const G = [];
    for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) G.push(toBNG(...unmercator(x + i / M, y + j / M, zoom)));
    const map = (px, py, ext) => {
      const u = (px / ext) * M, v = (py / ext) * M, i = Math.max(0, Math.min(M - 1, Math.floor(u))), j = Math.max(0, Math.min(M - 1, Math.floor(v)));
      const a = u - i, b = v - j, p = G[j * (M + 1) + i], q = G[j * (M + 1) + i + 1], r = G[(j + 1) * (M + 1) + i], s = G[(j + 1) * (M + 1) + i + 1];
      const f = (k) => (p[k] * (1 - a) + q[k] * a) * (1 - b) + (r[k] * (1 - a) + s[k] * a) * b;
      return [f(0), f(1)];
    };
    return { t, map };
  }));
  return (await Promise.all(jobs)).filter(Boolean);
}
function* each(tiles, layer) {
  for (const { t, map } of tiles) {
    const l = t.layers[layer];
    if (l) for (let i = 0; i < l.length; i++) { const f = l.feature(i); yield { f, p: f.properties, map: (q) => Array.isArray(q) ? q : map(q.x, q.y, l.extent) }; }
  }
}
const rgb = (c, a = 1) => `rgba(${c.map((v) => Math.round(v)).join()},${a})`;

const TOWN = new Set(["residential", "commercial", "industrial", "retail", "pedestrian", "school", "hospital", "university", "college"]);

function paint(tiles, e, n, W, s, level, pal) {
  const cv = new OffscreenCanvas(W, W), g = cv.getContext("2d", { willReadFrequently: true });
  const path = (o) => {
    g.beginPath();
    for (const ring of o.f.loadGeometry()) ring.forEach((q, i) => { const [E, N] = o.map(q); i ? g.lineTo((E - e) / s, (n - N) / s) : g.moveTo((E - e) / s, (n - N) / s); });
  };
  const land = [...each(tiles, "landuse")].sort((a, b) => (a.p.sort_rank ?? 0) - (b.p.sort_rank ?? 0));
  for (const o of land) {
    const c = LAND[o.p.kind];
    if (!c) continue;
    path(o); g.fillStyle = rgb(c, o.p.kind === "industrial" || o.p.kind === "commercial" ? 0.55 : 0.8);
    if (o.f.type === 3) g.fill("evenodd"); else if (o.f.type === 2) { g.lineWidth = (o.p.kind === "runway" ? 40 : 14) / s; g.strokeStyle = rgb(c); g.stroke(); }
  }
  const wet = pal[13];
  for (const o of each(tiles, "water")) {
    path(o);
    if (o.f.type === 3) { g.fillStyle = rgb(wet, 0.996); g.fill("evenodd"); }
    else if (o.f.type === 2 && !o.p.tunnel && level < 2) { g.lineWidth = Math.max(1.1, (o.p.kind === "river" ? 11 : o.p.kind === "canal" ? 9 : 2.4) / s); g.strokeStyle = rgb(wet, 0.996); g.stroke(); }
  }
  g.lineCap = g.lineJoin = "round";
  const kinds = { path: [1.2, [150, 138, 110]], other: [2.8, [146, 138, 120]], minor_road: [level ? 6 : 4, [112, 111, 108]], major_road: [level ? 9.5 : 6.5, [104, 104, 103]], highway: [15, [100, 100, 100]], rail: [6, [112, 100, 88]] };
  const roads = [...each(tiles, "roads")].filter((o) => !o.p.is_tunnel && kinds[o.p.kind] && (level === 0 || (o.p.kind !== "path" && o.p.kind !== "other")))
    .sort((a, b) => kinds[a.p.kind][0] - kinds[b.p.kind][0]);
  for (const edge of level === 0 ? [1, 0] : [0]) for (const o of roads) {
    const [w, c] = kinds[o.p.kind]; if (edge && w < 5) continue;
    path(o); g.lineWidth = Math.max(level === 2 ? 0.8 : 1.2, (w + edge * 1.6) / s); g.strokeStyle = edge ? "rgba(122,132,90,.55)" : rgb(c, level === 2 ? 0.7 : 0.98); g.stroke();
    if (!edge && o.p.kind === "highway" && level === 0) { g.lineWidth = 1.4; g.strokeStyle = "rgba(96,118,64,.9)"; g.stroke(); }
  }
  return g.getImageData(0, 0, W, W).data;
}

function houses(tiles, e, n, size, W, M, H, C, mask, month) {
  const pos = [], nor = [], col = [], facade = [];
  const walls = [[172, 104, 78], [186, 124, 94], [214, 200, 178], [198, 184, 160], [160, 98, 76]], roofs = [[148, 84, 62], [132, 78, 62], [112, 92, 84], [104, 100, 100], [156, 100, 72]];
  const tri = (a, b, c, k, uv = null) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0]; const l = Math.hypot(x, y, z) || 1;
    x /= l; y /= l; z /= l;
    facade.push(...(uv ?? [0,0,0,0,0,0]));
    pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) { nor.push(x * 127, y * 127, z * 127, 0); col.push(k[0], k[1], k[2], 255); }
  };
  const cv = new OffscreenCanvas(W, W), g = cv.getContext("2d", { willReadFrequently: true });
  const todo = [], seen = new Set();
  // whole buildings first; then the parts of towers that have no outline of their own
  let done = null;
  for (const part of [false, true]) for (const o of (part && (done = g.getImageData(0, 0, W, W).data), each(tiles, "buildings"))) {
    if (o.f.type !== 3 || (o.p.kind === "building_part") !== part) continue;
    for (const ring of o.f.loadGeometry()) {
      const pts = ring.map(o.map).map(([E, N]) => [E - e, n - N]); pts.pop();
      if (pts.length < 3) continue;
      let A = 0, cx = 0, cy = 0;
      pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; cx += p[0]; cy += p[1]; });
      A /= 2; cx /= pts.length; cy /= pts.length;
      if (part && (cx < 0 || cy < 0 || cx >= size || cy >= size || done[(Math.round(cy + M) * W + Math.round(cx + M)) * 4 + 3] > 90)) continue;
      if (A < 0 || A < 12) continue;                        // holes wind the other way
      g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0] + M, p[1] + M) : g.moveTo(p[0] + M, p[1] + M))); g.closePath(); g.fill(); g.lineWidth = 1.6; g.stroke();
      const key = Math.round(cx / 2) + "," + Math.round(cy / 2);
      if (cx < 0 || cy < 0 || cx >= size || cy >= size || seen.has(key)) continue;
      seen.add(key); todo.push({ pts, A, cx, cy, tag: o.p.height });
    }
  }
  const px = g.getImageData(0, 0, W, W).data;
  for (let i = 0; i < W * W; i++) mask[i] = px[i * 4 + 3] > 90 ? 1 : 0;
  for (const { pts, A, cx, cy, tag } of todo) {
    // longest edge gives the axis; the box in that frame gives the roof
    let best = 0, ax = 1, ay = 0;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best) { best = l; ax = (q[0] - p[0]) / l; ay = (q[1] - p[1]) / l; } });
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const p of pts) { const u = p[0] * ax + p[1] * ay, v = -p[0] * ay + p[1] * ax; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const hs = []; let base = 1e9;
    for (let i = 0; i < 60; i++) {
      const u = u0 + (u1 - u0) * (((i * 0.618) % 1) * 0.8 + 0.1), v = v0 + (v1 - v0) * ((i / 60) * 0.8 + 0.1), k = Math.round(u * ay + v * ax + M) * W + Math.round(u * ax - v * ay + M);
      if (C[k] === C[k]) hs.push(C[k]);
    }
    for (const p of pts) { const k = Math.round(Math.max(0, Math.min(W - 1, p[1] + M))) * W + Math.round(Math.max(0, Math.min(W - 1, p[0] + M))); base = Math.min(base, H[k]); }
    hs.sort((a, b) => a - b);
    let top = hs[Math.floor(hs.length * 0.9)] ?? 0, eave = hs[Math.floor(hs.length * 0.22)] ?? 0;
    const r = hash(cx * 7, cy * 13);
    if (top < 2) { top = Math.min(40, tag ?? (A > 40 ? 7 : 3)); eave = top * 0.68; }
    eave = Math.max(2, Math.min(eave, top - 0.4));
    const box = (u1 - u0) * (v1 - v0), pitched = A / box > 0.7 && A < 900 && top < 16 && top - eave > 0.9;
    const big = A > 900, wall = big ? [176, 172, 164] : walls[Math.floor(r * 5)], roof = big ? [150, 150, 150].map((c) => c + (r - 0.5) * 50) : roofs[Math.floor(((r * 97) % 1) * 5)];
    if (pitched) { if (eave < top * 0.5) eave = top * 0.5; } else eave = hs[Math.floor(hs.length * 0.5)] > 2 ? hs[Math.floor(hs.length * 0.6)] : top;
    const P = (u, v, h) => [u * ax - v * ay, base + h, u * ay + v * ax], shape = pitched ? [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => { const q = P(u, v, 0); return [q[0], q[2]]; }) : pts;
    shape.forEach((p, i) => {
      const q = shape[(i + 1) % shape.length], a = [p[0], base - 1.5, p[1]], b = [q[0], base - 1.5, q[1]], c = [q[0], base + eave, q[1]], d = [p[0], base + eave, p[1]];
      // Whole window bays between corners and whole floors below the eaves.
      // Negative V is the foundation below the lowest surveyed corner.
      const width = Math.hypot(q[0]-p[0], q[1]-p[1]);
      const bays = width < 1.9 ? 0 : Math.round(width / 3.1);
      const floors = Math.max(1, Math.round(eave / 2.9)), bottom = -1.5 * floors / eave;
      tri(a,c,b,wall,[0,bottom,bays,floors,bays,bottom]);
      tri(a,d,c,wall,[0,bottom,0,floors,bays,floors]);
    });
    if (pitched) {
      const m = (v0 + v1) / 2, long = u1 - u0 >= v1 - v0, o = 0.35;
      const [a, b, c, d] = [P(u0 - o, v0 - o, eave - 0.15), P(u1 + o, v0 - o, eave - 0.15), P(u1 + o, v1 + o, eave - 0.15), P(u0 - o, v1 + o, eave - 0.15)];
      const hip = r > 0.55 ? 0.28 * Math.min(u1 - u0, v1 - v0) : 0;
      if (long) {
        const s = P(u0 - o + hip, m, top), t = P(u1 + o - hip, m, top);
        tri(a, t, b, roof); tri(a, s, t, roof); tri(c, s, d, roof); tri(c, t, s, roof); tri(d, s, a, hip ? roof : wall); tri(b, t, c, hip ? roof : wall);
      } else {
        const k = (u0 + u1) / 2, s = P(k, v0 - o + hip, top), t = P(k, v1 + o - hip, top);
        tri(b, s, t, roof); tri(b, t, c, roof); tri(d, t, s, roof); tri(d, s, a, roof); tri(a, s, b, hip ? roof : wall); tri(c, t, d, hip ? roof : wall);
      }
    } else {
      const flat = pts.flat(), ix = earcut(flat);
      for (let i = 0; i < ix.length; i += 3) {
        const q = [0, 1, 2].map((k) => [pts[ix[i + k]][0], base + eave, pts[ix[i + k]][1]]);
        const up = (q[1][2] - q[0][2]) * (q[2][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[2][2] - q[0][2]);
        up > 0 ? tri(q[0], q[1], q[2], roof) : tri(q[0], q[2], q[1], roof);
      }
    }
  }
  return { pos: new Float32Array(pos), nor: new Int8Array(nor), col: new Uint8Array(col), facade: new Float32Array(facade), count: todo.length };
}

async function build({ level, e: west, n: south, month, sun }, region) {
  await ready;
  const s = [1, 4, 16][level], px = 1000, M = level ? 8 : 56, W = px + 2 * M, size = px * s, north = south + size;
  const e = west - M * s, n = north + M * s;               // north-west corner with margin
  const pal = palette(month), t0 = performance.now();
  const [dtm, first, g50, crop, tiles, forest] = region
    ? [null, null, region, null, localFeatures(region,west,north,size,M*s,level)]
    : await Promise.all([
    level ? null : lidarWindow("dtm", e, n, W), level ? null : lidarWindow("dsm_first", e, n, W),
    coarse(ground50, "ground50.nvpk", e, n, W, s), coarse(crops20, "crops20.nvpk", e, n, W, s),
    features(west, north, size, [15, 13, 11][level], M * s),
    level ? null : forestSquare(local,west,south),
  ]);
  const t1 = performance.now(), H = dtm ?? new Float32Array(W * W), C = new Float32Array(W * W), cls = new Uint8Array(W * W);
  let surveyed = 0;
  const jag = [9, 12, 20][level], cropAt = (E, N) => { const i = Math.floor(E / 20) - crop.x, j = Math.floor((700000 - N) / 20) - crop.y, v = crop.a[Math.max(0, Math.min(crop.c - 1, j)) * crop.c + Math.max(0, Math.min(crop.c - 1, i))]; return v === v ? Math.round(v) : 0; };
  for (let j = 0, k = 0; j < W; j++) {
    const N = n - (j + 0.5) * s;
    for (let i = 0; i < W; i++, k++) {
      const E = e + (i + 0.5) * s;
      const got = !region && !level && H[k] === H[k] && H[k] > -100;
      if (!got) H[k] = ground(g50, E, N); else surveyed++;
      let c = region ? 1 : cropAt(E + jag * noise(E / 23, N / 23) + jag * 0.5 * noise(E / 7 + 91, N / 7), N + jag * noise(E / 23 + 57, N / 23 + 31) + jag * 0.5 * noise(E / 7, N / 7 + 17));
      cls[k] = c; if (got && c === 0 && H[k] <= 0.9) H[k] = 0;            // the sea, whatever the tide on survey day
      const f = first ? first[k] : NaN;
      if (got && f === f && f > -100) { const v = f - H[k]; C[k] = v > 0.6 && v < 330 ? v : 0; }
      else C[k] = c === 12 ? 9 + 5 * noise(E / (6 * s), N / (6 * s)) + 2.5 * noise(E / (2.3 * s), N / (2.3 * s)) : 0;
    }
  }
  const over = paint(tiles, e, n, W, s, level, pal), mask = new Uint8Array(W * W);
  let regionCover;
  if (region) {
    const cv = new OffscreenCanvas(W,W), ctx = cv.getContext("2d");
    for (const o of each(tiles,"landuse")) {
      const kind = o.p.cover ?? (o.p.field ? 1 : 0);
      if (!kind) continue;
      ctx.beginPath();
      for (const ring of o.f.loadGeometry()) ring.forEach((q,i) => {
        const [x,y] = o.map(q);
        if (i) ctx.lineTo((x-e)/s,(n-y)/s); else ctx.moveTo((x-e)/s,(n-y)/s);
      });
      const type = o.p.leaf==="needleleaved" ? 2 : o.p.leaf==="mixed" ? 3 : 1;
      ctx.fillStyle = `rgb(${kind},${type},${fieldEvidence(o.p.field,o.p.kind)})`; ctx.fill("evenodd");
    }
    regionCover = ctx.getImageData(0,0,W,W).data;
    for (let k=0;k<cls.length;k++) if (regionCover[4*k+3]>245 && over[4*k+3]<245) {
      cls[k] = regionCover[4*k];
      if (cls[k]===10) C[k] = 1.75+noise((e+(k%W)*s)/3,(n-Math.floor(k/W)*s)/3);
      if (cls[k]===12) C[k] = 9+6*noise((e+(k%W)*s)/9,(n-Math.floor(k/W)*s)/9);
    }
  }
  const built = level ? null : houses(tiles, west, north, size, W, M, H, C, mask, month);

  // surface used for light and shadow: ground plus everything standing on it
  const S = new Float32Array(W * W);
  for (let k = 0; k < W * W; k++) S[k] = H[k] + C[k];
  const lit = new Uint8Array(W * W).fill(255);
  if (sun[1] > 0.01 && !level) {
    const f = Math.hypot(sun[0], sun[2]) || 1e-6, dx = sun[0] / f, dy = sun[2] / f, rise = Math.max(0.09, sun[1] / f);
    const steps = []; for (let d = 1.5; d < M && d * rise < 42; d += d < 12 ? 1.5 : 3.5) steps.push([Math.round(dy * d) * W + Math.round(dx * d), d * rise]);
    for (let j = M - 1; j <= W - M; j++) for (let i = M - 1, k = j * W + i; i <= W - M; i++, k++) {
      const h = S[k] + 0.6; let b = 0;
      for (let q = 0; q < steps.length; q++) { const v = S[k + steps[q][0]] - h - steps[q][1]; if (v > b) { b = v; if (b > 2) break; } }
      if (b > 0) lit[k] = 255 - Math.min(215, b * 110);
    }
  }
  const T = px * px, albedo = new Uint8Array(T * 4), relief = new Uint8Array(T * 4), tree = pal[12], residential = [132, 142, 92];
  for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
    const k = (j + M) * W + i + M, o = ((px - 1 - j) * px + i) * 4, E = west + (i + 0.5) * s, N = north - (j + 0.5) * s;
    const c = pal[cls[k]]; let r = c[0], g = c[1], b = c[2], ao = 1, water = cls[k] === 13 && !level ? 0 : cls[k] === 13 ? 1 : 0;
    if (cls[k] === 0 && H[k] <= 0.5) { water = 1; [r, g, b] = pal[13]; }
    if (cls[k] === 13 && !level) [r, g, b] = pal[1];
    if (cls[k] === 15) { const v = 0.5 + 0.5 * noise(E / 11, N / 11); r = residential[0] + 18 * v; g = residential[1] + 6 * v; b = residential[2] + 14 * v; }
    // broad tonal patches, so equal crops in neighbouring fields differ a little
    const patch = noise(E / 210, N / 210) * 0.075 + noise(E / 47, N / 47) * 0.045 + noise(E / 5, N / 5) * (level ? 0.02 : 0.05) + (level ? 0 : at(E | 0, N | 0) * 0.035);
    const q = 1 + patch; r *= q; g *= q; b *= q * (1 - patch * 0.4);
    const a = over[k * 4 + 3] / 255;
    if (a > 0) { r += (over[k * 4] - r) * a; g += (over[k * 4 + 1] - g) * a; b += (over[k * 4 + 2] - b) * a; if (a > 0.99 && over[k * 4 + 2] > over[k * 4] + 14) water = 1; }
    const h = C[k];
    if (mask[k]) { r = 120; g = 112; b = 102; } else if (h > 0.9 && !(water && h < 3)) {
      const v = 1 + noise(E / (7 * s), N / (7 * s)) * 0.13 + noise(E / (2.1 * s), N / (2.1 * s)) * 0.13 + noise(E / 60, N / 60) * 0.1, m = Math.min(1, h / 2);
      r += (tree[0] * v - r) * m; g += (tree[1] * v - g) * m; b += (tree[2] * v * 0.95 - b) * m; water = 0;
      ao = Math.max(0.5, Math.min(1.12, 0.92 + (h - (C[k - 3] + C[k + 3] + C[k - 3 * W] + C[k + 3 * W]) / 4) * 0.045));
    } else if (!level) {
      const near = Math.max(C[k - 2], C[k + 2], C[k - 2 * W], C[k + 2 * W]); if (near > 3) ao = 0.8;
    }
    albedo[o] = Math.max(0, Math.min(255, r)); albedo[o + 1] = Math.max(0, Math.min(255, g)); albedo[o + 2] = Math.max(0, Math.min(255, b)); albedo[o + 3] = lit[k];
    const Q = mask[k] ? H : S, lim = level ? 3 : 1.4;
    let nx = (Q[k - 1] - Q[k + 1]) / (2 * s), nz = (Q[k - W] - Q[k + W]) / (2 * s);
    nx = Math.max(-lim, Math.min(lim, nx)); nz = Math.max(-lim, Math.min(lim, nz)); const l = 1 / Math.hypot(nx, 1, nz);
    relief[o] = 127.5 + 127 * nx * l; relief[o + 1] = 127.5 + 127 * nz * l; relief[o + 2] = Math.min(255, ao * 200); relief[o + 3] = water ? 255 : 0;
  }
  // mesh: one height per 4 m, 50 m or 100 m of ground, with woodland lifted
  const cells = [250, 80, 160][level], step = size / cells, V = cells + 1, mesh = new Float32Array(V * V), bare = new Float32Array(V * V), cover = new Uint8Array(V * V);
  for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
    const x = Math.min(W - 1, Math.round(M + (i * step) / s)), y = Math.min(W - 1, Math.round(M + (j * step) / s)), k = y * W + x, v = j * V + i;
    let h = 0, top = 0, full = 0, sum = 0;
    if (level) { h = ground(g50, west + i * step, north - j * step); sum = 0; let q = 0; for (const d of [-3, 0, 3]) for (const f of [-3, 0, 3]) { sum += C[Math.max(0, Math.min(W * W - 1, k + d * W + f))]; q++; } full = level === 1 ? (sum / q) * 0.8 : (sum / q) * 0.6; }
    else {
      h = (H[k] + H[k - 1] + H[k - W] + H[k - W - 1]) / 4; let q = 0, hit = 0;
      for (let a = -8; a <= 8; a += 2) for (let b = -8; b <= 8; b += 2) { const c = mask[k + a * W + b] ? 0 : C[k + a * W + b]; q++; if (c > 3 && c < 48) { hit++; sum += c; } if (Math.abs(a) < 3 && Math.abs(b) < 3) top = Math.max(top, C[k + a * W + b]); }
      full = hit / q > 0.62 ? (sum / hit) * 0.72 * Math.min(1, (hit / q - 0.62) * 5) : 0;
    }
    bare[v] = h; mesh[v] = h + full; cover[v] = Math.min(255, top * 2);
  }
  // street lamps: along the roads of built-up places, or scattered over them when far away
  const lamps = [], town = new OffscreenCanvas(W, W), tg = town.getContext("2d", { willReadFrequently: true });
  for (const o of each(tiles, "landuse")) if (TOWN.has(o.p.kind) && o.f.type === 3) { tg.beginPath(); for (const r of o.f.loadGeometry()) r.forEach((q, i) => { const [E, N] = o.map(q); i ? tg.lineTo((E - e) / s, (n - N) / s) : tg.moveTo((E - e) / s, (n - N) / s); }); tg.fill("evenodd"); }
  const urban = tg.getImageData(0, 0, W, W).data, put = (x, z, up) => { const k = Math.round(z / s + M) * W + Math.round(x / s + M); lamps.push(x, H[k] + up, z, hash(x * 3, z * 5)); };
  if (level) { const gap = [0, 62, 170][level]; for (let z = gap / 2; z < size; z += gap) for (let x = gap / 2; x < size; x += gap) { const u = x + (hash(west + x, z) - 0.5) * gap * 0.95, v = z + (hash(x, south + z) - 0.5) * gap * 0.95; if (u >= 0 && v >= 0 && u < size && v < size && urban[(Math.round(v / s + M) * W + Math.round(u / s + M)) * 4 + 3] > 90) put(u, v, 7); } }
  else for (const o of each(tiles, "roads")) if (!o.p.is_tunnel && (o.p.kind === "minor_road" || o.p.kind === "major_road" || o.p.kind === "highway")) for (const line of o.f.loadGeometry()) {
    let left = 12; for (let i = 1; i < line.length; i++) { const a = o.map(line[i - 1]), b = o.map(line[i]), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6; for (; left < l; left += 36) { const t = left / l, side = (lamps.length / 4) % 2 ? 4 : -4, x = a[0] + (b[0] - a[0]) * t - west + ((b[1] - a[1]) / l) * side, z = north - a[1] - (b[1] - a[1]) * t + ((b[0] - a[0]) / l) * side; if (x < 0 || z < 0 || x >= size || z >= size) continue;
      const k = Math.round(z + M) * W + Math.round(x + M); let near = urban[k * 4 + 3] > 90; for (let d = 9; d < 34 && !near; d += 8) near = mask[k + d] || mask[k - d] || mask[k + d * W] || mask[k - d * W]; if (near) put(x, z, 6); } left -= l; }
  }
  // where there is a roof to land a present on
  const roof = level ? null : new Uint8Array(V * V);
  if (roof) for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) { const k = Math.min(W - 3, M + j * 4) * W + Math.min(W - 3, M + i * 4); roof[j * V + i] = mask[k] || mask[k - 2] || mask[k + 2] || mask[k - 2 * W] || mask[k + 2 * W] ? 1 : 0; }
  // Retain a small north-first copy for nearby crops. CROME perennial
  // cover includes isolated trees. Only a mapped orchard gets fruit.
  const crops=level ? null : new Uint8Array(250*250);
  if (crops) {
    tg.clearRect(0,0,W,W);
    for (const o of each(tiles,"landuse")) if (o.p.kind==="orchard" && o.f.type===3) {
      tg.beginPath();
      for (const ring of o.f.loadGeometry()) ring.forEach((q,i)=>{
        const [x,y]=o.map(q);
        if (i) tg.lineTo(x-e,n-y); else tg.moveTo(x-e,n-y);
      });
      tg.fill("evenodd");
    }
    const orchard=tg.getImageData(0,0,W,W).data;
    for (let j=0;j<250;j++) for (let i=0;i<250;i++) {
      const k=(M+4*j+2)*W+M+4*i+2;
      if (mask[k] || urban[4*k+3] || over[4*k+3]) continue;
      if (orchard[4*k+3]>240) crops[j*250+i]=ORCHARD;
      else if (!region && C[k]<2.5) crops[j*250+i]=cls[k];
    }
  }
  // individual trees and hedge bushes at local maxima of the canopy
  const trees = [], forms = [];
  if (!level && (region || surveyed > 1000)) for (let j = 0; j < px; j += 6) for (let i = 0; i < px; i += 6) {
    let best = 1.5, bk = -1;
    for (let y = j; y < j + 6; y++) for (let x = i; x < i + 6; x++) { const k = (y + M) * W + x + M; if (C[k] > best && !mask[k]) { best = C[k]; bk = k; } }
    if (bk < 0 || best > 45) continue;
    if (best > C[bk - 2] + 14 && best > C[bk + 2] + 14) continue;                          // wires and masts
    if (best > 3 && (C[bk - 3] > best || C[bk + 3] > best || C[bk - 3 * W] > best || C[bk + 3 * W] > best)) continue;
    if (mask[bk - 2] || mask[bk + 2] || mask[bk - 2 * W] || mask[bk + 2 * W]) continue;
    const a = over[bk * 4 + 3], x = (bk % W) - M + 0.5, z = Math.floor(bk / W) - M + 0.5;
    if (a > 240 && best < 4) continue;                                                      // vehicles on roads
    if (x>=size || z>=size) continue;
    const E = west+x, N = north-z;
    const type = region ? regionCover[bk*4+1] : forestType(forest,E,N);
    if (type===8) continue; // inventory records clearance after the survey
    trees.push(x, H[bk], z, best);
    const orchard=crops[Math.floor(z/4)*250+Math.floor(x/4)]===ORCHARD;
    forms.push(orchard && best>2 ? 6 : form(type,best,hash(E,N)));
  }
  let fineH = null, fineLo = 0;
  if (!level) {
    let lo = 1e9; for (let j = 0; j <= px; j++) for (let i = 0; i <= px; i++) { const h = H[(M + j) * W + M + i]; if (h < lo) lo = h; }
    fineLo = Math.floor(lo) - 2; fineH = new (region ? Uint32Array : Uint16Array)((px + 1) * (px + 1));
    for (let j = 0, v = 0; j <= px; j++) for (let i = 0; i <= px; i++, v++) { const k = (M + j) * W + M + i; fineH[v] = Math.max(0, Math.min(region ? 4294967295 : 65535, Math.round(((H[k] + H[k - 1] + H[k - W] + H[k - W - 1]) / 4 - fineLo) * 100))); }
  }
  const grazing = level ? null : grazingGrid(W,M,cls,regionCover,over,urban,mask,C);
  const out = { crops, grazing, fine: fineH, fineLo, mesh, bare, cover, cells, step, albedo, relief, trees: new Float32Array(trees), forms: new Uint8Array(forms), lamps: new Float32Array(lamps), roof, built, surveyed: surveyed / (W * W), ms: [t1 - t0, performance.now() - t1] };
  return out;
}

/** The pilot's paper chart: roads, railways, water, woods and names, from the same map. */
async function chart({ e, n, size, px, pins }) {
  const s = size / px, north = n + size, tiles = await features(e, north, size, 12, 0), cv = new OffscreenCanvas(px, px), g = cv.getContext("2d");
  g.fillStyle = "#efe6cf"; g.fillRect(0, 0, px, px);
  const path = (o) => { g.beginPath(); for (const r of o.f.loadGeometry()) r.forEach((q, i) => { const [E, N] = o.map(q); i ? g.lineTo((E - e) / s, (north - N) / s) : g.moveTo((E - e) / s, (north - N) / s); }); };
  const c = await (await ready, coarse(crops20, "crops20.nvpk", e, north, px, s)), h = await coarse(ground50, "ground50.nvpk", e, north, px, s), im = g.getImageData(0, 0, px, px);
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const E = e + x * s, N = north - y * s, k = (y * px + x) * 4, v = c.a[(Math.floor((700000 - N) / 20) - c.y) * c.c + Math.floor(E / 20) - c.x], a = ground(h, E, N), sh = 1 + Math.max(-0.16, Math.min(0.13, (a - ground(h, E - 90, N + 90)) * 0.014));
    const t = Math.min(1, a / 280), b = v === 12 ? [184, 200, 150] : [240 - 14 * t, 231 - 26 * t, 208 - 48 * t]; for (let i = 0; i < 3; i++) im.data[k + i] = b[i] * sh;
  }
  g.putImageData(im, 0, 0); g.lineJoin = g.lineCap = "round";
  for (const o of each(tiles, "water")) { path(o); if (o.f.type === 3) { g.fillStyle = "#8fb6c4"; g.fill("evenodd"); } else if (o.f.type === 2) { g.strokeStyle = "#7ba6b8"; g.lineWidth = o.p.kind === "river" ? 2.2 : 1; g.stroke(); } }
  const roads = [...each(tiles, "roads")];
  for (const [kind, w, col] of [["major_road", 2.4, "#b5613f"], ["highway", 5, "#40607a"]]) for (const o of roads) if (o.p.kind === kind) { path(o); g.strokeStyle = col; g.lineWidth = w; g.stroke(); }
  for (const o of roads) if (o.p.kind === "rail") { path(o); g.strokeStyle = "#26231f"; g.lineWidth = 1.7; g.stroke(); g.setLineDash([2, 7]); g.lineWidth = 5; g.stroke(); g.setLineDash([]); }
  const used = []; g.textAlign = "center"; g.lineWidth = 3.5; g.strokeStyle = "rgba(243,235,214,.85)"; g.fillStyle = "#26231f";
  for (const o of [...each(tiles, "places")].sort((a, b) => (b.p.population_rank ?? 0) - (a.p.population_rank ?? 0))) {
    const r = o.p.population_rank ?? 0, [E, N] = o.map(o.f.loadGeometry()[0][0]), x = (E - e) / s, y = (north - N) / s; if (!o.p.name || x < 30 || y < 20 || x > px - 30 || y > px - 12) continue;
    const z = r > 8 ? 23 : r > 6 ? 18 : 14; g.font = `${r > 8 ? 600 : 400} ${z}px Optima, "Gill Sans", Candara, sans-serif`; const w = g.measureText(o.p.name).width / 2 + 5, box = [x - w, y - z, x + w, y + 6];
    if (used.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue; used.push(box); g.strokeText(o.p.name, x, y); g.fillText(o.p.name, x, y);
  }
  g.strokeStyle = "#b3261e"; g.lineWidth = 3; g.font = '600 20px Optima, "Gill Sans", Candara, sans-serif';
  for (const { E, N, label } of pins) { const x = (E - e) / s, y = (north - N) / s; g.beginPath(); g.arc(x, y, 17, 0, 7); g.stroke(); g.fillStyle = "#b3261e"; g.beginPath(); g.arc(x + 17, y - 17, 13, 0, 7); g.fill(); g.fillStyle = "#fff"; g.fillText(label, x + 17, y - 10); }
  return cv.transferToImageBitmap();
}

/** Ground height under each point of a line, from the 1 m survey where there is one. Sent back in parts. */
async function profile({ key, pts }) {
  await ready;
  const n = pts.length / 2;
  for (let a = 0; a < n; ) {
    let b = a, x0 = pts[a * 2], x1 = x0, y0 = pts[a * 2 + 1], y1 = y0;
    while (b < n) { const x = pts[b * 2], y = pts[b * 2 + 1]; if (Math.max(x1, x) - Math.min(x0, x) > 380 || Math.max(y1, y) - Math.min(y0, y) > 380) break; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); b++; }
    const e = Math.floor(x0) - 3, nn = Math.ceil(y1) + 3, w = Math.max(Math.ceil(x1) - e, nn - Math.floor(y0)) + 4, out = new Float32Array(b - a);
    let H = null; try { H = await lidarWindow("dtm", e, nn, w); } catch (err) { H = null; }
    let g50 = null;
    for (let i = a; i < b; i++) {
      const fx = pts[i * 2] - e - 0.5, fy = nn - pts[i * 2 + 1] - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy, k = iy * w + ix;
      let h = H ? (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + w] * (1 - u) + H[k + w + 1] * u) * v : NaN;
      if (!(h === h) || h < -100) { g50 ??= await coarse(ground50, "ground50.nvpk", e, nn, w, 1); h = ground(g50, pts[i * 2], pts[i * 2 + 1]); }
      out[i - a] = h;
    }
    self.postMessage({ profile: { key, from: a, heights: out, done: b >= n }, stats: { ...stats, bound: fine.dtm.bound } }, [out.buffer]);
    a = b;
  }
}

let region = null;
self.onmessage = async ({ data }) => {
  if ("region" in data) { region = data.region; return; }
  try {
    if (data.chart) { const image = await chart(data.chart); self.postMessage({ chart: image, key: data.chart.key }, [image]); return; }
    if (data.profile) return void (await profile(data.profile));
    const out = await build(data,region), give = [out.mesh, out.bare, out.cover, out.albedo, out.relief, out.trees, out.forms]; if (out.fine) give.push(out.fine,out.grazing,out.crops);
    if (out.built) give.push(out.built.pos, out.built.nor, out.built.col, out.built.facade);
    self.postMessage({ id: data.id, out, stats: { ...stats, bound: fine.dtm.bound } }, [...new Set(give.map((a) => a.buffer))]);
  } catch (e) {
    self.postMessage({ id: data.id, error: String(e?.stack ?? e) });
  }
};
