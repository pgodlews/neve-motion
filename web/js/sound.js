import { preference } from "./storage.js";
// What a ride sounds like: air past the ears, tyres, chain and hub, breath, and the fell around. No recordings: every
// sound is made here from noise, clicks and a few sine waves. The first half is plain arithmetic (how loud, how bright,
// how often) and small renderers that fill arrays; the class at the end wires them to the Web Audio API.

const TAU = Math.PI * 2, WHEEL = 2.105, KEY = "neve-motion.sound";             // WHEEL: metres in one turn, as in rider.js
const num = (x, lo, hi, or = lo) => (Number.isFinite(x = +(x ?? or)) ? Math.min(hi, Math.max(lo, x)) : or);
const mix = (a, b, t) => a + (b - a) * t, ramp = (a, b, x) => { const t = num((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// --- how loud, how bright, how often ------------------------------------------------------
/** Level of each layer in the mix. The one table to edit after listening (tools/sound_preview.html has a slider for each). */
export const MIX = { wind: 0.85, tyre: 0.8, chain: 0.5, hub: 0.35, brake: 0.4, breath: 0.5, leaves: 0.4, water: 0.5, rain: 0.5, birds: 0.1, sheep: 0.3, bike: 0.55, bell: 0.5, cheer: 0.3 };

/** 0..1. Pressure on the ear goes with the square of air speed; the ear and the helmet take the top off, so it flattens above a gale. */
export const windLevel = (air) => 1 - Math.exp(-((num(Math.abs(air), 0, 60, 0) / 13) ** 2));
/** Low-pass in Hz: a dull rumble at walking pace, a rush at 60 km/h. */
export const windCut = (air) => 170 + 62 * num(Math.abs(air), 0, 40, 0) ** 1.18;

/** Each surface: how loud, where its hiss is centred at 36 km/h (Hz), and how much loose stone crackles under the tyre. */
export const SURFACE = { tarmac: { gain: 0.42, tone: 1050, grit: 0.02 }, rough: { gain: 0.78, tone: 720, grit: 0.22 }, gravel: { gain: 0.9, tone: 1500, grit: 1 }, wet: { gain: 0.72, tone: 3000, grit: 0.03 }, grid: { gain: 0.6, tone: 420, grit: 0.05 } };
export const tyreLevel = (v, surface = "tarmac") => (SURFACE[surface] ?? SURFACE.tarmac).gain * (1 - Math.exp(-num(v, 0, 40) / 9));
export const tyreTone = (v, surface = "tarmac") => (SURFACE[surface] ?? SURFACE.tarmac).tone * (0.65 + 0.035 * num(v, 0, 40));

/** The hub's pawls: 28 clicks a turn, so single ticks at a crawl and a buzz of 130 a second at 36 km/h. */
export const HUB_CLICKS = 28;
export const freewheelRate = (v) => (num(v, 0, 40) / WHEEL) * HUB_CLICKS;
export const freewheelLevel = (v) => 1 - Math.exp(-num(v, 0, 40) / 3);

/** Teeth meeting the chain per second. The chainring is guessed from how far a pedal turn carries the bike (rider.js has a 34 and a 50). */
export const chainring = (v, cadence) => (num(v, 0, 40) / Math.max(1, num(cadence, 0, 250) / 60) / WHEEL > 2.45 ? 50 : 34);
export const chainRate = (cadence, teeth = 50) => (num(cadence, 0, 250) / 60) * num(teeth, 1, 80, 50);
/** A slack chain is nearly silent; tension makes the rollers sing. */
export const chainLevel = (power, cadence) => Math.min(1, num(cadence, 0, 250) / 90) * (0.2 + 0.8 * (1 - Math.exp(-num(power, 0, 2500) / 260)));

/** Rubbing grows with the squeeze and with speed, and dies with the last turn of the wheel. */
export const brakeLevel = (brake, v) => num(brake, 0, 1) ** 0.8 * (1 - Math.exp(-num(v, 0, 40) / 4));
/** Squeals a second: only slow and firmly braked, more in the wet. */
export const squealChance = (brake, v, wet = 0) => (v > 0.6 && v < 5.5 ? 0.22 * ramp(0.3, 0.9, num(brake, 0, 1)) * (1 + 1.5 * num(wet, 0, 1)) : 0);

/** Breaths a minute, 14 at rest to 50 flat out; ventilation climbs steeply only near threshold. */
export const breathRate = (heave) => 14 + 36 * num(heave, 0, 1) ** 1.4;
/** Nobody hears their own breath on an easy day. */
export const breathLevel = (heave) => ramp(0.22, 1.05, num(heave, 0, 1)) ** 1.15;
/** The lungs follow the legs late: about 15 s to build, 40 s to let go. */
export function breathLag(heave, effort, dt) { const e = num(effort, 0, 1), h = num(heave, 0, 1); return h + (e - h) * (1 - Math.exp(-num(dt, 0, 600) / (e > h ? 15 : 40))); }

/** Rain noise, 0..1 for mm/h: drizzle already whispers, a downpour does not get ten times louder. */
export const rainLevel = (mm) => 1 - Math.exp(-(num(mm, 0, 200) ** 0.75) / 3.2);

// Month by month: how much the skylark sings, how much the woods do, and how many leaves there are to rustle.
const LARK = [0, 0.25, 0.75, 1, 1, 1, 0.6, 0.1, 0, 0, 0, 0], WOOD = [0.2, 0.4, 0.8, 1, 1, 0.8, 0.4, 0.2, 0.25, 0.25, 0.15, 0.15], LEAF = [0.3, 0.3, 0.35, 0.55, 0.9, 1, 1, 1, 0.95, 0.8, 0.45, 0.3];
const monthly = (table, m) => table[Math.floor(num(m, 1, 12.99, 6)) - 1];
export const leafLevel = (trees, breeze, month) => num(trees, 0, 1) * monthly(LEAF, month) * (0.12 + 0.88 * (1 - Math.exp(-((num(breeze, 0, 40) / 7) ** 1.5))));

/** How many times a minute each voice of the place is heard, on average. A lark's is a whole bout of song. */
export function placeRates({ height = 0, trees = 0, night = 0, season = 6, rain = 0, sheep = 0 } = {}) {
  const t = num(trees, 0, 1), dark = num(night, 0, 1), day = 1 - ramp(0.3, 0.8, dark), open = 1 - ramp(0.1, 0.6, t), high = ramp(170, 300, num(height, -100, 9000, 0)), dry = 1 - 0.85 * rainLevel(rain), low = 1 - 0.7 * high;
  return { lark: 1.6 * monthly(LARK, season) * open * high * day * dry, curlew: 0.35 * (season >= 3 && season < 7.5 ? 1 : 0) * open * high * day * dry,
    wood: 9 * monthly(WOOD, season) * ramp(0.05, 0.8, t) * low * day * dry, owl: 1.3 * ramp(0.05, 0.5, t) * low * ramp(0.4, 0.9, dark) * dry, sheep: 5 * num(sheep, 0, 1) * (1 - 0.75 * dark) };
}

/** Wandering between about -1 and 1 with a memory of `tau` seconds: the slow life in wind, tyres and distance. */
export const wander = (x, dt, tau, rand = Math.random) => { const k = Math.exp(-dt / tau); return num(x * k + (rand() + rand() + rand() - 1.5) * 1.15 * Math.sqrt(1 - k * k), -1.6, 1.6, 0); };

// --- arrays of sound ----------------------------------------------------------------------
/** Pink-ish noise (Kellet's filter) without the rumble below hearing, joined end to start so that a loop has no seam. */
export function pink(n, rand = Math.random, rms = 0.2) {
  const f = Math.min(4096, n >> 1), x = new Float32Array(n + f); let a = 0, b = 0, c = 0, low = 0, sum = 0;
  for (let i = -8000; i < n + f; i++) { const w = rand() * 2 - 1; a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913; const p = a + b + c + w * 0.1848; low += (p - low) * 0.003; if (i >= 0) x[i] = p - low; }
  const out = x.subarray(0, n); for (let i = 0; i < f; i++) { const t = (i / f) * (Math.PI / 2); out[i] = out[i] * Math.sin(t) + x[n + i] * Math.cos(t); }
  for (const s of out) sum += s * s; const k = rms / Math.sqrt(sum / n || 1); for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}
/** A closed ring of smooth random values, `knots` of them over n samples. */
function drift(n, knots, rand) { const k = Array.from({ length: knots }, () => rand() * 2 - 1); return (i) => { const x = (i / n) * knots, j = Math.floor(x), t = x - j, s = t * t * (3 - 2 * t); return mix(k[j % knots], k[(j + 1) % knots], s); }; }
/** Noise that breathes the way turbulent air does: eddies of about a second, a third, and a tenth, different in each ear. */
export function windNoise(n, sr, rand = Math.random) {
  const x = pink(n, rand, 0.2), secs = n / sr, a = drift(n, Math.max(2, Math.round(secs * 0.9)), rand), b = drift(n, Math.max(2, Math.round(secs * 3.3)), rand), c = drift(n, Math.max(2, Math.round(secs * 11)), rand);
  let g = 1; for (let i = 0; i < n; i++) { if (!(i & 31)) g = Math.exp(0.55 * a(i) + 0.45 * b(i) + 0.3 * c(i)); x[i] *= g; } return x;
}
/** One turn of the wheel in one second, as steps up and down. A step stays sharp at any playback speed (a spike would be
 *  smeared or skipped), and a resonant filter after it turns each step into a tick that does not change pitch with speed. */
export function hubTurn(sr, clicks = HUB_CLICKS, rand = Math.random) {
  const at = [], lv = []; for (let k = 0; k < clicks; k++) { at.push(((k + 0.5 + (rand() - 0.5) * 0.1) / clicks) * sr); lv.push((k & 1 ? -1 : 1) * (0.7 + 0.3 * rand())); }
  const x = new Float32Array(sr); for (let i = 0, k = -1; i < sr; i++) { while (k + 1 < clicks && i >= at[k + 1]) k++; x[i] = lv[(k + clicks) % clicks]; } return x;
}
/** Random small knocks: loose stones under a tyre, or drops on a helmet. Many faint, few loud. */
export function grit(n, sr, perSecond = 55, rand = Math.random) {
  const x = new Float32Array(n); for (let k = Math.round((n / sr) * perSecond); k > 0; k--) { const at = Math.floor(rand() * n), len = Math.floor(sr * (0.002 + 0.006 * rand())), a = 0.05 + 0.75 * rand() ** 4; for (let i = 0; i < len; i++) x[(at + i) % n] += (rand() * 2 - 1) * a * Math.exp((-5 * i) / len) * Math.min(1, i / 8); } return x;
}
/** A stream over stones: hundreds of small bubbles, each a short sine whose pitch lifts as it closes. */
export function bubbles(n, sr, perSecond = 42, rand = Math.random) {
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let k = Math.round((n / sr) * perSecond); k > 0; k--) {
    const at = Math.floor(rand() * n), f = 300 + 1500 * rand() ** 2, len = Math.floor(sr * (0.02 + 0.07 * rand())), a = 0.04 + 0.3 * rand() ** 3, p = 0.2 + 0.6 * rand(), up = 0.1 + 0.5 * rand(); let ph = 0;
    for (let i = 0; i < len; i++) { const t = i / len, s = Math.sin(ph) * a * Math.min(1, t * 12) * Math.exp(-4.5 * t) * (1 - t); ph += (TAU * f * (1 + up * t)) / sr; const j = (at + i) % n; L[j] += s * (1 - p); R[j] += s * p; }
  }
  return [L, R];
}
/** Struck things: a sum of dying sines [Hz, level, seconds to 1/e], plus the knock itself. */
function struck(sr, secs, modes, { knock = 0, dull = 0.3, attack = 0.0006, rand = Math.random } = {}) {
  const n = Math.ceil(sr * secs), x = new Float32Array(n);
  for (const [f, a, d] of modes) { if (f > sr * 0.45) continue; const w = (TAU * f) / sr, k = 2 * Math.cos(w), r = Math.exp(-1 / (d * sr)); let s0 = 0, s1 = Math.sin(w), g = a; for (let i = 0; i < n; i++) { x[i] += s0 * g; g *= r; const s = k * s1 - s0; s0 = s1; s1 = s; } }
  let y = 0; for (let i = 0; i < n; i++) { y += ((rand() * 2 - 1) - y) * dull; x[i] = (x[i] + y * knock * Math.exp(-i / (0.004 * sr))) * Math.min(1, i / (attack * sr)) * Math.min(1, (n - i) / (0.02 * sr)); }
  return x;
}
/** A small brass dome: its partials are nowhere near whole multiples, and each is a close pair, which makes the slow shimmer. */
export const bellSamples = (sr, f = 2180, rand = Math.random) => struck(sr, 3, [[f, 0.34, 0.75], [f * 1.0016, 0.24, 0.8], [f * 2.63, 0.2, 0.34], [f * 2.637, 0.13, 0.36], [f * 4.72, 0.09, 0.13], [f * 1.51, 0.04, 0.2]], { knock: 0.25, rand });
/** Lever, then the chain dropping on to the next sprocket, then it settling. */
export function shiftSamples(sr, rand = Math.random) {
  const x = new Float32Array(Math.ceil(sr * 0.26)), tick = struck(sr, 0.05, [[3100, 0.2, 0.003], [4700, 0.12, 0.002]], { knock: 0.3, dull: 0.6, rand }), clack = struck(sr, 0.1, [[840, 0.3, 0.012], [1730, 0.3, 0.009], [2950, 0.2, 0.006]], { knock: 0.7, dull: 0.4, rand });
  for (const [t, s, a] of [[0, tick, 0.5], [0.062, clack, 0.8], [0.112, tick, 0.4], [0.151, tick, 0.22]]) { const at = Math.floor(t * sr); for (let i = 0; i < s.length && at + i < x.length; i++) x[at + i] += s[i] * a; } return x;
}
/** Ten steel rails 15 cm apart, each struck by the front wheel and, a metre later, by the back one. */
export const GRID = { bars: 10, pitch: 0.15, base: 1.0 };
export const gridTimes = (v) => { const s = num(v, 2, 30), t = []; for (const [off, a] of [[0, 0.8], [GRID.base, 1]]) for (let i = 0; i < GRID.bars; i++) t.push([(off + i * GRID.pitch) / s, a]); return t.sort((a, b) => a[0] - b[0]); };
export function gridSamples(sr, v, rand = Math.random) {
  const hits = gridTimes(v), bar = struck(sr, 0.24, [[132, 0.6, 0.03], [287, 0.35, 0.035], [611, 0.16, 0.045], [1090, 0.07, 0.04], [1840, 0.035, 0.03]], { knock: 0.6, dull: 0.25, attack: 0.0015, rand });
  const x = new Float32Array(Math.ceil(sr * (hits.at(-1)[0] + 0.3))), hard = 0.32 + 0.02 * num(v, 2, 14);
  for (const [t, a] of hits) { const at = Math.floor((t + rand() * 0.0025) * sr), g = a * hard * (0.75 + 0.5 * rand()), step = 0.97 + 0.06 * rand(); for (let i = 0; i * step < bar.length - 1; i++) { const p = i * step, j = Math.floor(p); x[at + i] += mix(bar[j], bar[j + 1], p - j) * g; } } return x;
}
/** The note the cheers are played on: a felt-hammered bar, mostly fundamental, at A4. */
export const feltNote = (sr) => struck(sr, 2.4, [[440, 0.5, 0.62], [880.6, 0.12, 0.34], [1322, 0.05, 0.2], [2430, 0.02, 0.05], [220, 0.1, 0.7]], { attack: 0.007 });
/** [seconds, semitones from A4, loudness]: open fifths and a major chord in D, low and unhurried. */
export const CHEER = { segment: [[0, 0, 0.7], [0.17, 5, 0.8]], best: [[0, 0, 0.6], [0.15, 5, 0.7], [0.32, 9, 0.85], [0.34, 0, 0.35]], badge: [[0, 5, 0.6], [0.2, 2, 0.5], [0.42, 9, 0.75]], finish: [[0, -7, 0.7], [0.24, 0, 0.6], [0.48, 5, 0.65], [0.74, 9, 0.7], [1.25, -7, 0.6], [1.27, 0, 0.5], [1.29, 5, 0.5], [1.32, 12, 0.6]] };
/** The open air's answer: a short, thin, dying hiss that puts a bird behind a wall rather than inside the ear. */
function air(sr, rand) { const n = Math.floor(sr * 0.8), x = new Float32Array(n); let y = 0; for (let i = 0; i < n; i++) { y += ((rand() * 2 - 1) - y) * 0.45; x[i] = i < sr * 0.012 ? 0 : y * Math.exp(-i / (0.16 * sr)) * (0.4 + 0.6 * rand()) * Math.min(1, (n - i) / (0.1 * sr)); } return x; }

// --- songs: lists of notes [start s, length s, Hz at start, Hz at end, loudness] ----------------
const repeat = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat();
/** Two to four seconds of a skylark: short figures, each said a few times over, with hardly a breath between. */
export function larkPhrase(rand = Math.random) {
  const out = [], end = 2 + 2.2 * rand(); let t = 0;
  while (t < end) { const f = 2500 + 2900 * rand(), d = 0.028 + 0.06 * rand() ** 1.5, bend = 0.72 + 0.62 * rand(), n = 2 + Math.floor(rand() * 6), gap = 0.012 + 0.035 * rand(), a = 0.35 + 0.65 * rand(), two = rand() < 0.4 ? 0.8 + 0.5 * rand() : 0;
    for (let i = 0; i < n; i++) { out.push([t, d, f, num(f * bend, 1900, 6800), a * (0.85 + 0.3 * rand())]); t += d + gap; if (two) { out.push([t, d * 0.7, num(f * two, 1900, 6800), f, a * 0.7]); t += d * 0.7 + gap; } } t += 0.02 + 0.05 * rand(); }
  return out;
}
export const SONGS = {
  greatTit: (r) => { const f = 3900 + 500 * r(), k = 0.76 + 0.06 * r(); return repeat(3 + Math.floor(r() * 4), (i) => [[i * 0.36, 0.11, f, f * 0.985, 0.9], [i * 0.36 + 0.16, 0.14, f * k, f * k * 0.99, 0.75]]); },
  chaffinch: (r) => { const out = []; let t = 0, f = 4700 + 500 * r(); for (let i = 0; i < 12; i++) { const d = 0.1 - i * 0.004; out.push([t, d * 0.6, f * 1.12, f * 0.86, 0.45 + i * 0.035]); t += d + 0.03 - i * 0.001; f *= i % 4 === 3 ? 0.86 : 0.985; } return [...out, [t, 0.07, 2700, 4300, 0.9], [t + 0.09, 0.13, 4600, 2500, 0.9]]; },
  robin: (r) => { const out = []; let t = 0; for (let i = 0; i < 7 + r() * 7; i++) { const f = 2700 + 3800 * r() ** 1.2, d = 0.05 + 0.2 * r() ** 2, n = r() < 0.3 ? 4 : 1; for (let j = 0; j < n; j++) { out.push([t, n > 1 ? 0.035 : d, f, num(f * (0.8 + 0.45 * r()), 2300, 7200), 0.35 + 0.5 * r()]); t += (n > 1 ? 0.035 : d) + 0.015; } t += 0.02 + 0.11 * r(); } return out; },
  chiffchaff: (r) => { const out = []; let t = 0; for (let i = 0; i < 7 + r() * 8; i++) { const hi = r() < 0.5; out.push([t, 0.09, hi ? 5600 : 4700, hi ? 4300 : 3500, 0.7]); t += 0.3 + 0.03 * r(); } return out; },
  pigeon: (r) => { const f = 455 + 45 * r(); return repeat(2 + Math.floor(r() * 2), (i) => { const t = i * 2.65; return [[t, 0.24, f * 0.95, f, 0.6], [t + 0.36, 0.6, f, f * 1.07, 1], [t + 1.08, 0.42, f * 1.03, f * 0.96, 0.8], [t + 1.68, 0.2, f * 0.98, f, 0.6], [t + 2.0, 0.34, f, f * 0.95, 0.6]]; }); },
  curlew: (r) => { const f = 1150 + 150 * r(), out = [[0, 0.32, f, f * 1.12, 0.5], [0.42, 0.42, f * 1.05, f * 1.75, 0.8]]; let t = 1.05; for (let i = 0; i < 5 + r() * 5; i++) { const d = 0.24 - i * 0.014; out.push([t, d, f * (1.2 + i * 0.03), f * (1.75 + i * 0.03), 0.9 - i * 0.05]); t += d + 0.035; } return out; },
  owl: (r) => { const f = 780 + 70 * r(), t = 1.9 + 1.1 * r(); return [[0, 0.75, f, f * 0.94, 0.9], [t, 0.1, f * 0.9, f * 0.92, 0.35], ...repeat(6, (i) => [[t + 0.3 + i * 0.085, 0.08, f * 0.96, f * 0.98, 0.3 + i * 0.07]]), [t + 0.82, 0.85, f, f * 0.93, 0.95]]; },
};

// --- the instrument -----------------------------------------------------------------------
const STILL = { v: 0, air: 0, gust: 0, power: 0, cadence: 0, coasting: false, brake: 0, grade: 0, effort: 0, surface: "tarmac", rain: 0, trees: 0, water: 0, sheep: 0, night: 0, season: 6, height: 0 };
const MAX_VOICES = 20, TICK = 0.04;                                          // controls are moved 25 times a second; the audio clock smooths between
const shop = () => { try { const s = globalThis.window ? globalThis.localStorage : null; return s && typeof s.getItem === "function" ? s : null; } catch { return null; } };

export class Sound {
  #volume = 0.6; #muted = false; #timer = 0; #last = new Map(); #layers = {}; #building = null; #heard = false;
  /** Options are for tests and offline rendering only: { context, storage, random }. */
  constructor({ context = null, storage = shop(), random = Math.random } = {}) {
    this.ctx = null; this.on = false; this.given = context; this.storage = storage; this.rand = random; this.voices = new Set(); this.levels = { ...MIX };
    this.state = { ...STILL }; this.held = 0; this.heave = 0; this.slow = { gust: 0, tyre: 0, pan: 0, water: 0 }; this.crank = 0; this.turn = 0; this.breath = { next: 0, out: false }; this.lark = null; this.quiet = {}; this.surface = "tarmac"; this.rattle = -9;
    try { const s = JSON.parse(preference(storage, KEY) ?? "null"); if (s) { this.#volume = num(s.volume, 0, 1, 0.6); this.#muted = !!s.muted; } } catch { /* a private window, or nonsense in the store */ }
    globalThis.document?.addEventListener?.("visibilitychange", () => this.#settle());
  }
  get volume() { return this.#volume; } set volume(x) { this.#volume = num(x, 0, 1, this.#volume); this.#keep(); this.#settle(); }
  get muted() { return this.#muted; } set muted(x) { this.#muted = !!x; this.#keep(); this.#settle(); }
  /** Balance one layer while listening: sound.level("wind", 0.8). Names and defaults are in MIX. */
  level(name, x) { if (name in MIX) this.levels[name] = num(x, 0, 1.5, MIX[name]); return this.levels[name]; }
  #keep() { try { this.storage?.setItem(KEY, JSON.stringify({ volume: this.#volume, muted: this.#muted })); } catch { /* full or forbidden: it just is not remembered */ } }

  /** Resolves true once sound is running (or ready but muted), false if this browser has none or will not allow it yet: then call again from a click. */
  async start() {
    try {
      const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext; if (!this.ctx) { if (!this.given && !AC) return false; const c = this.given ?? new AC({ latencyHint: "interactive" }); this.#build(c); this.ctx = c; }
      this.on = true;
      // without a click behind it, resume() waits for ever: do not wait with it
      if (this.ctx.state !== "running") { const went = this.ctx.resume(); went?.catch?.(() => {}); await Promise.race([went, new Promise((ok) => setTimeout(ok, 600))]).catch(() => {}); }
      const ok = this.ctx.state === "running"; this.#settle(); return ok;
    } catch (e) { console.warn("No sound:", e); return false; }
  }
  stop() { this.on = false; this.#settle(); }
  /** One place decides whether anything should be heard: started, not muted, page in view. Otherwise fade, then let the audio thread sleep. */
  #settle() {
    const c = this.ctx; if (!c) return; clearTimeout(this.#timer); const play = this.on && !this.#muted && !globalThis.document?.hidden;
    if (play) { if (c.state !== "running") c.resume()?.catch?.(() => {}); this.#to(this.master.gain, 0.8 * this.#volume ** 1.5, this.#heard ? 0.12 : 0.5); this.#heard = true; }      // the square-ish law makes the slider feel even
    else { this.#to(this.master.gain, 0, 0.1); this.#timer = setTimeout(() => { if (c.state === "running") c.suspend()?.catch?.(() => {}); }, 550); this.#timer?.unref?.(); }
  }

  // --- wiring
  #to(param, x, tau = 0.09) { if (!Number.isFinite(x)) return; const was = this.#last.get(param); if (was !== undefined && (x === was || (x !== 0 && Math.abs(x - was) < 1e-4 + Math.abs(was) * 0.004))) return; this.#last.set(param, x); param.setTargetAtTime(x, this.ctx.currentTime, tau); }
  #buffer(c, ...ch) { const b = c.createBuffer(ch.length, ch[0].length, c.sampleRate); ch.forEach((x, i) => b.getChannelData(i).set(x)); return b; }
  #build(c) {
    const sr = c.sampleRate, r = this.rand, G = (g, to) => { const n = c.createGain(); n.gain.value = g; if (to) n.connect(to); return n; };
    const F = (type, f, Q, to) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = Q; if (to) n.connect(to); return n; };
    const loop = (buffer, rate, from, ...to) => { const n = c.createBufferSource(); n.buffer = buffer; n.loop = true; n.playbackRate.value = rate; for (const t of to) n.connect(t); n.start(0, from); return n; };
    const squash = c.createDynamicsCompressor(); squash.threshold.value = -16; squash.knee.value = 12; squash.ratio.value = 6; squash.attack.value = 0.003; squash.release.value = 0.25; squash.connect(c.destination);
    this.master = G(0, squash);
    // a layer is a gain into the master that is unplugged while silent, so that the audio thread does not work for nothing
    const layer = (name) => (this.#layers[name] = { gain: G(0), plugged: false, since: 0 }).gain;
    const n = Math.floor(sr * 5.3), hiss = this.#buffer(c, pink(n, r), pink(n, r)), m = Math.floor(sr * 11.7), gale = this.#buffer(c, windNoise(m, sr, r), windNoise(m, sr, r)), stones = this.#buffer(c, grit(Math.floor(sr * 4.1), sr, 55, r)), brook = this.#buffer(c, ...bubbles(Math.floor(sr * 7.9), sr, 42, r));
    const N = this.nodes = {};
    // wind: two readings of the same long gale at different speeds never line up again
    N.windCut = F("lowpass", 300, 0.4, layer("wind")); loop(gale, 1, 0, N.windCut); loop(gale, 0.83, 5, N.windCut);
    N.tyre = F("bandpass", 900, 0.45, layer("tyre")); N.grit = F("bandpass", 2300, 0.6, layer("grit")); N.stones = loop(stones, 1, 0, N.grit);
    N.brake = F("bandpass", 1500, 0.9, layer("brake")); N.spray = F("bandpass", 3000, 0.4, layer("rain")); loop(hiss, 1, 0, N.tyre, N.brake, N.spray);
    N.drops = F("lowpass", 1500, 0.8, layer("drops")); loop(stones, 0.71, 2, N.drops);
    // chain: roller hiss opened and shut at the rate the teeth meet it, with a trace of the buzz itself
    const am = G(0.6, layer("chain")), whirr = F("bandpass", 2700, 1.1, am), teeth = c.createOscillator(); teeth.type = "sawtooth"; teeth.frequency.value = 60; teeth.connect(G(0.4, am.gain)); teeth.connect(G(0.1, whirr)); teeth.start(); N.teeth = teeth.frequency;
    N.hub = loop(this.#buffer(c, hubTurn(Math.round(sr), HUB_CLICKS, r)), 1, 0, F("bandpass", 3300, 2.2, layer("hub")));
    N.lungs = G(0, layer("breath")); N.throat = F("bandpass", 800, 1.3, N.lungs); N.teethair = F("bandpass", 1900, 1.6, G(0.55, N.lungs));
    N.leaves = F("bandpass", 4300, 0.5, layer("leaves")); N.stream = F("bandpass", 850, 0.4, G(0.35, layer("water"))); loop(hiss, 0.91, 2.6, whirr, N.throat, N.teethair, N.leaves, N.stream);
    N.brook = [loop(brook, 1, 0, this.#layers.water.gain), loop(brook, 0.77, 3, this.#layers.water.gain)];
    // birds, sheep: straight, and once more through the open air
    const place = layer("place"), far = c.createConvolver(); far.buffer = this.#buffer(c, air(sr, r), air(sr, r)); this.place = G(1, place); this.place.connect(G(0.3, far)); far.connect(place);
    this.kit = { bell: this.#buffer(c, bellSamples(sr, 2180, r)), shift: this.#buffer(c, shiftSamples(sr, r)), felt: this.#buffer(c, feltNote(sr)) };
  }
  /** Move a layer towards a level; plug it in when it is needed, unplug it two seconds after it fell silent. */
  #layer(name, x, tau = 0.09) {
    const l = this.#layers[name], t = this.ctx.currentTime; x = num(x, 0, 1.5, 0); if (x < 4e-4) x = 0;
    if (x > 0) { l.since = t; if (!l.plugged) { l.gain.connect(this.master); l.plugged = true; } } else if (l.plugged && t - l.since > 2) { l.gain.disconnect(); l.plugged = false; }
    this.#to(l.gain.gain, x, tau);
  }

  // --- single sounds: made for the occasion, let go when they end
  get #live() { return !!this.ctx && this.on && !this.#muted && (this.ctx.state === "running" || !!this.ctx.startRendering); }
  /** `last` is the source whose end is the end of the whole voice. */
  #voice(nodes, last) { const v = { nodes }; this.voices.add(v); last.onended = () => { for (const n of nodes) n.disconnect(); this.voices.delete(v); last.onended = null; }; }
  #pan(p) { if (!this.ctx.createStereoPanner) return this.ctx.createGain(); const n = this.ctx.createStereoPanner(); n.pan.value = num(p, -1, 1, 0); return n; }
  #hit(buffer, gain, { rate = 1, at = 0, pan = 0 } = {}) {
    if (this.voices.size >= 2 * MAX_VOICES) return; const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), p = this.#pan(pan); s.buffer = buffer; s.playbackRate.value = rate; g.gain.value = num(gain, 0, 1.5, 0); s.connect(g); g.connect(p); p.connect(this.master); s.start(c.currentTime + at); this.#voice([s, g, p], s);
  }
  shift() { if (this.#live && this.voices.size < MAX_VOICES) this.#hit(this.kit.shift, this.levels.bike * (0.8 + 0.3 * this.rand()), { rate: 0.95 + 0.1 * this.rand(), at: 0.01 }); }
  bell() { if (this.#live) this.#hit(this.kit.bell, this.levels.bell, { rate: 0.997 + 0.006 * this.rand(), at: 0.005, pan: -0.15 }); }
  /** Also rung by update() when `surface` becomes "grid"; a second call for the same crossing is ignored. */
  grid() {
    if (!this.#live || this.ctx.currentTime - this.rattle < 1.5) return; this.rattle = this.ctx.currentTime;
    this.#hit(this.#buffer(this.ctx, gridSamples(this.ctx.sampleRate, this.state.v, this.rand)), this.levels.bike * 1.6, { at: 0.01 });
  }
  cheer(kind = "segment") { if (this.#live) for (const [t, semi, a] of CHEER[kind] ?? CHEER.segment) this.#hit(this.kit.felt, a * this.levels.cheer, { at: 0.02 + t, rate: 2 ** (semi / 12), pan: semi * 0.02 }); }
  /** Whistle a list of notes on one oscillator. Quiet, off to a side, and through the open air. */
  #sing(notes, { at, gain, pan, type = "sine", soft = 0.25 }) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), p = this.#pan(pan); o.type = type; g.gain.value = 0; o.connect(g); g.connect(p); p.connect(this.place); let end = at;
    o.frequency.value = num(notes[0][2], 60, 9000);                             // or Chrome plays the first few samples at its default 440 Hz: a click
    for (const [t, d, f0, f1, a] of notes) { const s = at + t, e = s + d, k = Math.min(d * 0.45, Math.max(0.006, d * soft)), x = num(a * gain, 0, 1); o.frequency.setValueAtTime(num(f0, 60, 9000), s); o.frequency.exponentialRampToValueAtTime(num(f1, 60, 9000), e); g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(x, s + k); g.gain.linearRampToValueAtTime(x * 0.7, e - k); g.gain.linearRampToValueAtTime(0, e); end = Math.max(end, e); }
    o.start(at); o.stop(end + 0.05); this.#voice([o, g, p], o); return end - at;
  }
  /** Meh. A buzzing throat, two mouth resonances, and a tremble of eight or nine a second. */
  #bleat() {
    const c = this.ctx, r = this.rand, s = this.state, lamb = s.season >= 3 && s.season < 9 && r() < 0.4, f = lamb ? 380 + 110 * r() : 165 + 80 * r(), at = c.currentTime + 0.05, d = (lamb ? 0.45 : 0.7) + 0.5 * r(), a = this.levels.sheep * (0.25 + 0.75 * r()) * (0.35 + 0.65 * s.sheep);
    const o = c.createOscillator(), w = c.createOscillator(), wa = c.createGain(), shake = c.createGain(), g = c.createGain(), m1 = c.createBiquadFilter(), m2 = c.createBiquadFilter(), dull = c.createBiquadFilter(), p = this.#pan(r() * 1.6 - 0.8);
    const rate = 7.5 + 2.5 * r(), n = Math.round(d * rate * 2); o.type = "sawtooth"; o.frequency.value = f * 0.9; o.frequency.setValueAtTime(f * 0.9, at);
    for (let i = 1; i <= n; i++) o.frequency.linearRampToValueAtTime(f * (1.05 - 0.2 * (i / n) ** 2) * (i & 1 ? 1.035 : 0.965), at + (d * i) / n);
    w.frequency.value = rate; wa.gain.value = 0.35; shake.gain.value = 0.65; w.connect(wa); wa.connect(shake.gain);
    m1.type = m2.type = "bandpass"; m1.frequency.value = lamb ? 900 : 620; m1.Q.value = 3; m2.frequency.value = lamb ? 2100 : 1650; m2.Q.value = 4; dull.type = "lowpass"; dull.frequency.value = 1500 + 1500 * s.sheep; dull.Q.value = 0.3;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(a, at + 0.07); g.gain.linearRampToValueAtTime(a * 0.75, at + d * 0.6); g.gain.linearRampToValueAtTime(0, at + d);
    o.connect(shake); shake.connect(m1); shake.connect(m2); m1.connect(dull); m2.connect(dull); dull.connect(g); g.connect(p); p.connect(this.place); o.start(at); w.start(at); o.stop(at + d + 0.05); w.stop(at + d + 0.05); this.#voice([o, w, wa, shake, m1, m2, dull, g, p], o);
  }
  /** A pad catching for a moment: thin, wavering, gone before it annoys. */
  #squeal(brake) {
    const c = this.ctx, r = this.rand, at = c.currentTime + 0.02, d = 0.25 + 0.6 * r(), f = 1750 + 700 * r(), a = this.levels.brake * 0.1 * (0.5 + 0.5 * brake), g = c.createGain(), o = c.createOscillator(), h = c.createOscillator(), hg = c.createGain(); hg.gain.value = 0.3;
    for (const [n, k] of [[o, 1], [h, 2.02]]) { n.frequency.value = f * k; n.frequency.setValueAtTime(f * k, at); n.frequency.linearRampToValueAtTime(f * k * 1.03, at + d * 0.4); n.frequency.linearRampToValueAtTime(f * k * 0.95, at + d); n.start(at); n.stop(at + d + 0.05); }
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(a, at + 0.09); g.gain.linearRampToValueAtTime(a * 0.5, at + d * 0.6); g.gain.linearRampToValueAtTime(0, at + d); o.connect(g); h.connect(hg); hg.connect(g); g.connect(this.master); this.#voice([o, h, hg, g], o);
  }

  // --- every frame
  update(dt, input = {}) {
    if (!this.#live) return; const S = this.state, I = input ?? {}; for (const k in STILL) S[k] = typeof STILL[k] === "number" ? num(I[k], -1e5, 1e5, STILL[k]) : I[k] ?? STILL[k];
    this.held += num(dt, 0, 1, 0); if (this.held < TICK) return; dt = this.held; this.held = 0;
    const N = this.nodes, L = this.levels, r = this.rand, W = this.slow, now = this.ctx.currentTime, v = num(S.v, 0, 40), gust = num(S.gust, 0, 1), rain = num(S.rain, 0, 200), near = (x) => num(x, 0, 1);
    W.gust = wander(W.gust, dt, 2.6, r); W.tyre = wander(W.tyre, dt, 1.3, r); W.water = wander(W.water, dt, 3, r); W.pan = wander(W.pan, dt, 9, r);

    // wind. Gusts are more air, not just more loudness, so they brighten too; a breeze also moves on the open fell when standing still
    const fell = ramp(200, 600, S.height) * (1 - 0.7 * near(S.trees)), breeze = Math.abs(S.air - v) + 5 * gust, past = Math.max(0, Math.abs(S.air) * (1 + (0.09 + 0.22 * gust) * W.gust) + gust * 4 * Math.max(0, W.gust) + 1.2 * fell * (1 + 0.6 * W.gust));
    this.#layer("wind", windLevel(past) * L.wind, 0.18); this.#to(N.windCut.frequency, windCut(past), 0.2);

    // tyres. Rain wets a dry road even if nobody says so
    const surface = SURFACE[S.surface] ? S.surface : "tarmac", wet = surface === "wet" ? 1 : ramp(0.2, 1.5, rain), rub = tyreLevel(v, surface), hiss = surface === "wet" ? 0 : wet * 0.7;
    this.#layer("tyre", mix(rub, tyreLevel(v, "wet"), hiss) * (1 + 0.14 * W.tyre) * L.tyre, 0.12); this.#to(N.tyre.frequency, mix(tyreTone(v, surface), tyreTone(v, "wet"), hiss), 0.12);
    this.#layer("grit", SURFACE[surface].grit * (1 - Math.exp(-v / 5)) * L.tyre * 1.8, 0.06); this.#to(N.stones.playbackRate, 0.55 + v * 0.05, 0.1);
    if (surface === "grid" && this.surface !== "grid" && v > 0.5) this.grid(); this.surface = surface;

    // chain and hub
    const cad = num(S.cadence, 0, 250), coasting = !!S.coasting && v > 0.25; this.crank = (this.crank + (cad / 60) * dt) % 1;
    this.#layer("chain", coasting ? 0 : chainLevel(S.power, cad) * (0.8 + 0.2 * Math.cos(this.crank * TAU * 2)) * L.chain, 0.06); this.#to(N.teeth, Math.max(4, chainRate(cad, chainring(v, cad))), 0.08);      // two pushes a turn
    this.#layer("hub", coasting ? freewheelLevel(v) * L.hub : 0, coasting ? 0.05 : 0.025); this.#to(N.hub.playbackRate, Math.max(0.02, v / WHEEL), 0.06);

    // brakes: no rim is quite true, so the rub comes and goes once a turn
    const brake = near(S.brake); this.turn = (this.turn + (v / WHEEL) * dt) % 1; this.#layer("brake", brakeLevel(brake, v) * (1 + 0.18 * Math.cos(this.turn * TAU)) * L.brake, 0.05); this.#to(N.brake.frequency, 1000 + 70 * v + 500 * brake, 0.1);
    if (r() < squealChance(brake, v, wet) * dt && this.#rested("squeal", 2.5)) this.#squeal(brake);

    this.heave = breathLag(this.heave, S.effort, dt); this.#breathe(now, L.breath);

    // the place
    this.#layer("leaves", leafLevel(S.trees, breeze + 0.25 * v, S.season) * (1 + 0.35 * W.gust) * L.leaves, 0.5);
    this.#layer("water", near(S.water) ** 1.4 * (1 + 0.12 * W.water) * L.water, 0.4); this.#to(N.brook[0].playbackRate, 1 + 0.07 * W.water, 0.8); this.#to(N.brook[1].playbackRate, 0.77 - 0.05 * W.water, 0.8);
    const pour = rainLevel(rain); this.#layer("rain", pour * 0.55 * L.rain, 0.5); this.#layer("drops", pour * 0.9 * L.rain, 0.5);
    this.#wild(now, dt, placeRates(S));
  }
  /** True, and the clock restarts, if this voice has been quiet long enough: chance alone would bunch them. */
  #rested(name, secs) { const t = this.ctx.currentTime; if (t < (this.quiet[name] ?? 0)) return false; this.quiet[name] = t + secs * (0.8 + 0.6 * this.rand()); return true; }
  /** In through the nose and teeth, out through the mouth: written on the audio clock one half-breath ahead. */
  #breathe(now, level) {
    const B = this.breath, N = this.nodes, loud = breathLevel(this.heave); this.#layer("breath", loud * level, 0.4); if (loud < 0.004) { B.next = 0; return; }
    if (B.next < now) B.next = now + 0.02; if (B.next > now + 0.15) return;
    const r = this.rand, half = (60 / breathRate(this.heave)) * (B.out ? 0.56 : 0.44) * (0.93 + 0.14 * r()), t = B.next, a = (B.out ? 1 : 0.55) * (0.85 + 0.3 * r());
    N.throat.frequency.setTargetAtTime(B.out ? 620 + 160 * this.heave : 1250, t, 0.04); N.teethair.frequency.setTargetAtTime(B.out ? 1500 : 2900, t, 0.04);
    N.lungs.gain.setTargetAtTime(a, t, half * (B.out ? 0.09 : 0.2)); N.lungs.gain.setTargetAtTime(0, t + half * (B.out ? 0.3 : 0.58), half * (B.out ? 0.2 : 0.11)); B.next = t + half; B.out = !B.out;
  }
  #wild(now, dt, rate) {
    const r = this.rand, L = this.levels, room = this.voices.size < MAX_VOICES, come = (n) => r() < 1 - Math.exp((-n * dt) / 60);
    this.#layer("place", this.lark || now < (this.quiet.echo ?? 0) ? 1 : 0);
    const sing = (notes, o) => { this.#layer("place", 1, 0.01); this.quiet.echo = Math.max(this.quiet.echo ?? 0, now + 2 + this.#sing(notes, { at: now + 0.06, ...o })); };
    // a lark climbs and stays up for minutes, but you ride out from under it: bouts of a few phrases, drifting across
    if (!this.lark && room && come(rate.lark) && this.#rested("lark", 14)) this.lark = { left: 4 + Math.floor(r() * 8), next: now, pan: r() * 1.4 - 0.7, gain: 0.25 + 0.55 * r() };
    if (this.lark && now >= this.lark.next) { const k = this.lark; if (!k.left-- || rate.lark <= 0) this.lark = null; else { const notes = larkPhrase(r), e = notes.at(-1); k.pan = num(k.pan + (r() - 0.5) * 0.25, -0.9, 0.9); sing(notes, { gain: L.birds * k.gain, pan: k.pan }); k.next = now + e[0] + e[1] + 0.08 + 0.45 * r(); } }
    if (room && come(rate.curlew) && this.#rested("curlew", 25)) sing(SONGS.curlew(r), { gain: L.birds * (0.3 + 0.6 * r()), pan: r() * 1.8 - 0.9 });
    if (room && come(rate.wood) && this.#rested("wood", 2)) {
      const m = this.state.season, spring = m >= 3 && m < 8, pick = spring ? ["greatTit", "chaffinch", "chaffinch", "robin", "chiffchaff", "pigeon"] : ["robin", "robin", "robin", "pigeon"], who = pick[Math.floor(r() * pick.length) % pick.length];      // the robin is the one that sings all winter
      sing(SONGS[who](r), { gain: L.birds * (who === "pigeon" ? 1.3 : 0.7) * (0.25 + 0.75 * r() ** 1.5), pan: r() * 1.8 - 0.9, soft: who === "pigeon" ? 0.35 : 0.25 });
    }
    if (room && come(rate.owl) && this.#rested("owl", 12)) sing(SONGS.owl(r), { gain: L.birds * (0.35 + 0.6 * r()), pan: r() * 1.6 - 0.8, soft: 0.3 });
    if (room && come(rate.sheep) && this.#rested("sheep", 2.5)) { this.#layer("place", 1, 0.01); this.quiet.echo = Math.max(this.quiet.echo ?? 0, now + 3.5); this.#bleat(); }
  }
}
