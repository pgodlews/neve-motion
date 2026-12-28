// ANT+: one radio stick, one channel for each kind of sensor.
import { Source, Queue, within, sleep } from "./source.js";
import { UsbPort, chooseStick, isStick } from "./antusb.js";
import * as P from "./parse.js";
import { airChanged } from "./road.js";
const { ANT, EVENT } = P;

// Every ANT+ profile is on 2457 MHz. The period is the time between messages, in 1/32768 s.
export const PROFILES = {
  heart: { type: 120, period: 8070, name: "heart rate" }, trainer: { type: 17, period: 8192, name: "trainer" }, power: { type: 11, period: 8182, name: "power meter" },
  cadence: { type: 122, period: 8102, name: "cadence" }, speed: { type: 123, period: 8118, name: "speed" }, both: { type: 121, period: 8086, name: "speed and cadence" },
};
const RF = 57, NET = 0, SEARCH = 12;                              // 12 x 2.5 s, then the channel closes and is opened again

/** The stick's own conversation: set up, channels, replies. Calls back with what it hears; knows nothing of watts. */
export class Radio {
  constructor(port, env) {
    Object.assign(this, { port, env, frames: new P.Deframer(), setup: new Queue(), air: new Queue(), waits: new Set(), channels: [], alive: false });
    port.onbytes = (b) => { for (const m of this.frames.push(b)) try { this.hear(m); } catch (e) { console.warn("ANT message ignored", e); } };
  }
  /** Waits for a message that `test` accepts. */
  expect(test, ms, text) { let w; const p = new Promise((ok) => this.waits.add((w = { test, ok }))); return within(this.env, p, ms, text).finally(() => this.waits.delete(w)); }
  hear(m) {
    for (const w of this.waits) if (w.test(m)) { this.waits.delete(w); w.ok(m); break; }
    const c = this.channels[m.data[0] & 0x1f]; if (!c) return;
    if (m.id === ANT.broadcast || m.id === ANT.acknowledged) {
      if (m.data.length < 9) return;
      if (!c.number) this.whoIs(c);
      c.on.data(m.data.subarray(1, 9));
    } else if (m.id === ANT.channelId) { const n = m.data[1] | (m.data[2] << 8); if (n && !c.number) { c.number = n; c.on.found(n); } }
    else if (m.id === ANT.event && m.data[1] === 1) {             // 1 marks an event on air, anything else answers one of our messages
      if (m.data[2] === EVENT.goToSearch) c.on.lost(); else if (m.data[2] === EVENT.closed && !c.closing) { c.on.lost(); this.reopen(c); }
    }
  }
  /** We asked for any device: find out which one answered. Asked again now and then until the stick says. */
  whoIs(c) { const t = this.env.now(); if (t - (c.asked ?? -1e9) < 1000) return; c.asked = t; this.send(ANT.request, [c.n, ANT.channelId]).catch(() => {}); }
  send(id, data) { return this.port.send(P.frame(id, data)); }
  /** A set-up message, and the stick's word that it accepted it. */
  tell(id, data, ms = 1000) {
    return this.setup.run(async () => {
      const answer = this.expect((m) => m.id === ANT.event && m.data[0] === data[0] && m.data[1] === id, ms, "The ANT+ stick does not answer. Unplug it, plug it back in and try again."); answer.catch(() => {});
      await this.send(id, data); const code = (await answer).data[2];
      if (code) throw Object.assign(Error(`The ANT+ stick refused a setting (message ${id}, code ${code}).`), { code });
    });
  }
  async start(networkKey) {
    for (let n = 0; ; n++) try {
      const up = this.expect((m) => m.id === ANT.startup, 1000, "no start-up message").catch(() => {});       // older sticks do not send one
      await this.send(ANT.reset, [0]); await up; await sleep(this.env, 500);
      await this.tell(ANT.networkKey, [NET, ...networkKey]); this.alive = true; return;
    } catch (e) { if (n) throw e; }
  }
  /** Opens a channel that listens for one kind of device. number 0 means any. `on` is { data, found, lost }. */
  async listen(profile, number, on) {
    let n = 0; while (this.channels[n]) n++; const c = { n, profile, number, on, closing: false }; this.channels[n] = c;
    try {
      await this.tell(ANT.assign, [n, 0x00, NET]); await this.aim(c); await this.tell(ANT.period, [n, profile.period & 255, profile.period >> 8]); await this.tell(ANT.frequency, [n, RF]);
      // Search at low priority only: a search for a strap that is not there must not interrupt the trainer's channel.
      try { await this.tell(ANT.searchTimeout, [n, 0]); await this.tell(ANT.lowPrioritySearch, [n, SEARCH]); } catch (e) { if (!e.code) throw e; await this.tell(ANT.searchTimeout, [n, SEARCH]); }
      await this.tell(ANT.open, [n]); return c;
    } catch (e) { this.channels[n] = undefined; throw e; }
  }
  aim(c) { return this.tell(ANT.channelId, [c.n, c.number & 255, c.number >> 8, c.profile.type, 0]); }
  /** The search ran out and the stick closed the channel. Open it again, for as long as it is wanted. */
  async reopen(c) {
    if (c.opening) return; c.opening = true;
    for (let wait = 500; this.alive && !c.closing; wait = Math.min(10000, wait * 2)) { await sleep(this.env, wait); if (!this.alive || c.closing) break; try { await this.aim(c); await this.tell(ANT.open, [c.n]); break; } catch {} }
    c.opening = false;
  }
  /** Eight bytes to the device, delivered for certain or an error. The stick can do one at a time. */
  deliver(c, bytes) {
    return this.air.run(async () => {
      for (let n = 0; n < 4; n++) {
        if (!this.alive || c.closing) throw Error("The ANT+ channel is closed.");
        const end = this.expect((m) => m.id === ANT.event && m.data[0] === c.n && ((m.data[1] === 1 && [EVENT.transferDone, EVENT.transferFailed, EVENT.goToSearch, EVENT.closed].includes(m.data[2])) || (m.data[1] === ANT.acknowledged && m.data[2])), 2000, "no answer").then((m) => m.data[1] === 1 && m.data[2], () => 0);
        await this.send(ANT.acknowledged, [c.n, ...bytes]); const r = await end;
        if (r === EVENT.transferDone) return; if (r === EVENT.goToSearch || r === EVENT.closed) break;
        await sleep(this.env, 250);
      }
      throw Error("The trainer did not take the command.");
    });
  }
  async silence(c) {
    c.closing = true; if (!this.alive) return;
    const shut = this.expect((m) => m.id === ANT.event && m.data[0] === c.n && m.data[1] === 1 && m.data[2] === EVENT.closed, 1500, "").catch(() => {});
    try { await this.tell(ANT.close, [c.n]); await shut; await this.tell(ANT.unassign, [c.n]); } catch {}
    this.channels[c.n] = undefined;
  }
  async stop() { this.alive = false; for (const c of this.channels) if (c) c.closing = true; try { await this.send(ANT.reset, [0]); } catch {} await this.port.close(); }
}

