// Riding together: a room with a short code, and where everyone in it is. Talks to server/server.mjs; the
// protocol is in docs/MULTIPLAYER.md. Every time here is performance.now(), in milliseconds.
const VERSION = 1, EVERY = 250, AHEAD = 600;       // ms between reports and maximum prediction horizon
const FINAL = new Set(["version", "replaced", "bad-hello", "bad-code"]);      // no use trying again after these
const KEEP = "neve-motion-room";

/** What `room.say(i)` can say. The server knows only how many there are (CHEERS there). */
export const CHEERS = ["Allez, allez!", "Nice climbing!", "Come on, dig in!", "Nearly at the top!", "Well ridden!", "Wait for me!", "On your wheel", "Easy now, bend ahead", "Regroup at the top?", "Tea stop?", "Thank you!", "One more?"];

/** Words for the reasons an `error`, a `close` or a failed join can carry. */
export const REASONS = {
  "no-room": "No room has that code.", "bad-code": "That is not a room code.", full: "That room is full.", "server-full": "No more rooms just now. Try again in a minute.",
  "too-many": "Too many connections from your address. Try again in a minute.", unreachable: "The room server did not answer.", version: "This page is out of date. Reload it.",
  replaced: "You joined this room in another tab.", "not-host": "Only the rider who has been here longest can start the countdown.", flood: "Disconnected: too many messages.",
};

const clock = () => performance.now(), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), num = (x) => (Number.isFinite(x) ? x : 0);
const failed = (reason) => Object.assign(Error(REASONS[reason] ?? reason), { reason });
const store = { get() { try { return JSON.parse(sessionStorage.getItem(KEEP)); } catch { return null; } }, set(x) { try { if (x) sessionStorage.setItem(KEEP, JSON.stringify(x)); else sessionStorage.removeItem(KEEP); } catch { /* private window, or not a browser */ } } };

function home() { const u = new URL("/ws", location.href); u.protocol = u.protocol === "https:" ? "wss:" : "ws:"; return u.href; }

export class Room {
  /** Is there a relay behind this page? Answers false, soon, when it is served by plain files. */
  static async available(url = home()) {
    const u = new URL("healthz", url); u.protocol = u.protocol === "wss:" ? "https:" : "http:";
    try { const r = await fetch(u, { cache: "no-store", signal: AbortSignal.timeout(2500) }), j = r.ok && await r.json(); return j?.relay === "neve-motion" && j.v === VERSION; } catch { return false; }
  }

  constructor({ url, sharing } = {}) {
    this.url = url ?? home(); this.others = new Map(); this.handlers = new Map(); this.me = null; this.clear();
    this.setSharing(sharing);
  }
  listen() {
    this.events = new AbortController();
    const options = { signal: this.events.signal };
    const wake = () => { if (globalThis.document?.visibilityState === "hidden") return; if (this.retry) this.connect(); else this.nudge(); };      // back from sleep or offline: do not wait for the next try
    globalThis.document?.addEventListener("visibilitychange", wake, options); globalThis.addEventListener?.("online", wake, options); globalThis.addEventListener?.("pageshow", wake, options);
    // The key that makes a reload the same rider is written only as the page goes, so a duplicated tab does not get it and is a rider of its own.
    globalThis.addEventListener?.("pagehide", () => { if (this.code && this.key) store.set({ code: this.code, key: this.key }); }, options);
  }
  clear() { Object.assign(this, { code: null, you: null, route: null, host: null, key: null, ws: null, open: false, tries: 0, offset: null, next: 0, heard: 0, asked: 0 }); }

  get connected() { return this.open; }
  get isHost() { return this.you !== null && this.host === this.you; }
  /** This page's address with the room in it, without the developer's shortcuts for where and how to start. */
  get link() {
    if (!this.code || !globalThis.location) return null;
    const u = new URL(location.href); u.hash = ""; for (const k of ["s", "w", "ride"]) u.searchParams.delete(k);
    u.searchParams.set("room", this.code); return u.href;
  }

