// The sound cannot be listened to here, so this checks the arithmetic behind it and runs the whole class against a pretend
// AudioContext that keeps a clock, computes every automated value and complains about anything a browser would refuse.
import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../web/js/sound.js";

const seeded = (a = 1) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const steps = (a, b, n = 100) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n), rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length), peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
function rises(name, f, a, b, lo, hi) { let was = -Infinity; for (const x of steps(a, b)) { const y = f(x); assert.ok(Number.isFinite(y), `${name}(${x}) = ${y}`); assert.ok(y >= lo - 1e-9 && y <= hi + 1e-9, `${name}(${x}) = ${y} is outside ${lo}..${hi}`); assert.ok(y >= was - 1e-12, `${name} falls at ${x}`); was = y; } assert.ok(f(b) > f(a), `${name} does not rise`); }

// --- arithmetic ---------------------------------------------------------------------------
test("levels and pitches rise with speed and stay in range", () => {
  rises("windLevel", S.windLevel, 0, 25, 0, 1); rises("windCut", S.windCut, 0, 25, 100, 4000); rises("freewheelRate", S.freewheelRate, 0, 25, 0, 400); rises("freewheelLevel", S.freewheelLevel, 0, 25, 0, 1);
  for (const k of Object.keys(S.SURFACE)) { rises("tyreLevel " + k, (v) => S.tyreLevel(v, k), 0, 25, 0, 1); rises("tyreTone " + k, (v) => S.tyreTone(v, k), 0, 25, 200, 8000); }
  rises("chainLevel by power", (p) => S.chainLevel(p, 90), 0, 1200, 0, 1); rises("chainLevel by cadence", (c) => S.chainLevel(200, c), 0, 120, 0, 1); rises("chainRate", S.chainRate, 0, 130, 0, 120);
  rises("brakeLevel by squeeze", (b) => S.brakeLevel(b, 8), 0, 1, 0, 1); rises("brakeLevel by speed", (v) => S.brakeLevel(1, v), 0, 25, 0, 1); rises("breathRate", S.breathRate, 0, 1, 14, 50); rises("breathLevel", S.breathLevel, 0, 1, 0, 1); rises("rainLevel", S.rainLevel, 0, 60, 0, 1);
});
test("the figures a cyclist would expect", () => {
  const four = S.windLevel(6) / S.windLevel(3); assert.ok(four > 3.5 && four <= 4, `twice the air speed is about four times the wind, got ${four}`);
  assert.equal(S.windLevel(0), 0); assert.equal(S.windLevel(-8), S.windLevel(8));
  const perTurn = S.freewheelRate(10) / (10 / 2.105); assert.ok(perTurn >= 20 && perTurn <= 50);
  assert.equal(S.chainring(3, 80), 34); assert.equal(S.chainring(12, 85), 50); assert.ok(Math.abs(S.chainRate(90, 50) - 75) < 1e-9);
  assert.equal(S.squealChance(1, 15), 0); assert.equal(S.squealChance(0, 3), 0); assert.ok(S.squealChance(1, 3, 1) > S.squealChance(1, 3, 0));
  assert.equal(S.breathLevel(0), 0); assert.equal(S.brakeLevel(1, 0), 0);
});
test("nonsense in gives a number out", () => {
  const { chainring, chainRate, chainLevel, windLevel, windCut, tyreLevel, tyreTone, freewheelRate, freewheelLevel, brakeLevel, squealChance, breathRate, breathLevel, breathLag, rainLevel, leafLevel } = S;
  for (const f of [chainring, chainRate, chainLevel, windLevel, windCut, tyreLevel, tyreTone, freewheelRate, freewheelLevel, brakeLevel, squealChance, breathRate, breathLevel, breathLag, rainLevel, leafLevel]) for (const bad of [NaN, undefined, null, -1e9, 1e9, Infinity, "x"]) assert.ok(Number.isFinite(f(bad, bad, bad)), `${f.name}(${bad})`);
  for (const bad of [NaN, undefined, null, 1e9]) for (const r of Object.values(S.placeRates({ height: bad, trees: bad, night: bad, season: bad, rain: bad, sheep: bad }))) assert.ok(Number.isFinite(r) && r >= 0);
});
test("breath lags behind the legs and settles slowly", () => {
  const run = (h, e, secs, dt) => { for (let t = 0; t < secs; t += dt) h = S.breathLag(h, e, dt); return h; };
  const up = run(0, 1, 15, 0.05); assert.ok(up > 0.55 && up < 0.7, `after 15 s of effort: ${up}`); assert.ok(run(0, 1, 120, 0.05) > 0.99);
  const after = run(1, 0, 20, 0.05); assert.ok(after > 0.5, `still heaving 20 s later: ${after}`); assert.ok(run(1, 0, 240, 0.05) < 0.01);
  assert.ok(Math.abs(run(0, 1, 10, 0.01) - run(0, 1, 10, 0.5)) < 0.01, "the frame rate does not matter"); assert.equal(S.breathLag(0.4, 0.9, 0), 0.4);
});
test("the right creatures in the right place", () => {
  const fell = { height: 380, season: 5 }; assert.ok(S.placeRates(fell).lark > 1); assert.equal(S.placeRates({ ...fell, season: 1 }).lark, 0); assert.equal(S.placeRates({ ...fell, night: 1 }).lark, 0); assert.equal(S.placeRates({ ...fell, height: 60 }).lark, 0); assert.equal(S.placeRates({ ...fell, trees: 1 }).lark, 0);
  const wood = { height: 60, trees: 0.9, season: 5 }; assert.ok(S.placeRates(wood).wood > 5); assert.equal(S.placeRates(wood).owl, 0); assert.ok(S.placeRates({ ...wood, night: 1 }).owl > 0.5); assert.equal(S.placeRates({ ...wood, night: 1 }).wood, 0); assert.equal(S.placeRates(fell).sheep, 0); assert.ok(S.placeRates({ ...fell, sheep: 1 }).sheep > 1);
  assert.ok(S.leafLevel(1, 6, 7) > S.leafLevel(1, 6, 1));
  for (const songs of [[S.larkPhrase, 1900, 6800], ...Object.entries(S.SONGS).map(([k, f]) => [f, k === "pigeon" ? 400 : 650, k === "pigeon" ? 560 : 7300])]) for (let seed = 1; seed < 40; seed++) { const notes = songs[0](seeded(seed)); assert.ok(notes.length > 2 && notes.length < 160); let end = 0; for (const [t, d, a, b, g] of notes) { assert.ok(t >= end - 1e-6, "notes of one bird do not overlap"); end = t + d; assert.ok(d > 0.01 && d < 1 && a >= songs[1] && a <= songs[2] && b >= songs[1] && b <= songs[2] && g > 0 && g <= 1.25, JSON.stringify([t, d, a, b, g])); } assert.ok(end < 13); }
});
test("rendered arrays: loud enough, not clipping, no seam, silent ends", () => {
  const sr = 24000, r = seeded(7);
  for (const [name, x, lo, hi] of [["pink", S.pink(sr * 2, r), 0.15, 0.25], ["wind", S.windNoise(sr * 6, sr, r), 0.12, 0.4], ["bell", S.bellSamples(sr, 2180, r), 0.02, 0.4], ["shift", S.shiftSamples(sr, r), 0.02, 0.4], ["grid", S.gridSamples(sr, 9, r), 0.03, 0.4], ["felt", S.feltNote(sr), 0.03, 0.4], ["grit", S.grit(sr * 3, sr, 55, r), 0.004, 0.2], ["brook", S.bubbles(sr * 3, sr, 42, r)[0], 0.004, 0.2]]) { assert.ok(x.every(Number.isFinite), name); const q = rms(x), p = peak(x); assert.ok(q > lo && q < hi, `${name}: rms ${q}`); assert.ok(p < 2.2, `${name}: peak ${p}`); if (["bell", "shift", "grid", "felt"].includes(name)) assert.ok(Math.abs(x[0]) < 1e-3 && Math.abs(x.at(-1)) < 0.01, `${name} starts and ends silent`); }
  const x = S.pink(sr * 2, r); let jump = 0; for (let i = 1; i < x.length; i++) jump = Math.max(jump, Math.abs(x[i] - x[i - 1])); assert.ok(Math.abs(x[0] - x.at(-1)) <= jump, "the loop point is no worse than the noise itself");
  const hub = S.hubTurn(sr, 28, r); let clicks = 0; for (let i = 1; i < hub.length; i++) if (hub[i] !== hub[i - 1]) clicks++; assert.equal(clicks + (hub[0] !== hub.at(-1) ? 1 : 0), 28);
  const t = S.gridTimes(10); assert.equal(t.length, 20); assert.ok(Math.abs(t.at(-1)[0] - 0.235) < 1e-9); assert.ok(S.gridTimes(0).every(([s]) => Number.isFinite(s)));
});