/** One kind of ANT+ sensor, as the hub sees it. */
export class AntSource extends Source {
  constructor(hub, base, kind, number = 0) {
    super(hub, { id: `ant:${kind}`, name: "", kind: kind === "speed" || kind === "both" ? "cadence" : kind, via: "ant", status: "searching" });
    this.base = base; this.sort = kind; this.profile = PROFILES[kind]; this.number = number; this.channel = null; this.title();
  }
  title() { this.view.name = `ANT+ ${this.profile.name}${this.number ? " " + this.number : ""}`; }
  // Many trainers also broadcast as a power meter, under the same number. That copy is not a better measurement, so it comes last.
  get rank() { return this.sort === "power" && (!this.number || this.number === this.base.sources.get("trainer")?.number) ? "copy" : this.view.kind; }
  async listen(radio) {
    this.fresh();
    this.channel = await radio.listen(this.profile, this.number, {
      data: (d) => { if (!this.belt && this.sort === "trainer" && P.isTreadmill(d)) { this.belt = true; this.able({ slope: false, erg: false }); } if (!this.on) { this.fresh(); this.begin(); } this.decode(d); },
      found: (n) => { this.number = n; this.title(); this.hub.remember(); this.hub.changed(this); }, lost: () => { if (this.on) this.status("lost"); },
    });
  }
  fresh() { this.turns = { crank: new P.Turns(), wheel: new P.Turns() }; this.last = null; this.beat = null; this.asks = 0; this.askedAt = -Infinity; this.proven = new Set(); this.air = { wind: 0, cw: 0.51, draft: 1 }; }
  begin() {
    const k = this.sort, t = k === "trainer";
    this.able({ power: t || k === "power", cadence: t || k === "cadence" || k === "both", speed: t || k === "speed" || k === "both", heart: k === "heart", slope: t && !this.belt, erg: t && !this.belt }); this.status("connected");
  }
  decode(d) {
    const now = this.env.now();
    if (this.sort === "heart") {
      const h = P.parseAntHeart(d), b = this.beat; this.battery(h);
      if (b && b.beats === h.beats && b.beatTime === h.beatTime) return;           // the same beat again says nothing about the heart now
      this.beat = h; const rr = h.rr ?? (b && ((h.beats - b.beats + 256) & 255) === 1 ? (((h.beatTime - b.beatTime + 65536) % 65536) * 1000) / 1024 : undefined);
      this.push({ heart: h.heart, rr: rr > 200 && rr < 3000 ? rr : undefined });
    } else if (this.sort === "power") { const p = P.parseBikePower(d); if (p.page === 0x10) { if (p.cadence !== undefined) this.able({ cadence: true }); this.effort(p, now); } else this.battery(p); }
    else if (this.sort === "trainer") {
      const p = P.parseFec(d);
      if (p.page === 0x19) { this.effort(p, now); if (p.needs.userConfig && !this.told) { this.told = true; this.tellRider(); } }
      else if (p.page === 0x10) this.push({ speed: p.speed, heart: p.heart });
      else if (p.page === 0x11 && !this.belt && this.hub.test?.device === this) this.push({ resistance: p.resistance });
      else if (p.page === 0x36 && !this.belt) { this.caps = p; this.able({ slope: p.simulation, erg: p.power }); }
      else if (p.page === 0x47) this.verdict(p); else this.battery(p);
    } else { const m = P.parseAntSpeedCadence(d, this.profile.type), c = m.crank && this.turns.crank.add(m.crank, now), w = m.wheel && this.turns.wheel.add(m.wheel, now); this.push({ cadence: c, speed: w === undefined ? undefined : (w * P.WHEEL) / 60 }); }
  }
  /** Power pages carry a count of measurements. While it stands still the page is only a repeat; if it stands still for long, the legs do too. */
  effort(p, now) {
    const q = this.last; if (q && q.event === p.event) { if (now - q.now > 2500) this.push({ power: 0, cadence: p.cadence === undefined ? undefined : 0 }); return; }
    const missed = q && now - q.now < 5000 && ((p.event - q.event + 256) & 255) > 1; this.last = { ...p, now };
    this.push({ power: p.power, cadence: p.cadence, mean: missed ? P.meanPower(q, p) : undefined });
  }

