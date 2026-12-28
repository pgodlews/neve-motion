import { preference } from "./storage.js";
// The game on top of the ride: timed climbs, your best times and their ghosts, pacers to chase, badges.
// Everything here is kept in this browser (localStorage); nothing is sent anywhere.
import { appearance } from "./appearance.js";
import { STEP } from "./route.js";
import { Rider } from "./rider.js";
import { position, resetPack } from "./peloton.js";
import { trainerDraft } from "./sensors/road.js";

const KEY = "neve-motion.";
export const store = {
  get(k, d) { try { const v = JSON.parse(preference(localStorage, KEY + k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* private window, or full: the ride goes on */ } },
};

export const LOOKS = [
  { id: "fell", name: "Fell red", frame: "#c2321f", jersey: "#e8b021", shorts: "#17191c", helmet: "#f1efe8", skin: "#c99a78" },
  { id: "slate", name: "Slate", frame: "#2e3b46", jersey: "#3d7ea6", shorts: "#15181b", helmet: "#1d2023", skin: "#8d5f45" },
  { id: "heather", name: "Heather", frame: "#5d3a6e", jersey: "#b56fa8", shorts: "#1a1a1e", helmet: "#efe9f1", skin: "#e0b596" },
  { id: "bracken", name: "Bracken", frame: "#3f5a2a", jersey: "#d9772b", shorts: "#1b1a17", helmet: "#f3ead6", skin: "#6e4a36" },
  { id: "chalk", name: "Chalk", frame: "#e9e6df", jersey: "#f4f1ea", shorts: "#22252a", helmet: "#c2321f", skin: "#c99a78" },
  { id: "night", name: "Night", frame: "#111315", jersey: "#16181b", shorts: "#0e0f10", helmet: "#e8553f", skin: "#a87555" },
];
export function profile() { const p = { name: "", mass: 75, bike: 9, ftp: 200, look: { ...LOOKS[0] }, pacers: true, ghost: true, difficulty: 1, feel: 0.5, viaGrade: false, ...store.get("me", {}) }; p.look = appearance(p.look); return p; }
export const saveProfile = (p) => store.set("me", p);

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const clock = (t, tenths) => { const neg = t < 0; t = Math.abs(t); const m = Math.floor(t / 60), s = t - m * 60; return (neg ? "−" : "") + (m >= 60 ? Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0") : m) + ":" + (tenths ? s.toFixed(1).padStart(4, "0") : String(Math.floor(s)).padStart(2, "0")); };

/** The timed stretches of a route: the famous climbs its file names, else the climbs found in its heights, and the whole road. */
export function segmentsOf(route) {
  const out = [];
  for (const g of route.doc.segments ?? []) {
    // a race that laps a circuit comes by the same climb again and again: each pass is timed, and they share one best time
    const A = route.passes(...route.project(g.from[1], g.from[0]), 80, 800), B = route.passes(...route.project(g.to[1], g.to[0]), 80, 800), pairs = [];
    for (const b of B) { const a = A.filter((x) => x.i < b.i - 300).pop(); if (a && !pairs.some((q) => q.a === a)) pairs.push({ a, b, l: b.i - a.i }); }
    const least = Math.min(...pairs.map((q) => q.l)), laps = pairs.filter((q) => q.l <= least * 1.3);       // not the long way round, from the foot on one lap to the top on a later one
    laps.forEach(({ a, b }, k) => out.push({ id: slug(g.name), name: g.name, lap: laps.length > 1 ? k + 1 : 0, laps: laps.length, note: g.note ?? "", from: Math.max(2, a.i * STEP), to: Math.min(route.length - 3, b.i * STEP) }));
  }
  if (!out.length) for (const c of route.climbs()) {
    const top = route.marks.filter((m) => m.name && ["saddle", "peak", "village", "hamlet", "locality"].includes(m.kind) && Math.abs(m.s - c.to) < 350).sort((p, q) => Math.abs(p.s - c.to) - Math.abs(q.s - c.to))[0];
    const name = top ? `The climb to ${top.name}` : `The climb at ${(c.from / 1000).toFixed(1)} km`;
    out.push({ id: "climb-" + Math.round(c.from / 100), name, note: "", ...c });
  }
  for (const s of out) { const m = route.measure(s.from, s.to); Object.assign(s, m); s.note ||= `${(m.length / 1000).toFixed(1)} km at ${(m.mean * 100).toFixed(0)}%, steepest ${(m.steep * 100).toFixed(0)}%`; }
  out.sort((a, b) => a.from - b.from);
  if (out.some((g) => g.to - g.from > route.length * 0.9)) return out;               /* a road that is one climb: that climb is the whole of it */
  out.push({ id: "all", name: route.name, note: "The whole road", whole: true, from: 2, to: route.length - 3, ...route.measure(2, route.length - 3) });
  return out;
}

const BADGES = [
  ["first", "First road", "Ride a road from end to end"],
  ["summit", "Summit", "Reach the top of a timed climb"],
  ["best", "Faster than yourself", "Beat your own best on a climb"],
  ["clean", "No foot down", "Finish a road with 300 m of climbing without stopping once"],
  ["wall", "The wall", "Ride through a pitch of 25% or more without stopping"],
  ["descender", "Descender", "Reach 60 km/h"],
  ["hare", "Caught the hare", "Catch and pass a pacer"],
  ["three", "Three in a row", "Pass three pacers in one ride"],
  ["sprint", "Kick", "Hold 600 watts for five seconds"],
  ["hour", "The long hour", "Ride for an hour in one go"],
  ["vert1", "A thousand up", "Climb 1,000 m in total"],
  ["vert2", "Scafell Pike, twice", "Climb 1,956 m in total"],
  ["vert9", "Everest, in instalments", "Climb 8,849 m in total"],
  ["hundred", "A hundred kilometres", "Ride 100 km in total"],
  ["roads3", "Three roads", "Finish three different roads"],
  ["weather", "All weathers", "Finish a ride in rain"],
  ["winter", "Winter rider", "Finish a ride in December, January or February weather"],
  ["dusk", "Lights on", "Ride after sunset"],
  ["company", "Good company", "Ride with a friend in a room"],
].map(([id, name, how]) => ({ id, name, how }));
export const badges = () => { const have = store.get("badges", {}); return BADGES.map((b) => ({ ...b, when: have[b.id] ?? null })); };
export const totals = () => ({ km: 0, climb: 0, time: 0, rides: 0, kj: 0, roads: {}, ...store.get("totals", {}) });

const PACK = ["Raven", "Skylark", "Bracken", "Herdwick", "Curlew", "Heather", "Wheatear", "Ghyll", "Tarn", "Rowan"];
const KIT = [LOOKS[1], LOOKS[3], LOOKS[2], LOOKS[5], LOOKS[4]];

export class Game {
  constructor() { this.listeners = []; this.pacers = []; this.segments = []; this.ghost = { on: false, s: 0, gap: 0, name: "" }; }
  on(fn) { this.listeners.push(fn); }
  emit(type, more) { for (const f of this.listeners) f({ type, ...more }); }

  /** A new ride on this route, starting at distance `s0`. */
  begin(route, me, s0, { day, room, rival } = {}) {
    this.rival = rival?.trace?.length > 1 ? { ...rival, s: s0, gap: 0, on: true, j: 0, beyond: false } : null;       // a whole past ride, raced again
    Object.assign(this, { route, me, s0, day, t: 0, trace: [s0], next: 1, active: null, results: [], earned: [], passed: 0, clean: true, moved: false, hard: 0, steep: 0, top: 0, wet: false, dark: false, friends: !!room, over: false, climbed: 0, level: 0.86, last: s0 });
    this.best = store.get("pb." + route.id, {}); this.segments = []; this.pacers = []; this.ghost.on = false; this.spawned = 0;
    if (route.ready >= route.n) this.ready();
  }
  /** The heights are all in: the climbs can be found. */
  ready() {
    if (!this.route || this.segments.length) return;
    this.segments = segmentsOf(this.route).map((g) => ({ ...g, state: g.to < this.s0 ? "skipped" : "ahead", t0: 0, told: false, pb: this.best[g.id] ?? null }));
    this.seedPacers();
  }
  seedPacers() {
    this.pacers = []; this.spawned = 0;
    if (!this.segments.length || !this.me.pacers) return;
    if (this.route.foot || this.friends || this.s0 + 18.75 > this.route.length - 400) this.spawn(this.s0 + 90, 0.62);
    else {
      // A small group to catch on solo rides. Local pacers aren't shared by the relay.
      for (let i = 0; i < 4; i++) this.spawn(this.s0 + 18.75 - 2.25 * i, 0.76, i > 0);
    }
    this.spawn(this.s0 + 260, 0.86);
  }
  spawn(s, share, follow = false) {
    if (s > this.route.length - 400) return;
    const r = new Rider(), i = this.spawned++; r.reset(s); r.foot = this.route.foot; r.pace = this.route.kind === "run"; r.goal = 1.9 + share * 1.9; r.mass = 72; r.target = r.power = Math.round((this.me.ftp * share) / 5) * 5; r.v = 4;
    resetPack(r, this.route);
    this.pacers.push({ follow, id: "p" + i, name: PACK[i % PACK.length], look: KIT[i % KIT.length], rider: r, share, ahead: [], here: {}, wheel: 0, side: 1 });
  }

  /** Step every bike from the same snapshot. Remote riders are already projected to
   * the end of the frame, so sample their positions at the start of each substep. */
  move(dt, rider, here, ahead, opt, friends) {
    const route = this.route, { wind, cross, rho } = opt;
    const peers = [rider, ...this.pacers.map(p => p.rider), ...friends];
    for (const p of this.pacers) {
      const r = p.rider; route.at(r.s, p.here); p.ahead.length = 0;
      for (let d = 4; d <= 60; d += 8) { const i = Math.min(route.n - 1, Math.round((r.s + d) / STEP)); p.ahead.push([d, route.bend[i]]); }
    }
    const n = Math.max(1, Math.ceil(dt / 0.02)), h = dt / n;
    for (let i = 0; i < n; i++) {
      if (!rider.foot) {
        for (const p of friends) p.s = p.predicted - p.v * (dt - i * h);
        const target = position(rider, peers, route, wind, cross, h);
        rider.trainerDraft = trainerDraft(rider.trainerDraft, target, h);
        for (const p of this.pacers) position(p.rider, peers, route, wind, cross, h);
      }
      // Pacers ease their effort on a wheel. Change watts only, so gaps can
      // still open on bends, steep climbs and in a crosswind.
      let front;
      for (const p of this.pacers) {
        const r = p.rider;
        if (p.follow && front && r.s < route.length - 4) {
          const saving = 0.5 * rho * r.cda * (r.draft - front.draft) * (r.v - wind) * Math.hypot(r.v - wind, cross) * r.v / 0.975;
          const correction = 36 * (front.s - r.s - 2.25) + 175 * (front.v - r.v);
          r.target = Math.max(0, Math.min(this.me.ftp * 1.2, front.power - saving + correction));
        }
        front = r;
      }
      route.at(rider.s, here);
      opt.draft = rider.draft;
      rider.step(h, here, ahead, opt);
      for (const p of this.pacers) {
        const r = p.rider;
        if (i) route.at(r.s, p.here);
        r.step(h, p.here, p.ahead, { wind, cross, rho, draft: r.draft });
      }
    }
  }

  /** One step of the ride clock. `rider` has already moved. */
  step(dt, rider, { rain = 0, night = 0 } = {}) {
    if (!this.route || this.over) return;
    const prev = this.last ?? rider.s, s = rider.s, v = rider.v, route = this.route; this.last = s; this.t += dt;
    while (this.t >= this.next) { this.trace.push(Math.round(s * 10) / 10); this.next++; }
    if (v > 1) this.moved = true; if (this.moved && rider.stopped) this.clean = false;
    if (rain > 0.2) this.wet = true; if (night > 0.6) this.dark = true;
    this.top = Math.max(this.top, v); if (v * 3.6 >= 60) this.award("descender");
    this.hard = rider.power >= 600 ? this.hard + dt : 0; if (this.hard >= 5) this.award("sprint");
    if (rider.grade >= 0.25 && v > 0.8) { this.steep += v * dt; if (this.steep > 25) this.award("wall"); } else if (rider.grade < 0.2 || rider.stopped) this.steep = 0;
    if (this.t > 3600 && rider.moving > 3540) this.award("hour");

    // timed stretches
    let active = null;
    for (const g of this.segments) {
      if (g.state === "ahead") {
        if (!g.whole && !g.told && s > g.from - 320 && s < g.from) { g.told = true; this.emit("approach", { segment: g }); }
        if (prev <= g.from && s > g.from) { g.state = "on"; g.t0 = this.t - (s - g.from) / Math.max(v, 0.5); g.trace = [0]; g.nextT = 1; g.work = 0; if (!g.whole) this.emit("enter", { segment: g }); }
        else if (s > g.from + 5) g.state = "skipped";                 // joined part-way up: not a fair time
      }
      if (g.state === "on") {
        const tt = this.t - g.t0; g.work += rider.power * dt;
        while (tt >= g.nextT) { g.trace.push(Math.round((s - g.from) * 10)); g.nextT++; }
        if (s >= g.to) this.finish(g, tt - (s - g.to) / Math.max(v, 0.5));
        else if (!g.whole || !active) active = g;
      }
    }
    this.active = active;
    // the ghost of your best on the stretch you are on
    const gh = this.ghost; gh.on = false;
    if (active?.pb?.trace && this.me.ghost) {
      const tt = this.t - active.t0, tr = active.pb.trace, k = Math.min(tr.length - 1, Math.floor(tt)), u = Math.min(1, tt - k), d = k + 1 < tr.length ? tr[k] * (1 - u) + tr[k + 1] * u : (active.to - active.from) * 10 + 1e4;
      gh.s = active.from + d / 10; gh.on = gh.s < active.to; gh.name = "Your best"; const mine = (s - active.from) * 10; let j = 0; while (j < tr.length - 1 && tr[j + 1] < mine) j++;
      const at = j + (tr[j + 1] > tr[j] ? (mine - tr[j]) / (tr[j + 1] - tr[j]) : 0); gh.gap = j >= tr.length - 1 ? tt - active.pb.time : tt - at;      // seconds behind your best (negative: ahead)
      gh.has = true;
    } else gh.has = false;
    // the past ride being raced: where it had got to by now, and how many seconds you are behind it (negative: ahead)
    const rv = this.rival;
    if (rv) {
      const tr = rv.trace, last = tr.length - 1, k = Math.min(last, Math.floor(this.t)), mine = s - rv.s0;
      rv.on = k < last; rv.s = rv.s0 + (rv.on ? tr[k] + (tr[k + 1] - tr[k]) * (this.t - k) : tr[last]);
      if (mine <= tr[last]) { let j = rv.j; while (j < last - 1 && tr[j + 1] < mine) j++; while (j > 0 && tr[j] > mine) j--; rv.j = j; rv.gap = this.t - (j + (tr[j + 1] > tr[j] ? Math.max(0, Math.min(1, (mine - tr[j]) / (tr[j + 1] - tr[j]))) : 0)); }
      else rv.beyond = true;                                        /* further than that ride went: the gap at its end stands */
    }

    // pacers: steady riders to chase. Catch one and a slightly stronger one appears up the road.
    for (const p of this.pacers) {
      const r = p.rider;
      p.wheel += (r.v * dt) / 0.335; if (r.s > route.length - 4) { r.s = route.length - 4; r.v = 0; r.target = 0; }
      const side = Math.sign(r.s - s) || 1;
      if (side !== p.side && Math.abs(r.s - s) > 4) { p.side = side; if (side < 0) { this.passed++; this.level = Math.min(1.3, Math.max(this.level, p.share) * 1.06); this.award("hare"); if (this.passed >= 3) this.award("three"); this.emit("pass", { pacer: p }); } else this.emit("passed", { pacer: p }); }
    }
    if (this.me.pacers && this.segments.length) {
      for (const p of this.pacers) if (p.rider.s > s + 900 && !p.gone) { p.gone = true; this.level = Math.max(0.5, Math.min(this.level, p.share) * 0.92); }     // rode away: the next one is gentler
      this.pacers = this.pacers.filter((p) => p.rider.s > s - 700 && p.rider.s < s + 1500);
      if (!this.pacers.some((p) => p.rider.s > s + 15 && !p.gone) && s < route.length - 900) this.spawn(s + 200 + 90 * Math.random(), this.level);
    }
    if (s >= route.length - 3 && !this.over) this.end(rider, true);
  }

  finish(g, time) {
    g.state = "done"; g.time = time; const old = this.best[g.id] ?? g.pb, watts = Math.round(g.work / Math.max(1, time)), better = !old || time < old.time;
    const res = { id: g.id, name: g.lap ? `${g.name}, lap ${g.lap}` : g.name, whole: !!g.whole, time, watts, old: old?.time ?? null, better, vam: g.gain > 20 ? Math.round((g.gain / time) * 3600) : null }; this.results.push(res);
    if (better) { g.pb = this.best[g.id] = { time, watts, when: Date.now(), trace: g.trace }; store.set("pb." + this.route.id, this.best); }
    if (!g.whole) { this.award("summit"); if (old && better) this.award("best"); this.emit("result", { result: res, segment: g }); }
  }
  award(id) {
    const have = store.get("badges", {}); if (have[id]) return; have[id] = Date.now(); store.set("badges", have);
    const b = BADGES.find((x) => x.id === id); this.earned.push(b); this.emit("badge", { badge: b });
  }
  /** The ride is over, at the end of the road or because the rider stopped it. */
  end(rider, complete) {
    if (this.over) return this.final; this.over = true;
    const km = (rider.s - this.s0) / 1000, tot = totals(), month = new Date(this.day ?? Date.now()).getUTCMonth();
    tot.km += km; tot.climb += rider.climbed; tot.time += rider.moving; tot.kj += rider.work / 1000; if (km > 0.3) tot.rides++;
    if (complete && this.s0 < 30) { tot.roads[this.route.id] = (tot.roads[this.route.id] ?? 0) + 1; this.award("first"); if (this.clean && rider.climbed >= 300) this.award("clean"); if (this.wet) this.award("weather"); if ([11, 0, 1].includes(month)) this.award("winter"); if (Object.keys(tot.roads).length >= 3) this.award("roads3"); }
    if (this.dark && km > 1) this.award("dusk"); if (this.friends && km > 1) this.award("company");
    if (tot.climb >= 1000) this.award("vert1"); if (tot.climb >= 1956) this.award("vert2"); if (tot.climb >= 8849) this.award("vert9"); if (tot.km >= 100) this.award("hundred");
    store.set("totals", tot);
    this.final = { complete, km, time: this.t, moving: rider.moving, climbed: rider.climbed, watts: rider.moving > 1 ? rider.work / rider.moving : 0, kj: rider.work / 1000, top: this.top * 3.6, results: this.results, earned: this.earned, passed: this.passed, totals: tot, rival: this.rival ? { name: this.rival.name, startedAt: this.rival.startedAt, gap: this.rival.gap, beyond: this.rival.beyond, reached: rider.s - this.s0 >= this.rival.trace[this.rival.trace.length - 1] - 5 } : null };
    this.emit("finish", { summary: this.final }); return this.final;
  }
  /** Who is near on the road: pacers, the ghost and friends, nearest first, with the gap in metres (ahead positive). */
  nearby(s, friends = []) {
    const out = this.pacers.map((p) => ({ name: p.name, gap: p.rider.s - s, watts: p.rider.power, kind: "pacer" }));
    if (this.ghost.on) out.push({ name: "Your best", gap: this.ghost.s - s, kind: "ghost" });
    for (const f of friends) out.push({ name: f.name, gap: f.s - s, watts: f.w, kind: "friend" });
    return out.filter((o) => Math.abs(o.gap) < 1500).sort((a, b) => b.gap - a.gap);
  }
}