  on(kind, fn) { let s = this.handlers.get(kind); if (!s) this.handlers.set(kind, (s = new Set())); s.add(fn); return () => s.delete(fn); }
  emit(kind, ...a) { for (const fn of [...(this.handlers.get(kind) ?? [])]) try { fn(...a); } catch (e) { console.error(e); } }

  /** Join a room, or make one if `code` is empty. Resolves { code, you, route }: ride that route, which may not be the one you asked for. */
  async join({ code = null, name = "", look = {}, route, kit } = {}) {
    this.leave();
    this.listen();
    this.me = { name, look, route, kit }; this.code = code ? String(code).toUpperCase().replace(/[\s-]/g, "") : null;
    const was = store.get(); if (was) store.set(null); if (this.code && was?.code === this.code) this.key = was.key;      // a reload: the same rider, coming back
    return new Promise((ok, no) => this.connect(ok, no));
  }

  connect(ok, no) {
    clearTimeout(this.retry); this.retry = null;
    const again = !!this.key; let ws, reason = "unreachable", done = false;
    const over = () => {
      if (done) return; done = true; clearTimeout(slow); if (this.ws !== ws) return no?.(failed("left"));
      this.ws = null; this.open = false;
      if (no) { this.clear(); this.others.clear(); this.stop(); return no(failed(reason)); }
      const retry = !FINAL.has(reason); this.emit("close", { reason, retry });
      if (retry) this.retry = setTimeout(() => this.connect(), Math.min(15_000, 500 * 2 ** this.tries++) * (0.7 + 0.6 * Math.random()));
      else { this.gone(); this.clear(); this.stop(); }
    };
    const slow = setTimeout(() => { this.drop(ws); over(); }, 10_000);
    try { ws = this.ws = new WebSocket(this.url); } catch { this.ws = ws; return over(); }
    ws.over = over;
    ws.onopen = () => { const { name, look, route, kit } = this.me; ws.send(JSON.stringify({ t: "hello", v: VERSION, room: this.code, name, look, route, ...(kit && { kit }), ...(again && { key: this.key, again: true }) })); };
    ws.onclose = over; ws.onerror = () => {};                    // a close always follows
    ws.onmessage = (e) => {
      if (this.ws !== ws) return; let m; try { m = JSON.parse(e.data); } catch { return; }
      this.heard = clock(); this.asked = 0;
      if (m.t === "error") { if (!this.open || m.reason === "flood" || FINAL.has(m.reason)) reason = m.reason; if (this.open) this.emit("error", { reason: m.reason, text: REASONS[m.reason] ?? m.reason }); return; }
      if (m.t !== "welcome") return this.hear(m);
      clearTimeout(slow); reason = "lost"; const first = !!ok; this.welcome(m, first);
      if (ok) { ok({ code: this.code, you: this.you, route: this.route }); ok = no = null; } else this.emit("open", { code: this.code, you: this.you, route: this.route });
    };
  }

  welcome(m, first) {
    this.offset = null; this.lag = 0; this.sync(m.at); this.open = true; this.tries = 0; this.next = 0;
    this.code = m.room; this.you = m.you; this.key = m.key; this.route = m.route; this.host = m.host;
    if (first) this.me.route = m.route;                          // if the room must be made again, it is for the route we all ride
    const here = new Set(m.riders.map((r) => r.id)); for (const id of [...this.others.keys()]) if (!here.has(id)) this.drops(id);
    // A restarted relay can have an earlier clock and reuse the same rider ids.
    for (const r of this.others.values()) { r.track.length = 0; r.drawn = null; }
    for (const r of m.riders) this.seat(r, m.at, first);
    if (m.go) this.count(m, null);
    this.probe();
    clearInterval(this.watch); this.watch = setInterval(() => this.nudge(), 5000); this.watch.unref?.();
  }