  // --- control
  tell(bytes) { if (this.belt) return Promise.reject(Error("Nothing is ever sent to a treadmill.")); if (!this.channel || !this.base.radio) return Promise.reject(Error("The ANT+ stick is not connected.")); return this.base.radio.deliver(this.channel, bytes); }
  tick(now) { if (this.sort === "trainer" && this.on && !this.caps && this.asks < 5 && now - this.askedAt > 4000) { this.asks++; this.askedAt = now; this.tell(P.encodeRequestPage(0x36)).catch(() => {}); } }
  tellRider() { const r = this.hub.rider; return this.tell(P.encodeUserConfig(r ?? {})).catch(() => {}); }
  async apply(want) {
    const erg = want.erg !== undefined, page = erg ? 0x31 : 0x33;
    // Wind has a page of its own, sent only once it differs from the trainer's defaults.
    if (!erg && airChanged(this.air, want)) {
      await this.tell(P.encodeFecWind(want)); this.air = want;
    }
    await this.tell(erg ? P.encodeFecPower(want.erg) : P.encodeFecTrack(want));
    if (!this.proven.has(page)) await this.tell(P.encodeRequestPage(0x47)).catch(() => {});       // delivered is not the same as obeyed: ask once
  }
  verdict({ command, status }) {
    if (command !== 0x31 && command !== 0x33) return; if (status === "pass") this.proven.add(command);
    if (status === "not supported") this.able(command === 0x31 ? { erg: false } : { slope: false });
    if (status === "fail" || status === "rejected") {
      if (command === 0x33 && this.hub.test?.device === this) this.hub.stopTest("The trainer rejected the test slope.");
      if (!this.proven.has(command)) { this.sent = null; this.fails++; }
    }
  }
  async close() {
    this.closed = true; const { radio } = this.base; if (!radio || !this.channel) return;
    if (this.sort === "trainer" && this.on && this.sent) {
      if (this.air.wind || this.air.cw !== 0.51 || this.air.draft !== 1) await this.tell(P.encodeFecWind()).catch(() => {});
      await this.tell(P.encodeFecTrack({ grade: 0 })).catch(() => {});
    }
    await radio.silence(this.channel); this.channel = null;
  }
}

