import { databaseName } from "./storage.js";
// The rides you have done, kept in this browser so that any of them can be saved as a file later.
// They live in IndexedDB, beside your own roads and models. Nothing in this file talks to a server.
import { activeSeconds, Recorder } from "./export.js";

const FIELDS = ["t", "lat", "lon", "ele", "dist", "speed", "power", "cadence", "heart", "grade", "temp"], ok = Number.isFinite;

// Optional pose and active seconds add 16 bytes per sample. Keep full precision for activity exports.
const MOTION = ["elapsed", "lane", "lean", "crank"];

/** A ride's samples as one column of numbers per reading, with NaN where nothing was measured: about 375 kB for an hour with motion. */
export function pack(rec) {
  const n = rec.samples.length, cols = {};
  for (const k of FIELDS) { const a = (cols[k] = new Float64Array(n)); for (let i = 0; i < n; i++) { const v = rec.samples[i][k]; a[i] = ok(v) ? v : NaN; } }
  for (const k of MOTION) if (ok(rec.samples[0]?.[k])) cols[k] = Float32Array.from(rec.samples, s => s[k] ?? NaN);
  return cols;
}
/** The recorder a stored ride came from, good for toFIT, toTCX, toGPX and summary. */
export function revive(ride, track) {
  const rec = new Recorder({ name: ride.name, sport: ride.sport, virtual: ride.virtual, startedAt: ride.startedAt }), n = track.cols.t.length;
  const fields = [...FIELDS, ...MOTION];
  for (let i = 0; i < n; i++) { const s = {}; for (const k of fields) { const v = track.cols[k]?.[i]; if (ok(v)) s[k] = v; } rec.samples.push(s); }
  rec.marks = track.marks.map((m) => ({ ...m })); rec.from = n ? rec.samples[n - 1].dist : NaN; return rec;
}

// ---- Keeping them -------------------------------------------------------------------------------
// Two stores: "rides" holds a line about each ride, for the list; "tracks" holds its samples, read only when a file is asked for.
const RIDES = "rides", TRACKS = "tracks", STORES = [RIDES, TRACKS], memory = { [RIDES]: new Map(), [TRACKS]: new Map() }, kept = typeof indexedDB !== "undefined"; let opened;
const asked = (r) => new Promise((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(Error("Close the other tabs with this app open, then try again.")); });
/** The database is opened at whatever version it has, and raised only to add the stores of this file. */
function database() {
  return (opened ??= (async () => {
    const lacks = (db) => STORES.some((s) => !db.objectStoreNames.contains(s));
    const name = await databaseName();
    const at = (v) => { const r = indexedDB.open(name, v); r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: "id" }); }; return asked(r); };
    let db = await at();
    for (let i = 0; i < 5 && lacks(db); i++) { const v = db.version + 1; db.close(); db = await at(v).catch((e) => { if (e.name === "VersionError") return at(); throw e; }); }   /* another part of the app may raise it at the same moment */
    if (lacks(db)) { db.close(); throw Error("the database could not be prepared"); }
    db.onversionchange = () => { db.close(); opened = null; }; return db;
  })().catch((e) => { opened = null; throw Error(`Your rides cannot be kept in this browser (${e.message}). A private window may not allow it.`); }));
}
/** One transaction over the stores named; act gets them in that order and returns the requests whose results are wanted. */
async function work(names, mode, act) {
  if (!kept) return act(...names.map((n) => mock(memory[n]))).map((r) => r.result);
  const t = (await database()).transaction(names, mode), done = new Promise((yes, no) => { t.oncomplete = yes; t.onabort = t.onerror = () => no(Error(t.error?.name === "QuotaExceededError" ? "There is no room left to keep this ride. Remove some you no longer need." : `The ride could not be kept (${t.error?.message}).`)); });
  const rs = act(...names.map((n) => t.objectStore(n))); await done; return rs.map((r) => r.result);
}
/** In Node there is no IndexedDB: the tests use plain Maps behind the same four calls. */
const mock = (m) => ({ put: (d) => ({ result: void m.set(d.id, structuredClone(d)) }), get: (id) => ({ result: structuredClone(m.get(id)) }), delete: (id) => ({ result: void m.delete(id) }), getAll: () => ({ result: [...m.values()].map((d) => structuredClone(d)) }) });

/** Keep a ride, or keep it again as it grows: the same recorder always lands on the same entry. Returns the line kept about it.
 *  about: { route: { id, name }, complete, partial, results } with results as the game gives them (name, time, watts, whole). */
export async function keep(rec, about = {}) {
  if (!rec?.samples?.length) throw Error("Nothing has been recorded yet.");
  const id = "ride-" + rec.startedAt, sum = rec.summary(), round = (v, d = 0) => (ok(v) ? +v.toFixed(d) : null);
  const ride = {
    id, startedAt: rec.startedAt, saved: Date.now(), name: rec.name, sport: rec.sport, virtual: rec.virtual, routeId: about.route?.id ?? null, s0: round(about.s0 ?? 0, 1), day: about.day ?? null, complete: !!about.complete, partial: !!about.partial,
    km: round(sum.km, 2), moving: round(sum.moving), time: round(sum.time), climb: round(sum.climb), watts: round(sum.avgPower), np: round(sum.np), heart: round(sum.avgHeart), kj: round(sum.kj),
    results: (about.results ?? []).map((r) => ({ name: r.name, time: round(r.time, 1), watts: round(r.watts), whole: !!r.whole })),
  };
  await work(STORES, "readwrite", (rides, tracks) => [rides.put(ride), tracks.put({ id, marks: rec.marks.map((m) => ({ ...m })), cols: pack(rec) })]);
  return ride;
}
/** The line about each ride, newest first. The samples are not read. */
export async function list() { const [all] = await work([RIDES], "readonly", (rides) => [rides.getAll()]); return (all ?? []).sort((a, b) => b.startedAt - a.startedAt); }
/** One ride as a recorder, or null if it is no longer kept. */
export async function load(id) { const [ride, track] = await work(STORES, "readonly", (rides, tracks) => [rides.get(id), tracks.get(id)]); return ride && track ? revive(ride, track) : null; }
/** How far a ride had got at each second of riding, in metres from where it started. Pauses are closed up, as the ride clock does. */
export function trace(rec) {
  const S = rec.samples, out = S.length ? [S[0].dist] : []; let clock = 0;
  for (let i = 1; i < S.length; i++) {
    const dt = activeSeconds(S[i - 1], S[i]), a = S[i - 1].dist, b = S[i].dist; if (!dt) continue;
    while (out.length <= clock + dt + 1e-9) out.push(a + (b - a) * ((out.length - clock) / dt)); clock += dt;
  }
  return out;
}
/** A past ride to race against: { id, name, routeId, s0, trace, time }, or null if it is no longer kept or too short to race. */
export async function rival(id) {
  const [ride, track] = await work(STORES, "readonly", (rides, tracks) => [rides.get(id), tracks.get(id)]); if (!ride || !track || !ride.routeId) return null;
  const tr = trace(revive(ride, track)); return tr.length > 10 ? { id, name: ride.name, startedAt: ride.startedAt, routeId: ride.routeId, s0: ride.s0 ?? 0, trace: tr, time: tr.length - 1 } : null;
}
export async function remove(id) { await work(STORES, "readwrite", (rides, tracks) => [rides.delete(id), tracks.delete(id)]); }