// --- a pretend browser ----------------------------------------------------------------------
class Param {
  constructor(ctx, kind, value) { Object.assign(this, { ctx, kind, v: value, events: [] }); ctx.params.push(this); }
  ok(...xs) { for (const x of xs) if (!Number.isFinite(x)) throw new TypeError(`${this.kind}: non-finite ${x}`); this.ctx.calls++; if (this.kind === "gain" && !(xs[0] >= 0 && xs[0] <= 1.5)) throw new RangeError(`gain ${xs[0]}`); if (/^(frequency|playbackRate)$/.test(this.kind) && !(xs[0] >= 0 && xs[0] < this.ctx.sampleRate / 2)) throw new RangeError(`${this.kind} ${xs[0]}`); }
  get value() { return this.v; } set value(x) { this.ok(x); this.v = x; }
  setValueAtTime(x, t) { this.ok(x, t); this.events.push([t, x]); return this; }
  linearRampToValueAtTime(x, t) { this.ok(x, t); if (this.events.length && t < this.events.at(-1)[0] - 1e-9) throw new RangeError("ramp into the past"); this.events.push([t, x]); return this; }
  exponentialRampToValueAtTime(x, t) { if (!(x > 0)) throw new RangeError("exponential ramp to " + x); return this.linearRampToValueAtTime(x, t); }
  setTargetAtTime(x, t, tau) { this.ok(x, t, tau); if (tau < 0 || t < 0) throw new RangeError("tau or time"); this.target = x; return this; }
  cancelScheduledValues(t) { this.ok(0, t); return this; }
}
class Node { constructor(ctx, kind) { this.context = ctx; this.kind = kind; this.outs = new Set(); this.onended = null; ctx.made++; ctx.live.add(this); }
  connect(to) { if (!to) throw new TypeError("connect to nothing"); this.outs.add(to); this.loose = false; return to; } disconnect() { if (this.loose) throw new Error("disconnected twice"); this.loose = true; this.outs.clear(); if (!this.keeps) this.context.live.delete(this); }
  start(t = 0, from = 0) { if (this.begun !== undefined) throw new Error("started twice"); if (!(t >= 0 && from >= 0)) throw new RangeError("start"); this.begun = t; this.context.playing.add(this); if (this.kind === "source" && !this.loop) this.ends = Math.max(t, this.context.currentTime) + this.buffer.length / this.buffer.sampleRate / this.playbackRate.value; }
  stop(t = 0) { if (this.begun === undefined || !(t >= 0)) throw new Error("stop"); this.ends = t; } }
