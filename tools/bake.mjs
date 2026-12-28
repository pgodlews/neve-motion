#!/usr/bin/env node
// Works out the heights along a route beforehand and keeps them in its file, so that the page need not survey the road while
// you wait: a 200 km stage would take minutes and hundreds of megabytes.
//
//     node tools/bake.mjs tdf-2014-stage-1        one route, or several ids
//     node tools/bake.mjs --missing               every route file that has no heights, or whose line has changed since
//     node tools/bake.mjs --all                   every route file
//     node tools/bake.mjs --shelter <ids|--all>   only the wind shelter (or --heights: only the heights)
//
// It reads the same 1 m LiDAR ground the page reads (from Hugging Face, only the pieces under the line), falls back to the
// 50 m ground in web/data where there is no survey, and cleans the heights with the page's own code (web/js/route.js).
// Written to the file: "heights": { step, n, cm } (every 2 m, centimetres, the first whole and the rest as differences),
// and "climb", "high", "steepest" and "surveyed" (the share of the line that had 1 m ground) for the menu.
//
// It also works out how sheltered the road is from each of sixteen wind directions, every 20 m, with the model of neve-roads
// (web/js/shelter.js): for that it reads the ground, the first-return surface and the vegetation height 110 m to each side.
// Written to the file: "shelter": { step, of, b64 } (sixteen bytes a place, 200 = all of the wind arrives, 255 = unknown).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import init, * as wasm from "../web/neve/wasm/neve_wasm.js";
import { source, LIDAR, stats } from "../web/js/io.js";
import { Raster } from "../web/js/grid.js";
import { square } from "../web/js/geo.js";
import { Route } from "../web/js/route.js";
import { SECTORS, MISSING, REACH, sectors } from "../web/js/shelter.js";

const here = path.dirname(fileURLToPath(import.meta.url)), web = path.join(here, "..", "web"), routes = path.join(web, "routes");
await init({ module_or_path: fs.readFileSync(path.join(web, "neve", "wasm", "neve_wasm_bg.wasm")) });

/** The packs in web/data, read from disk as the page reads them over HTTP. */
const disk = { kind: "background", async range(file, start, end) { const fd = await fs.promises.open(path.join(web, "data", file)); try { const size = (await fd.stat()).size, n = Math.max(0, Math.min(end, size) - start), bytes = new Uint8Array(n); await fd.read(bytes, 0, n, start); return { bytes, size }; } finally { await fd.close(); } } };
const lidar = source(LIDAR, "LiDAR"), dtm = new Raster(lidar, wasm, { step: 1, headGuess: 42000, keep: 400 }), top = new Raster(lidar, wasm, { step: 1, headGuess: 42000, keep: 400 }), veg = new Raster(lidar, wasm, { step: 1, headGuess: 42000, keep: 400 }), ground50 = new Raster(disk, wasm, { step: 50, headGuess: 300000 });

// As in web/js/tile-worker.js: a window of the 1 m ground, and the 50 m ground under what it lacks.
async function lidarWindow(e, n, w, r = dtm, layer = "dtm") {
  const out = new Float32Array(w * w).fill(NaN), jobs = [];
  for (let E = Math.floor(e / 10000) * 10000; E < e + w; E += 10000) for (let N = Math.floor((n - w) / 10000) * 10000; N < n; N += 10000) { const s = square(E, N); if (s) jobs.push(r.paste(`compact/${layer}/${s}.nvpk`, E, N + 10000, out, e, n, w, w)); }
  await Promise.all(jobs); return out;
}
async function coarse(e, n, w) {
  const S = 50, x = Math.floor(e / S) - 1, y = Math.floor((700000 - n) / S) - 1, c = Math.ceil(w / S) + 4, a = new Float32Array(c * c).fill(NaN);
  await ground50.paste("ground50.nvpk", 0, 700000, a, x * S, 700000 - y * S, c, c); return { a, c, x, y, S };
}
function ground(g, E, N) {
  const fx = Math.max(0, Math.min(g.c - 1.001, E / g.S - 0.5 - g.x)), fy = Math.max(0, Math.min(g.c - 1.001, (700000 - N) / g.S - 0.5 - g.y));
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * g.c + i, q = (t) => (t === t ? t : 0);
  return (q(g.a[k]) * (1 - u) + q(g.a[k + 1]) * u) * (1 - v) + (q(g.a[k + g.c]) * (1 - u) + q(g.a[k + g.c + 1]) * u) * v;
}