  /** The server's clock, in ours: the quickest frame so far tells. It creeps the other way in case the clocks drift. */
  sync(at) { const o = clock() - at - this.lag; this.offset = this.offset === null || o < this.offset ? o : this.offset + (o - this.offset) * 0.01; }

  seat({ id, name, look, kit, st }, at, quiet) {
    let r = this.others.get(id);
    if (r && (r.name !== name || r.kit !== kit || JSON.stringify(r.look) !== JSON.stringify(look))) { this.drops(id); r = null; }     // someone else has the number now, or they changed
    const isNew = !r; if (isNew) this.others.set(id, (r = { id, name, look, kit, s: 0, v: 0, w: null, c: null, g: 0, seen: 0, track: [], drawn: null, at: 0 }));
    if (st) this.report(r, st, at - st[6]);
    if (isNew && !quiet) this.emit("join", r);
  }
  drops(id) { const r = this.others.get(id); if (r) { this.others.delete(id); this.emit("leave", r); } }
  gone() { for (const id of [...this.others.keys()]) this.drops(id); }

  report(r, [s, v, w, c, , g, , lane], t) {
    const last = r.track[r.track.length - 1];
    if (last && t < last.t) return;
    // Bicycles do not roll backwards or leap ahead: that is a rider starting again from somewhere else.
    if (last && (s < last.s - 3 || s - last.s > (Math.max(v, last.v) * Math.max(0, t - last.t)) / 1000 + 40)) { r.track.length = 0; r.drawn = null; }
    while (r.track.length && r.track[r.track.length - 1].t >= t) r.track.pop();
    r.track.push({ t, s, v, lane }); if (r.track.length > 2) r.track.shift();
    Object.assign(r, { s, v, w, c, g, lane, seen: t + this.offset });
  }
  count(m, by) { const at = m.go + this.offset; this.emit("start", { at, in: Math.max(0, (at - clock()) / 1000), by }); }

  hear(m) {
    if (m.t === "riders") {
      this.sync(m.at); const ids = [];
      for (const [id, ...st] of m.r) { const r = this.others.get(id); if (r) { this.report(r, st, m.at - st[6]); ids.push(id); } }
      return ids.length ? this.emit("state", ids) : undefined;
    }
    if (m.t === "pong") {
      const half = (clock() - this.probed) / 2;
      if (half >= 0 && half <= 300) { this.lag = half; this.offset = clock() - m.at - half; }
      return;
    }
    if (m.t === "join") { this.host = m.host; return this.seat(m.rider, (clock() - this.offset), false); }
    if (m.t === "leave") { this.host = m.host; return this.drops(m.id); }
    if (m.t === "start") return this.count(m, m.id);
    const r = this.others.get(m.id); if (!r) return;
    if (m.t === "bell" || m.t === "wave") this.emit(m.t, r);
    else if (m.t === "say") { if (CHEERS[m.i]) this.emit("say", r, CHEERS[m.i], m.i); }
    else if (m.t === "finish") this.emit("finish", r, { time: m.time, segment: m.segment ?? null });
  }

  /** Current position for the wake. Estimate short accelerations and sideways
   * motion from the last two samples. A stalled connection loses its shelter. */
  predict(id, now = clock()) {
    const r = this.others.get(id), last = r?.track.at(-1);
    if (!last) return null;
    const age = Math.max(0, now - this.offset - last.t), dt = Math.min(age, AHEAD) / 1000;
    const prev = r.track.at(-2), span = prev && (last.t - prev.t) / 1000;
    const recent = span >= 0.1 && span <= 0.6;
    const a = recent ? clamp((last.v - prev.v) / span, -5, 3) : 0;
    const lateral = recent && last.lane != null && prev.lane != null ? clamp((last.lane - prev.lane) / span, -1.25, 1.25) : 0;
    const v = Math.max(0, last.v + a * dt);
    return { s: last.s + (last.v + v) * dt / 2, v: age < AHEAD ? v : 0,
      lane: last.lane == null ? null : last.lane + lateral * dt, weight: clamp((1500 - age) / (1500 - AHEAD), 0, 1) };
  }