/** Keeps the stick and its sensors together: starts them, brings them back after an unplugging, lets them go. */
export class AntBase {
  #networkKey;
  constructor(hub, usb, key) {
    if (key != null) this.setKey(key);
    Object.assign(this, { hub, env: hub.env, usb, radio: null, sources: new Map(), q: new Queue() });
    usb?.addEventListener?.("connect", (e) => { if (!isStick(e.device) || hub.closed) return; if (this.sources.size) this.back(500); else this.restore().catch((err) => hub.problem(err.message)); });
  }
  // A licensed key belongs to this page session only. Never put it in saved sensor settings.
  setKey(key) {
    const hex = typeof key === "string" ? key.replace(/\s+/g, "") : "";
    if (!/^[0-9a-f]{16}$/i.test(hex)) throw Error("Enter your ANT+ network key as 16 hexadecimal digits.");
    this.#networkKey = Uint8Array.from(hex.match(/../g), pair => parseInt(pair, 16));
  }
  get configured() { return !!this.#networkKey; }
  /** The stick went away or came back. If it is there, carry on where we were. */
  async back(wait) {
    await sleep(this.env, wait);
    try { const device = (await this.usb.getDevices()).find(isStick); if (device && !this.radio && this.sources.size && !this.hub.closed) await this.start(device); } catch (e) { this.hub.problem(e.message); }
  }
  /** From a click. Asks for the stick if needed, then listens for these kinds. Kinds that are still searching search for any device again. */
  async add(kinds) {
    if (!this.configured) throw Error("Enter your ANT+ network key first.");
    for (const k of kinds) if (!PROFILES[k]) throw Error(`Unknown kind of ANT+ sensor: ${k}`);
    const device = this.radio ? null : await chooseStick(this.usb), old = [...this.sources.values()].filter((s) => kinds.includes(s.sort) && !s.on);
    await this.start(device, kinds, old);
    return kinds.map((k) => this.sources.get(k));
  }
  start(device, kinds = [], again = []) {
    return this.q.run(async () => {
      const made = [];
      for (const s of again) { await s.close(); this.sources.delete(s.sort); this.hub.dropped(s); }
      try {
        for (const k of kinds) if (!this.sources.has(k)) { const s = new AntSource(this.hub, this, k, again.some((o) => o.sort === k) ? 0 : this.hub.memory.ant[k] ?? 0); made.push(s); this.sources.set(k, s); this.hub.joined(s); }
        if (!this.radio) {
          if (!device) throw Error("The ANT+ stick was unplugged. Plug it in and try again.");
          const port = new UsbPort(device), radio = new Radio(port, this.env); await port.open();
          port.onclose = () => { radio.alive = false; if (this.radio === radio) this.radio = null; for (const s of this.sources.values()) { s.channel = null; s.status("lost"); } this.back(2000); };
          try { await radio.start(this.#networkKey); } catch (e) { await radio.stop(); throw e; } this.radio = radio; for (const s of this.sources.values()) s.channel = null;
        }
        for (const s of this.sources.values()) if (!s.channel) { await s.listen(this.radio); s.status("searching"); }
      } catch (e) { for (const s of made) { this.sources.delete(s.sort); this.hub.dropped(s); await s.close().catch(() => {}); } if (!this.sources.size) await this.quit(); throw e; }
    });
  }
  /** At page load, without a prompt: only if the stick was allowed before and sensors were found with it. */
  async restore() {
    if (!this.configured) return;
    const kinds = Object.keys(this.hub.memory.ant).filter((k) => PROFILES[k]); if (!kinds.length || !this.usb?.getDevices) return;
    const device = (await this.usb.getDevices()).find(isStick); if (device && !this.radio) await this.start(device, kinds);
  }
  async remove(s) { this.sources.delete(s.sort); await this.q.run(async () => { await s.close(); if (!this.sources.size) await this.quit(); }); }
  async quit() { const r = this.radio; this.radio = null; if (r) await r.stop(); }
}