const windows = new Map();                                        // a lap is surveyed once, however often it is ridden
async function bake(id) {
  const file = path.join(routes, id + ".json"), doc = JSON.parse(fs.readFileSync(file, "utf8")); delete doc.heights;
  const route = new Route(doc), n = route.n, E = route.E, N = route.N, t0 = Date.now(), b0 = stats.bytes; let fine = 0, said = 0;
  for (let a = 0; a < n; ) {
    let b = a, x0 = E[a], x1 = x0, y0 = N[a], y1 = y0;
    while (b < n) { const x = E[b], y = N[b]; if (Math.max(x1, x) - Math.min(x0, x) > 380 || Math.max(y1, y) - Math.min(y0, y) > 380) break; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); b++; }
    const e = Math.floor(x0) - 3, nn = Math.ceil(y1) + 3, w = Math.max(Math.ceil(x1) - e, nn - Math.floor(y0)) + 4, out = new Float32Array(b - a), key = e + ":" + nn + ":" + w;
    let win = windows.get(key);
    if (!win) {
      let H = null; for (let tries = 0; tries < 4 && !H; tries++) { try { H = await lidarWindow(e, nn, w); } catch (err) { if (tries === 3) throw Error(`${id}: the ground at ${e}, ${nn} could not be read (${err.message})`); await new Promise((ok) => setTimeout(ok, 2000 * (tries + 1))); } }
      windows.set(key, (win = { H, g50: null })); if (windows.size > 500) windows.delete(windows.keys().next().value);
    }
    for (let i = a; i < b; i++) {
      const fx = E[i] - e - 0.5, fy = nn - N[i] - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy, k = iy * w + ix, H = win.H;
      let h = (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + w] * (1 - u) + H[k + w + 1] * u) * v;
      if (!(h === h) || h < -100) { win.g50 ??= await coarse(e, nn, w); h = ground(win.g50, E[i], N[i]); } else fine++;
      out[i - a] = h;
    }
    route.heights(a, out); a = b;
    if (Date.now() - said > 15000) { said = Date.now(); console.log(`   ${id}: ${((a / n) * 100).toFixed(0)}% surveyed, ${((stats.bytes - b0) / 1e6).toFixed(0)} MB read`); }
  }
  if (route.ready < n) throw Error(`${id}: the survey stopped at ${route.ready} of ${n}`);
  for (let i = 0; i < n; i++) if (!(route.z[i] === route.z[i])) throw Error(`${id}: no height at point ${i}`);
  doc.heights = route.pack(2); doc.climb = Math.round(route.climb); doc.high = Math.round(route.high); doc.steepest = +route.steepest.toFixed(3); doc.surveyed = +(fine / n).toFixed(3);
  if (!new Route(doc).baked) throw Error(`${id}: the heights written do not read back`);
  if (JSON.stringify(JSON.parse(fs.readFileSync(file, "utf8")).line) !== JSON.stringify(doc.line)) throw Error(`${id}: the route was rebuilt meanwhile, nothing written`);
  fs.writeFileSync(file, JSON.stringify(doc));
  console.log(`${id}: ${(route.length / 1000).toFixed(1)} km, ${doc.climb} m of climbing, top ${doc.high} m, steepest ${(doc.steepest * 100).toFixed(0)}%, ${(doc.surveyed * 100).toFixed(0)}% on 1 m ground, ${((stats.bytes - b0) / 1e6).toFixed(0)} MB read in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

/** Tries a read of the survey a few times: a long course is hundreds of requests. */
async function patient(what, read) {
  for (let tries = 0; ; tries++) { try { return await read(); } catch (err) { if (tries === 3) throw Error(`${what} could not be read (${err.message})`); await new Promise((ok) => setTimeout(ok, 2000 * (tries + 1))); } }
}

const EVERY = 20, known = new Map();                              // a place passed on every lap is worked out once
async function lee(id) {
  const file = path.join(routes, id + ".json"), doc = JSON.parse(fs.readFileSync(file, "utf8")), route = new Route(doc), K = route.sites(EVERY), E = route.E, N = route.N;
  const table = new Uint8Array(K * SECTORS).fill(MISSING), t0 = Date.now(), b0 = stats.bytes, M = REACH + 2; let said = 0, sum = 0, count = 0, blank = 0;
  for (let a = 0; a < K; ) {
    let b = a, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, fresh = 0;
    while (b < K) { const i = route.site(b, EVERY), x = E[i], y = N[i]; if (b > a && (Math.max(x1, x) - Math.min(x0, x) > 400 || Math.max(y1, y) - Math.min(y0, y) > 400)) break; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); if (!known.has(Math.floor(x) + ":" + Math.floor(y))) fresh++; b++; }
    const e = Math.floor(x0) - M, nn = Math.ceil(y1) + M + 1, w = Math.max(Math.ceil(x1) + M + 1 - e, nn - (Math.floor(y0) - M));
    const [G, S, V] = fresh ? await patient(`${id}: the survey at ${e}, ${nn}`, () => Promise.all([lidarWindow(e, nn, w), lidarWindow(e, nn, w, top, "dsm_first"), lidarWindow(e, nn, w, veg, "vom")])) : [];
    for (let k = a; k < b; k++) {
      const i = route.site(k, EVERY), cx = Math.floor(E[i]), cy = Math.floor(N[i]), key = cx + ":" + cy; let row = known.get(key);
      if (!row) {
        const px = cx - e, py = nn - 1 - cy, ground = G[py * w + px]; row = new Uint8Array(SECTORS).fill(MISSING);
        if (ground === ground && ground > -100) sectors(ground, (dx, dy, c) => { const q = (py - dy) * w + px + dx; c[0] = G[q]; c[1] = S[q]; c[2] = V[q]; }, row);
        known.set(key, row); if (known.size > 400000) known.delete(known.keys().next().value);
      }
      table.set(row, k * SECTORS); for (const v of row) if (v === MISSING) blank++; else { sum += v / 200; count++; }
    }
    a = b;
    if (Date.now() - said > 15000) { said = Date.now(); console.log(`   ${id}: shelter ${((a / K) * 100).toFixed(0)}%, ${((stats.bytes - b0) / 1e6).toFixed(0)} MB read`); }
  }
  const now = JSON.parse(fs.readFileSync(file, "utf8")); if (JSON.stringify(now.line) !== JSON.stringify(doc.line)) throw Error(`${id}: the route was rebuilt meanwhile, nothing written`);
  now.shelter = { step: EVERY, of: route.n, b64: Buffer.from(table).toString("base64") };
  if (!new Route(now).shelter) throw Error(`${id}: the shelter written does not read back`);
  fs.writeFileSync(file, JSON.stringify(now));
  console.log(`${id}: shelter at ${K} places, ${count ? ((sum / count) * 100).toFixed(0) : "?"}% of the wind arrives on average, ${((blank / (K * SECTORS)) * 100).toFixed(1)}% unknown, ${((stats.bytes - b0) / 1e6).toFixed(0)} MB read in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

const args = process.argv.slice(2), all = fs.readdirSync(routes).filter((f) => f.endsWith(".json") && f !== "index.json").map((f) => f.slice(0, -5)).sort();
const has = (id) => { const doc = JSON.parse(fs.readFileSync(path.join(routes, id + ".json"), "utf8")), r = new Route(doc); return { heights: !!doc.heights && r.baked, shelter: !!r.shelter }; };
const missing = args.includes("--missing"), want = { heights: !args.includes("--shelter"), shelter: !args.includes("--heights") };
const ids = args.includes("--all") ? all : missing ? all.filter((id) => { const h = has(id); return (want.heights && !h.heights) || (want.shelter && !h.shelter); }) : args.filter((a) => !a.startsWith("--"));
if (!ids.length) { console.log(missing ? "Every route has its heights and its shelter." : "usage: node tools/bake.mjs [--shelter | --heights] <id>... | --missing | --all"); process.exit(0); }
let failed = 0;
for (const id of ids) {
  try { const h = missing ? has(id) : { heights: false, shelter: false }; if (want.heights && !h.heights) await bake(id); if (want.shelter && !h.shelter) await lee(id); }
  catch (e) { failed++; console.error(String(e.message ?? e)); }
}
process.exit(failed ? 1 : 0);