  /** Draw near the predicted wheel, easing corrections independently of physics. */
  at(id, now = clock(), sample = this.predict(id, now)) {
    if (!sample) return null;
    const r = this.others.get(id), { s, v } = sample;
    // Late or uneven reports move the answer a little. Ease into it, and hold still rather than roll back.
    const dt = (now - r.at) / 1000;
    if (r.drawn === null || dt > 1 || Math.abs(s - r.drawn) > 60) r.drawn = s;
    else if (dt > 0) { const p = r.drawn + v * dt; r.drawn = Math.max(r.drawn, p + (s - p) * (1 - Math.exp(-dt / 0.15))); }
    if (dt > 0 || !r.at) r.at = now;
    return r.drawn;
  }

  post(m) { if (!this.open || this.ws?.readyState !== 1) return false; this.ws.send(JSON.stringify(m)); return true; }
  setSharing({ power = true, cadence = true } = {}) {
    // Clear cached readings even if the rider is back in the menu and no longer moving.
    if ((this.power && !power) || (this.cadence && !cadence))
      this.post({ t: "hide", w: !power, c: !cadence });
    this.power = power;
    this.cadence = cadence;
  }
  /** Where we are. Call it every frame: it reports four times a second. */
  send({ s, v, lane, w, c, g = 0 }) {
    const now = clock(); if (!this.open || now < this.next || !Number.isFinite(s) || this.ws.bufferedAmount > 4096) return;
    this.next = now - this.next > EVERY ? now + EVERY : this.next + EVERY;
    const f = (x, lo, hi, k) => Math.round(clamp(num(x), lo, hi) * k) / k;
    const state = { t: "state", k: Math.round(now), lag: Math.round(this.lag),
      s: f(s, 0, 1e6, 100), v: f(v, 0, 50, 100), g: f(g, -1.6, 1.6, 1000) };
    if (lane != null) state.lane = f(lane, -20, 20, 100);
    if (this.power && Number.isFinite(w)) state.w = f(w, 0, 3000, 1);
    if (this.cadence && Number.isFinite(c)) state.c = f(c, 0, 250, 1);
    this.post(state);
  }
  bell() { return this.post({ t: "bell" }); }
  wave() { return this.post({ t: "wave" }); }
  say(i) { return !!CHEERS[i] && this.post({ t: "say", i }); }
  start(seconds = 10) { return this.post({ t: "start", in: clamp(num(seconds), 0, 120) }); }
  /** `time` in seconds. `segment` is an id, not a sentence: anything else in it becomes dashes. */
  finish({ time, segment } = {}) {
    const id = segment ? String(segment).normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^[-.]+|-+$/g, "").slice(0, 64) : "";
    return this.post({ t: "finish", time: clamp(num(time), 0, 360_000), ...(id && { segment: id }) });
  }

  probe() {
    if (!this.post({ t: "ping" })) return;
    this.probed = this.asked = clock();
  }
  /** Is the line still alive? After a sleep the browser may not know that it is not. */
  nudge() {
    if (!this.open) return; const now = clock();
    if (this.asked && now - this.asked > 6000) { const ws = this.ws; this.drop(ws); return ws.over(); }
    if (!this.asked && (now - this.heard > 15_000 || now - this.probed > 30_000)) this.probe();
  }
  drop(ws, code = 3000) { if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; try { ws.close(code); } catch { /* already gone */ } } }
  stop() { this.events?.abort(); clearTimeout(this.retry); clearInterval(this.watch); this.retry = this.watch = null; }

  /** Leave for good. The room forgets us at once; `join` starts afresh. */
  leave() {
    this.stop(); const ws = this.ws; this.gone(); this.clear(); if (ws) { this.drop(ws, 1000); ws.over(); }
  }
}