class FakeContext {
  constructor() { Object.assign(this, { sampleRate: 16000, currentTime: 0, state: "suspended", params: [], calls: 0, made: 0, live: new Set(), playing: new Set(), resumed: 0, suspended: 0 }); this.destination = new Node(this, "destination"); FakeContext.last = this; }
  n(kind, params = {}) { const n = new Node(this, kind); for (const k in params) n[k] = new Param(this, k, params[k]); return n; }
  createGain() { return this.n("gain", { gain: 1 }); } createBiquadFilter() { return this.n("filter", { frequency: 350, Q: 1, gain_: 0, detune: 0 }); } createOscillator() { return this.n("osc", { frequency: 440, detune: 0 }); } createBufferSource() { return Object.assign(this.n("source", { playbackRate: 1, detune: 0 }), { loop: false, buffer: null }); }
  createStereoPanner() { return this.n("pan", { pan: 0 }); } createConvolver() { return this.n("convolver"); } createDynamicsCompressor() { return this.n("squash", { threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 }); }
  createBuffer(ch, length, sampleRate) { const d = Array.from({ length: ch }, () => new Float32Array(length)); return { length, sampleRate, numberOfChannels: ch, getChannelData: (i) => d[i] }; }
  async resume() { this.resumed++; this.state = "running"; } async suspend() { this.suspended++; this.state = "suspended"; }
  advance(dt) { this.currentTime += dt; for (const n of this.playing) if (n.ends !== undefined && n.ends <= this.currentTime) { this.playing.delete(n); n.onended?.(); } }
}
const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };

/** One varied ride: climb, crest, descent, a grid, rain, a wood, night. */
function ride(t, r) {
  const p = t / 60, down = p > 0.45 && p < 0.7, v = down ? 8 + 17 * Math.sin(((p - 0.45) / 0.25) * Math.PI) : 1.5 + 6 * Math.abs(Math.sin(t / 7));
  return { v, air: v + 5 * Math.sin(t / 5), gust: (Math.sin(t / 3) + 1) / 2, power: down ? 0 : 150 + 400 * r(), cadence: down ? 0 : 60 + 40 * r(), coasting: down, brake: down && t % 6 < 2 ? r() : t > 55 ? 1 : 0, grade: down ? -0.2 : 0.15, effort: down ? 0 : 0.95, surface: ["tarmac", "rough", "grid", "gravel", "wet"][Math.floor(t / 4) % 5], rain: p > 0.6 ? 12 * p : 0, trees: p > 0.7 ? 0.9 : 0, water: Math.max(0, Math.sin(t / 9)), sheep: 1, night: p > 0.85 ? 1 : 0, season: 5, height: p < 0.6 ? 390 : 80 };
}
test("a minute of riding against a pretend AudioContext", async () => {
  const ctx = new FakeContext(), r = seeded(3), s = new S.Sound({ context: ctx, storage: store(), random: seeded(5) }); assert.equal(await s.start(), true); assert.equal(await s.start(), true);
  const base = ctx.live.size; assert.ok(base < 75, `standing nodes: ${base}`); let most = 0, kinds = ["segment", "best", "badge", "finish"], plugged = 0;
  for (let i = 0, t = 0; t < 60; i++) { const dt = i % 97 === 0 ? 0.4 : 1 / 60; t += dt; ctx.advance(dt); s.update(dt, ride(t, r)); if (i % 40 === 0) s.shift(); if (i % 300 === 0) s.bell(); if (i % 500 === 0) s.cheer(kinds[(i / 500) % 4]); if (i % 700 === 0) s.grid(); most = Math.max(most, ctx.live.size); plugged = Math.max(plugged, s.voices.size); }
  assert.ok(ctx.made > base + 200, `sounds were made: ${ctx.made - base}`); assert.ok(most < base + 330, `live nodes peaked at ${most}, standing ${base}`); assert.ok(plugged <= 40);
  for (let i = 0; i < 40 * 60; i++) { ctx.advance(1 / 60); s.update(1 / 60, {}); }      // forty seconds standing still in silence
  assert.equal(s.voices.size, 0); assert.ok(ctx.live.size <= base, `${ctx.live.size} nodes left of ${base}: every one-shot was let go`);
  assert.ok(ctx.calls < 60 * 25 * 60, `parameter calls: ${ctx.calls}`);
});
test("extreme and broken input reaches no parameter", async () => {
  const ctx = new FakeContext(), s = new S.Sound({ context: ctx, storage: null, random: seeded(9) }); assert.equal(await s.start(), true);
  for (const x of [NaN, Infinity, -Infinity, -50, 1e9, null, undefined, "fast"]) for (let i = 0; i < 40; i++) { ctx.advance(0.05); s.update(i % 7 ? 0.05 : x, Object.fromEntries(["v", "air", "gust", "power", "cadence", "coasting", "brake", "grade", "effort", "surface", "rain", "trees", "water", "sheep", "night", "season", "height"].map((k) => [k, x]))); s.grid(); s.cheer(x); s.shift(); s.bell(); }
  s.update(0.1); s.update(0.1, null); s.volume = NaN; assert.ok(s.volume >= 0 && s.volume <= 1);
});
test("the crossing rings once, by itself or when asked", async () => {
  const ctx = new FakeContext(), s = new S.Sound({ context: ctx, storage: null, random: seeded(2) }); assert.equal(await s.start(), true); const go = (surface, n) => { for (let i = 0; i < n; i++) { ctx.advance(0.05); s.update(0.05, { v: 8, surface }); } };
  go("tarmac", 5); assert.equal(s.voices.size, 0); go("grid", 1); assert.equal(s.voices.size, 1); s.grid(); go("grid", 3); assert.equal(s.voices.size, 1);
});
test("volume and mute are remembered, and the clock sleeps when muted, stopped or hidden", async () => {
  const kept = store(), ctx = new FakeContext(), s = new S.Sound({ context: ctx, storage: kept }), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); assert.equal(s.volume, 0.6); assert.equal(s.muted, false); await s.start();
  s.volume = 0.25; s.muted = true; assert.deepEqual(JSON.parse(kept.m.get("neve-motion.sound")), { volume: 0.25, muted: true }); const again = new S.Sound({ storage: kept }); assert.equal(again.volume, 0.25); assert.equal(again.muted, true);
  await wait(650); assert.equal(ctx.state, "suspended"); s.muted = false; await wait(5); assert.equal(ctx.state, "running"); s.stop(); assert.equal(s.master.gain.target, 0); await wait(650); assert.equal(ctx.state, "suspended"); assert.equal(await s.start(), true);
  const hear = []; globalThis.document = { hidden: false, addEventListener: (_, f) => hear.push(f) };
  try { const c = new FakeContext(), h = new S.Sound({ context: c, storage: null }); await h.start(); document.hidden = true; hear.forEach((f) => f()); await wait(650); assert.equal(c.state, "suspended"); document.hidden = false; hear.forEach((f) => f()); await wait(5); assert.equal(c.state, "running"); h.stop(); } finally { delete globalThis.document; }
  s.stop();
});
test("no Web Audio, no storage, no click yet: quiet, but no exceptions", async () => {
  const s = new S.Sound({ storage: { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } } }); s.volume = 0.5; assert.equal(await s.start(), false); s.update(0.016, { v: 5 }); s.shift(); s.bell(); s.grid(); s.cheer("best"); s.stop();
  const shy = new FakeContext(); shy.resume = () => new Promise(() => {}); const w = new S.Sound({ context: shy, storage: null }); assert.equal(await w.start(), false); w.update(0.1, { v: 5 }); w.bell(); assert.equal(w.voices.size, 0); shy.resume = FakeContext.prototype.resume; assert.equal(await w.start(), true); w.bell(); assert.equal(w.voices.size, 1); w.stop();
});
