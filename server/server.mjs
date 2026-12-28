// Névé Motion's server: the static app in web/, and a small relay that lets friends in a room see each other.
//
//     node server/server.mjs            # http://localhost:7860/, or $PORT
//
// Everything about rooms lives in memory and is gone when the process stops. The wire protocol is in docs/MULTIPLAYER.md.
import { createReadStream, realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import { isIP } from "node:net";
import path from "node:path";
import { randomBytes, randomInt } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";
import { colours, options, scales, validScale } from "../web/js/appearance.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VERSION = 1;
export const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";      // no 0 O 1 I L
export const CHEERS = 12;                                        // how many cheers web/js/room.js lists
export const LIMITS = {
  riders: 16, rooms: 2000, sockets: 4000, perAddress: 8, joinsPerMinute: 60,
  bytes: 1024, rate: 12, drops: 60, strikes: 8,                  // messages a second; dropped or malformed ones before the socket is closed
  tick: 250, grace: 60_000, ping: 20_000, hello: 10_000,         // milliseconds
};

// --- static files ------------------------------------------------------------------------
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".wasm": "application/wasm", ".nvpk": "application/octet-stream",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon",
  ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".mp3": "audio/mpeg", ".woff2": "font/woff2",
};

/** The file a URL path names, or null if it names nothing we would serve. */
function locate(root, url) {
  let p;
  try { p = decodeURIComponent(url.split(/[?#]/, 1)[0]); } catch { return null; }
  if (!p.startsWith("/") || p.includes("\0") || p.includes("\\")) return null;
  const parts = p.slice(1).split("/");
  if (parts.some((s) => s.startsWith("."))) return null;         // "..", and hidden files
  if (p === "/LICENSE") return path.join(root, "..", "LICENSE");
  if (p.endsWith("/")) parts[parts.length - 1] = "index.html";
  const file = path.resolve(root, ...parts);
  return file.startsWith(root + path.sep) ? file : null;
}

/** One byte range. undefined: send the whole file. null: it cannot be satisfied. */
function span(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header ?? "").trim());
  if (!m || (!m[1] && !m[2])) return undefined;
  if (!m[1]) { const n = +m[2]; return n && size ? [Math.max(0, size - n), size - 1] : null; }
  const a = +m[1], b = m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (m[2] && +m[2] < a) return undefined;                       // not a valid range at all: ignored, as RFC 9110 asks
  return a < size ? [a, b] : null;
}

async function serve(root, req, res) {
  const plain = (status, text, extra) => { res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Content-Length": Buffer.byteLength(text), "Cache-Control": "no-store", ...extra }); res.end(req.method === "HEAD" ? undefined : text); };
  if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "GET or HEAD only", { Allow: "GET, HEAD" });
  const file = locate(root, req.url), info = file && await stat(file).catch(() => null);
  if (!info?.isFile()) return plain(404, "not here");
  const url = req.url.split("?", 1)[0], etag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`;
  const head = {
    "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? (path.basename(file) === "LICENSE" ? TYPES[".txt"] : "application/octet-stream"),
    "Cache-Control": /^\/(data|vendor)\//.test(url) ? "public, max-age=2592000" : "no-cache",      // no-cache: keep it, but ask each time whether it changed
    "Accept-Ranges": "bytes", ETag: etag, "Last-Modified": info.mtime.toUTCString(), "X-Content-Type-Options": "nosniff",
  };
  if (req.headers["if-none-match"]?.split(",").some((t) => t.trim().replace(/^W\//, "") === etag)) { res.writeHead(304, head); return res.end(); }
  const ranged = !req.headers["if-range"] || req.headers["if-range"] === etag, r = ranged ? span(req.headers.range, info.size) : undefined;
  if (r === null) return plain(416, "no such bytes", { "Content-Range": `bytes */${info.size}` });
  const [a, b] = r ?? [0, info.size - 1];
  head["Content-Length"] = b - a + 1; if (r) head["Content-Range"] = `bytes ${a}-${b}/${info.size}`;
  res.writeHead(r ? 206 : 200, head);
  if (req.method === "HEAD" || !info.size) return res.end();
  await pipeline(createReadStream(file, { start: a, end: b }), res);
}

// --- checking what clients send ----------------------------------------------------------
const num = (x, lo, hi) => typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
const round = (x, k) => Math.round(x * k) / k;
const ID = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,63}$/;                // route, segment and kit names: never free text

export function cleanName(x) {
  const s = typeof x === "string" ? x.normalize("NFC").replace(/\s+/g, " ").replace(/\p{C}/gu, "").trim() : "";
  return [...s].slice(0, 20).join("").trim() || "Rider";
}
function cleanLook(x) {
  const out = {};
  if (!x || typeof x!=="object") return out;
  for (const k of Object.keys(colours))
    if (typeof x[k]==="string" && /^#[0-9a-f]{6}$/i.test(x[k])) out[k]=x[k].toLowerCase();
  for (const [k,values] of Object.entries(options))
    if (values.includes(x[k])) out[k]=x[k];
  if (out.body==="custom") for (const k of scales) if (validScale(x[k])) out[k]=x[k];
  return out;
}
/** The code as we write it, or null. Case, spaces and dashes do not matter. */
export function cleanCode(x) {
  const s = typeof x === "string" ? x.toUpperCase().replace(/[\s-]/g, "") : "";
  return s.length === 5 && [...s].every((c) => ALPHABET.includes(c)) ? s : null;
}
/** Who a socket counts as, for the per-address limits only. IPv6 homes get a /64, so that is the unit. */
function address(req) {
  const first = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
  let a = isIP(first) ? first : req.socket.remoteAddress ?? "?";
  a = a.replace(/^::ffff:(?=\d+\.)/i, "");
  if (isIP(a) !== 6) return a;
  const [l, r] = a.split("%")[0].split("::"), left = l ? l.split(":") : [], right = r ? r.split(":") : [];
  if (r !== undefined) while (left.length + right.length < 8) left.push("0");
  return [...left, ...right].slice(0, 4).map((h) => parseInt(h, 16).toString(16)).join(":") + "::/64";
}

// --- rooms -------------------------------------------------------------------------------
class Relay {
  constructor(limits) {
    this.L = limits; this.rooms = new Map(); this.addresses = new Map();
    this.wss = new WebSocketServer({ noServer: true, maxPayload: limits.bytes, perMessageDeflate: false, clientTracking: true });
    this.timers = [setInterval(() => this.tick(), limits.tick), setInterval(() => this.heartbeat(), limits.ping)];
  }
  clock() { return Math.round(performance.now()); }
  get riders() { let n = 0; for (const r of this.rooms.values()) n += this.live(r).length; return n; }
  live(room) { return room.seats.filter((s) => s.ws); }
  /** Who may start the countdown: whoever of those present came first. The creator, unless they left. */
  host(room) { return this.live(room).reduce((a, b) => (a && a.order < b.order ? a : b), null)?.id ?? 0; }

  send(ws, msg) { if (ws?.readyState === 1) ws.send(typeof msg === "string" ? msg : JSON.stringify(msg)); }
  fail(ws, reason, code = 1008) { this.send(ws, { t: "error", reason }); if (code) ws.close(code, reason); }
  cast(room, msg, except) { const text = JSON.stringify(msg); for (const s of room.seats) if (s.ws && s !== except) this.send(s.ws, text); }

  open(ws, req) {
    const at = address(req), now = this.clock();
    ws.on("error", () => {});                                    // ws closes the socket itself, e.g. 1009 for a message too big
    let a = this.addresses.get(at); if (!a) this.addresses.set(at, (a = { open: 0, joins: 0, since: now }));
    if (now - a.since > 60_000) { a.since = now; a.joins = 0; }
    if (a.open >= this.L.perAddress || ++a.joins > this.L.joinsPerMinute || this.wss.clients.size > this.L.sockets) return this.fail(ws, "too-many", 1013);
    a.open++;
    Object.assign(ws, { alive: true, tokens: this.L.rate, filled: now, dropped: 0, strikes: 0, room: null, seat: null });
    const late = setTimeout(() => this.fail(ws, "no-hello"), this.L.hello); ws.late = late;
    ws.on("pong", () => (ws.alive = true));
    ws.on("ping", () => this.spend(ws));
    ws.on("message", (data, binary) => { ws.alive = true; if (ws.readyState === 1 && this.spend(ws)) this.read(ws, data, binary); });
    ws.on("close", (code) => { clearTimeout(late); a.open--; this.leave(ws, code === 1000); });
  }
  /** A bucket of messages that refills all the time. Extra ones are dropped, and a flood ends the connection. */
  spend(ws) {
    const now = this.clock(); ws.tokens = Math.min(this.L.rate, ws.tokens + ((now - ws.filled) / 1000) * this.L.rate); ws.filled = now;
    if (ws.tokens >= this.L.rate - 1) ws.dropped = 0;
    if (ws.tokens >= 1) { ws.tokens--; return true; }
    if (++ws.dropped > this.L.drops) this.fail(ws, "flood");
    return false;
  }
  strike(ws, reason = "bad-message") { this.fail(ws, reason, ++ws.strikes >= this.L.strikes ? 1008 : 0); }

  read(ws, data, binary) {
    let m = null;
    if (!binary) try { m = JSON.parse(data.toString()); } catch { /* handled below */ }
    if (!m || typeof m !== "object" || Array.isArray(m)) return this.strike(ws);
    if (m.t === "ping") return this.send(ws, { t: "pong", at: this.clock() });
    if (!ws.seat) return m.t === "hello" ? this.hello(ws, m) : this.strike(ws);
    const { room, seat } = ws;
    switch (m.t) {
      case "state": return this.state(ws, m);
      case "hide":
        if (typeof m.w !== "boolean" || typeof m.c !== "boolean") return this.strike(ws);
        if (seat.st) {
          if (m.w) seat.st[2] = null;
          if (m.c) seat.st[3] = null;
          seat.dirty = true;
        }
        return;
      case "bell": case "wave": return this.cast(room, { t: m.t, id: seat.id }, seat);
      case "say": return Number.isInteger(m.i) && num(m.i, 0, CHEERS - 1) ? this.cast(room, { t: "say", id: seat.id, i: m.i }, seat) : this.strike(ws);
      case "start":
        if (!num(m.in, 0, 120)) return this.strike(ws);
        if (this.host(room) !== seat.id) return this.fail(ws, "not-host", 0);
        room.go = this.clock() + Math.round(m.in * 1000);
        return this.cast(room, { t: "start", id: seat.id, in: round(m.in, 1000), go: room.go });          // to everyone, the host too
      case "finish":
        if (!num(m.time, 0, 360_000) || (m.segment != null && !(typeof m.segment === "string" && ID.test(m.segment)))) return this.strike(ws);
        return this.cast(room, { t: "finish", id: seat.id, time: round(m.time, 1000), ...(m.segment != null && { segment: m.segment }) }, seat);
      default: return this.strike(ws);
    }
  }

  hello(ws, m) {
    if (m.v !== VERSION) return this.fail(ws, "version");
    if (typeof m.route !== "string" || !ID.test(m.route) || m.route.startsWith("my-")) return this.fail(ws, "bad-hello");
    const fresh = m.room === null || m.room === undefined || m.room === "", now = this.clock();
    let code = fresh ? null : cleanCode(m.room), room = code && this.rooms.get(code);
    if (!fresh && !code) return this.fail(ws, "bad-code");
    // `again`: a rider coming back to a room this server has forgotten (it restarted, or all of them slept). It is made anew.
    if (!room && code && m.again !== true) return this.fail(ws, "no-room");
    if (!room) {
      if (this.rooms.size >= this.L.rooms) return this.fail(ws, "server-full", 1013);
      if (!code) do code = Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(""); while (this.rooms.has(code));
      this.rooms.set(code, (room = { code, route: m.route, seats: [], joined: 0, empty: 0, go: 0 }));
    }
    let seat = typeof m.key === "string" ? room.seats.find((s) => s.key === m.key) : undefined;
    if (!seat?.ws && this.live(room).length >= this.L.riders) return this.fail(ws, "full");
    if (seat?.ws) { const old = seat.ws; old.seat = old.room = null; this.fail(old, "replaced"); }       // the same rider on a new connection
    if (!seat) {
      let id = 1; while (room.seats.some((s) => s.id === id)) id++;
      room.seats.push((seat = { id, key: randomBytes(9).toString("base64url"), order: room.joined++, st: null, at: 0, dirty: false }));
    }
    // A returning rider may have changed sharing settings while offline.
    if (seat.st) seat.st[2] = seat.st[3] = null;
    Object.assign(seat, { ws, name: cleanName(m.name), look: cleanLook(m.look), kit: typeof m.kit === "string" && ID.test(m.kit) ? m.kit : undefined, gone: 0, skew: null });
    clearTimeout(ws.late); ws.room = room; ws.seat = seat; room.empty = 0;
    const host = this.host(room);
    this.send(ws, { t: "welcome", v: VERSION, you: seat.id, key: seat.key, room: room.code, route: room.route, host, at: now, ...(room.go > now && { go: room.go }), riders: this.live(room).filter((s) => s !== seat).map((s) => this.card(s, now)) });
    this.cast(room, { t: "join", rider: this.card(seat, now), host }, seat);
  }
  card(s, now) { return { id: s.id, name: s.name, look: s.look, ...(s.kit && { kit: s.kit }), st: s.st && this.sample(s, now) }; }

  // Keep age in its original slot for version 1 clients.
  sample(s, now) { return [...s.st, now - s.at, s.lane]; }

  state(ws, m) {
    const { w, c, g = 0 } = m, seat = ws.seat, now = this.clock();
    if (!(num(m.s, 0, 1e6) && num(m.v, 0, 50) && num(g, -1.6, 1.6)) || (m.k !== undefined && !num(m.k, 0, 1e13))) return this.strike(ws);
    if ((w !== undefined && !num(w, 0, 3000)) || (c !== undefined && !num(c, 0, 250))) return this.strike(ws);
    if ((m.lane !== undefined && !num(m.lane, -20, 20)) || (m.lag !== undefined && !num(m.lag, 0, 300))) return this.strike(ws);
    seat.lane = m.lane === undefined ? null : round(m.lane, 100);
    // Never retain or forward heart rate, even from older clients. Slot 4 stays reserved.
    seat.st = [round(m.s, 100), round(m.v, 100), w === undefined ? null : Math.round(w),
      c === undefined ? null : Math.round(c), 0, round(g, 1000)];
    seat.at = now; seat.dirty = true;
    // `k` is the sender's own clock. The quickest message so far shows how far it is from ours, which takes the network's jitter out of the stamp.
    if (m.k !== undefined) { const raw = now - m.k; seat.skew = seat.skew === null || raw - seat.skew > 2000 ? raw : Math.min(raw, seat.skew + 0.5); seat.at = Math.round(m.k + seat.skew - (m.lag ?? 0)); }
  }

  leave(ws, forGood) {
    const { room, seat } = ws; if (!seat) return;
    ws.room = ws.seat = null; seat.ws = null; seat.dirty = false; seat.gone = this.clock();
    if (forGood) room.seats.splice(room.seats.indexOf(seat), 1);
    if (!this.live(room).length) room.empty = this.clock();
    this.cast(room, { t: "leave", id: seat.id, host: this.host(room) });
  }

  tick() {
    const now = this.clock();
    for (const room of this.rooms.values()) {
      if (room.empty && now - room.empty > this.L.grace) { this.rooms.delete(room.code); continue; }
      if (room.seats.some((s) => !s.ws && now - s.gone > this.L.grace)) room.seats = room.seats.filter((s) => s.ws || now - s.gone <= this.L.grace);
      const fresh = room.seats.filter((s) => s.dirty); if (!fresh.length) continue;
      for (const s of fresh) s.dirty = false;
      const live = this.live(room); if (live.length < 2) continue;
      const text = JSON.stringify({ t: "riders", at: now, r: fresh.map((s) => [s.id, ...this.sample(s, now)]) });
      for (const s of live) {
        if (fresh.length === 1 && fresh[0] === s) continue;      // nothing in it but their own numbers
        if (s.ws.bufferedAmount > 1 << 20) s.ws.terminate(); else if (s.ws.bufferedAmount < 1 << 16) this.send(s.ws, text);     // a slow line misses frames rather than queueing them
      }
    }
    for (const [k, a] of this.addresses) if (a.open <= 0 && now - a.since > 60_000) this.addresses.delete(k);
  }
  heartbeat() { for (const ws of this.wss.clients) { if (ws.alive === false) { ws.terminate(); continue; } ws.alive = false; if (ws.readyState === 1) ws.ping(); } }
  close() { this.timers.forEach(clearInterval); for (const ws of this.wss.clients) { ws.close(1012, "restarting"); setTimeout(() => ws.terminate(), 300).unref(); } }
}

/** Start serving. Resolves once listening: { port, relay, close() }. */
export async function start({ port = 0, host, root = path.join(HERE, "..", "web"), limits = {} } = {}) {
  const relay = new Relay({ ...LIMITS, ...limits }); root = path.resolve(root);
  const server = http.createServer((req, res) => {
    if (req.url.split("?", 1)[0] === "/healthz") {
      const body = JSON.stringify({ ok: true, relay: "neve-motion", v: VERSION, rooms: relay.rooms.size, riders: relay.riders });
      res.writeHead(200, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
      return res.end(req.method === "HEAD" ? undefined : body);
    }
    serve(root, req, res).catch(() => { if (res.headersSent) res.destroy(); else { res.writeHead(500); res.end(); } });
  });
  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => {});
    if (req.url.split("?", 1)[0] !== "/ws") return socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    relay.wss.handleUpgrade(req, socket, head, (ws) => relay.open(ws, req));
  });
  await new Promise((ok, no) => { server.once("error", no); server.listen(port, host, ok); });
  return {
    port: server.address().port, relay,
    close: () => new Promise((ok) => { relay.close(); server.close(() => ok()); server.closeIdleConnections(); setTimeout(() => server.closeAllConnections(), 500).unref(); }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const s = await start({ port: Number(process.env.PORT) || 7860 });
  console.log(`Névé Motion: http://localhost:${s.port}/`);
  for (const sig of ["SIGTERM", "SIGINT"]) process.once(sig, () => s.close().then(() => process.exit(0)));
}
