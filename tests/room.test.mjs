// The relay, the static files and the client, over real sockets on a random port.  node --test tests/room.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ALPHABET, CHEERS as COUNT, LIMITS, cleanCode, cleanName, start } from "../server/server.mjs";
import { CHEERS, Room } from "../web/js/room.js";

const WEB = path.join(import.meta.dirname, "..", "web"), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let srv, root, lonely = 0; const open = new Set(), rooms = new Set(), servers = new Set();

/** A bare client: every message is kept until someone waits for its kind. Each has its own address unless told otherwise. */
class Client {
  constructor({ port = srv.port, from = `10.1.${++lonely >> 8}.${lonely & 255}` } = {}) {
    this.box = []; this.waiting = []; this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { "X-Forwarded-For": from } }); open.add(this);
    this.up = new Promise((ok, no) => { this.ws.onopen = ok; this.ws.onerror = no; }); this.up.catch(() => {});
    this.closed = new Promise((ok) => (this.ws.onclose = ok));
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data), i = this.waiting.findIndex((w) => w.t === m.t); if (i >= 0) this.waiting.splice(i, 1)[0].ok(m); else this.box.push(m); };
  }
  next(t, ms = 3000) {
    const i = this.box.findIndex((m) => m.t === t); if (i >= 0) return Promise.resolve(this.box.splice(i, 1)[0]);
    return new Promise((ok, no) => { const timer = setTimeout(() => no(Error(`no ${t} within ${ms} ms`)), ms); this.waiting.push({ t, ok: (m) => { clearTimeout(timer); ok(m); } }); });
  }
  send(m) { this.ws.send(typeof m === "string" || m instanceof Uint8Array ? m : JSON.stringify(m)); }
  async hello(room = null, extra = {}) { await this.up; this.send({ t: "hello", v: 1, room, name: "Ann", look: { frame: "#112233" }, route: "hardknott", ...extra }); return this.next("welcome"); }
  async refused(room, extra) { await this.up; this.send({ t: "hello", v: 1, room, name: "Ann", look: {}, route: "hardknott", ...extra }); return (await this.next("error")).reason; }
}
const boot = async (o) => { const s = await start({ root, ...o }); servers.add(s); return s; };
const get = (p, headers = {}, method = "GET") => new Promise((ok, no) => http.request({ port: srv.port, path: p, headers, method, agent: false }, (r) => { const b = []; r.on("data", (d) => b.push(d)); r.on("end", () => ok({ status: r.statusCode, headers: r.headers, body: Buffer.concat(b) })); }).on("error", no).end());
const health = async (port = srv.port) => (await fetch(`http://127.0.0.1:${port}/healthz`)).json();
const rider = (port = srv.port) => { const r = new Room({ url: `ws://127.0.0.1:${port}/ws` }); rooms.add(r); return r; };
const until = async (fn, ms = 5000) => { const end = performance.now() + ms; while (performance.now() < end) { if (await fn()) return; await sleep(10); } throw Error("waited too long for " + fn); };

before(async () => {
  root = path.join(await mkdtemp(path.join(os.tmpdir(), "neve-room-")), "web"); await mkdir(path.join(root, "data"), { recursive: true }); await mkdir(path.join(root, "vendor"));
  const files = { "index.html": "<!doctype html>hi", "a.js": "1", "a.mjs": "1", "a.json": "{}", "a.wasm": "w", "style.css": "a{}", ".secret": "no", "empty.txt": "", "vendor/v.js": "1", "../outside.txt": "no", "../LICENSE": "MIT" };
  for (const [k, v] of Object.entries(files)) await writeFile(path.join(root, k), v);
  await writeFile(path.join(root, "data", "p.nvpk"), Buffer.from(Array.from({ length: 1000 }, (_, i) => i & 255)));
  srv = await boot();
});
after(async () => { for (const r of rooms) r.leave(); for (const c of open) c.ws.close(); await Promise.all([...servers].map((s) => s.close())); await rm(path.dirname(root), { recursive: true, force: true }); });

test("a room is created with a readable five-letter code", async () => {
  const w = await new Client().hello();
  assert.match(w.room, /^[2-9A-HJKMNP-Z]{5}$/); assert.equal(ALPHABET.length, 31); assert.doesNotMatch(ALPHABET, /[01OIL]/);
  assert.equal(w.v, 1); assert.equal(w.you, 1); assert.equal(w.host, 1); assert.equal(w.route, "hardknott"); assert.deepEqual(w.riders, []);
  assert.equal(cleanCode(" ab-c 23"), "ABC23"); for (const bad of ["ABCD", "ABCD0", "ABCDEF", 5, null, "ABCDÉ"]) assert.equal(cleanCode(bad), null);
});

test("joining by code, in any case, gives the room's route and who is there", async () => {
  const a = new Client(), w = await a.hello(null, { name: "  Zoë\u0000\u202e <b>  the very long name indeed ", look: { frame: "#ABCDEF", jersey: "red", x: 1 }, kit: "tourer" });
  const b = new Client(), x = await b.hello(w.room.toLowerCase(), { name: "Bob", route: "another" });
  assert.equal(x.room, w.room); assert.equal(x.route, "hardknott"); assert.equal(x.you, 2); assert.equal(x.host, 1); assert.notEqual(x.key, w.key);
  assert.deepEqual(x.riders, [{ id: 1, name: "Zoë <b> the very lon", look: { frame: "#abcdef" }, kit: "tourer", st: null }]);
  const j = await a.next("join"); assert.equal(j.rider.name, "Bob"); assert.equal(j.rider.id, 2); assert.equal(JSON.stringify(j).includes(x.key), false);
  assert.equal(cleanName("\u0007 \u200b"), "Rider"); assert.equal(cleanName(null), "Rider"); assert.equal([...cleanName("🚲".repeat(30))].length, 20);
});

test("friends see the fitted kit and only recognised choices pass the relay", async () => {
  const look = {body:"custom",arms:112,hips:123,thighs:"80",hair:"#BA8D60",style:"tied",rim:"#A0C055",trim:"red",legs:"long",sleeves:"none",depth:60,shell:"aero",design:"hoops"};
  const {room} = await new Client().hello(null,{look});
  const {riders} = await new Client().hello(room);
  assert.deepEqual(riders[0].look,{body:"custom",arms:112,hair:"#ba8d60",style:"tied",rim:"#a0c055",legs:"long",depth:60,shell:"aero",design:"hoops"});
});

test("a hello that cannot be honoured gets a reason", async () => {
  assert.equal(await new Client().refused("ZZZZZ"), "no-room"); assert.equal(await new Client().refused("ZZ"), "bad-code"); assert.equal(await new Client().refused(null, { v: 2 }), "version");
  assert.equal(await new Client().refused(null, { route: "../x" }), "bad-hello"); assert.equal(await new Client().refused(null, { route: undefined }), "bad-hello");
});

test("states reach the others, batched once a tick", async () => {
  const [a, b, c] = [new Client(), new Client(), new Client()], { room } = await a.hello(); await b.hello(room); await c.hello(room);
  a.send({ t: "state", s: 100, v: 5, w: 200, c: 85, h: 140, g: 0.1 }); a.send({ t: "state", s: 101.239, v: 5.128, w: 200.4, c: 85, h: 153, g: 0.12345, lane: -1.237, cda: 0.314 }); b.send({ t: "state", s: 50, v: 4 });
  await sleep(LIMITS.tick * 2 + 60);
  const frames = c.box.filter((m) => m.t === "riders"), rows = frames.flatMap((f) => f.r);
  assert.ok(frames.length >= 1 && frames.length <= 2); assert.ok(rows.length <= 3);
  const last = rows.filter((r) => r[0] === 1).at(-1); assert.deepEqual(last.slice(0, 7), [1, 101.24, 5.13, 200, 85, 0, 0.123]); assert.ok(last[7] >= 0 && last[7] <= 300, `age ${last[7]}`);
  assert.deepEqual(last.slice(8), [-1.24]);
  assert.deepEqual(rows.find((r) => r[0] === 2).slice(0, 7), [2, 50, 4, null, null, 0, 0]);
  const d = await new Client().hello(room); assert.deepEqual(d.riders.find((r) => r.id === 1).st.slice(7), [-1.24]); assert.deepEqual(d.riders.find((r) => r.id === 1).st.slice(0, 2), [101.24, 5.13]);      // a newcomer sees where everyone is
});

test("private routes are refused and legacy heart rates never reach the room or a late join", async () => {
  assert.equal(await new Client().refused(null, { route: "my-test" }), "bad-hello");
  const a = new Client(), b = new Client(), { room } = await a.hello();
  await b.hello(room);
  a.send({ t: "state", s: 10, v: 4, w: 250, c: 94, h: 151 });
  const row = (await b.next("riders")).r[0];
  assert.deepEqual(row.slice(0, 6), [1, 10, 4, 250, 94, 0]);
  const late = await new Client().hello(room);
  assert.deepEqual(late.riders[0].st.slice(0, 5), [10, 4, 250, 94, 0]);
  const client = rider();
  client.seat({ id: 7, st: [10, 4, 250, 94, 151, 0, 0] }, 1, true);
  assert.equal("h" in client.others.get(7), false);
});

test("sharing is independent, preserves genuine zeros and clears the relay cache while stopped", async () => {
  const a = rider(), b = rider(), { code } = await a.join({ route: "hardknott" });
  await b.join({ route: "hardknott", code });
  const peer = b.others.get(1);
  const sent = [], post = a.post.bind(a);
  a.post = m => { if (m.t === "state") sent.push(m); return post(m); };
  for (const [power, cadence] of [[true, true], [false, true], [true, false], [false, false]]) {
    a.setSharing({ power, cadence });
    const s = sent.length + 1;
    a.next = 0;
    a.send({ s, v: 8, w: 0, c: 91, h: 140, heart: 145, rr: 400, cda: 0.35 });
    const m = sent.at(-1);
    assert.deepEqual(Object.keys(m).sort(), ["t", "k", "lag", "s", "v", "g", ...(power ? ["w"] : []), ...(cadence ? ["c"] : [])].sort());
    await until(() => peer.s === s);
    assert.equal(peer.v, 8);
    assert.equal(peer.w, power ? 0 : null);
    assert.equal(peer.c, cadence ? 91 : null);
    if (power && cadence) {
      a.setSharing({ power: false, cadence: false });
      await until(() => peer.w === null && peer.c === null);
      const late = await new Client().hello(code);
      assert.deepEqual(late.riders[0].st.slice(0, 5), [s, 8, null, null, 0]);
    }
  }
});

test("events are relayed, and only the host starts the countdown", async () => {
  const [a, b] = [new Client(), new Client()], { room } = await a.hello(); await b.hello(room); await a.next("join");
  b.send({ t: "bell" }); assert.deepEqual(await a.next("bell"), { t: "bell", id: 2 }); b.send({ t: "wave" }); assert.equal((await a.next("wave")).id, 2);
  b.send({ t: "say", i: 3 }); assert.deepEqual(await a.next("say"), { t: "say", id: 2, i: 3 });
  b.send({ t: "finish", time: 1234.5678, segment: "hardknott-pass" }); assert.deepEqual(await a.next("finish"), { t: "finish", id: 2, time: 1234.568, segment: "hardknott-pass" });
  b.send({ t: "start", in: 5 }); assert.equal((await b.next("error")).reason, "not-host");
  a.send({ t: "start", in: 5 }); const [x, y] = [await a.next("start"), await b.next("start")]; assert.deepEqual(x, y); assert.equal(x.in, 5);
  assert.equal((await new Client().hello(room)).go, x.go);                         // a late friend still gets the countdown
  assert.equal(COUNT, CHEERS.length);
});

test("words, wrong types and impossible numbers are not relayed", async () => {
  const [a, b] = [new Client(), new Client()], { room } = await a.hello(); await b.hello(room);
  for (const m of [{ t: "say", i: "hello" }, { t: "say", i: 1.5 }, { t: "say", i: COUNT }, { t: "finish", time: 5, segment: "any words" }, { t: "state", s: "5", v: 1 }, { t: "state", s: -1, v: 1 }, '{"t":"state","s":1e999,"v":1}']) b.send(m);
  await sleep(350); assert.deepEqual(a.box.map((m) => m.t).filter((t) => t !== "join"), []); assert.equal(b.box.filter((m) => m.t === "error").length, 7); assert.equal(b.ws.readyState, 1);
});

test("leaving is announced, and the room outlives everyone only for the grace", async () => {
  const s = await boot({ limits: { grace: 400, tick: 50 } }), a = new Client(s), b = new Client(s), { room } = await a.hello(); await b.hello(room);
  a.ws.close(1000); assert.deepEqual(await b.next("leave"), { t: "leave", id: 1, host: 2 });          // and the next rider can start the countdown
  b.ws.close(1000); await b.closed; await sleep(100); assert.deepEqual(await health(s.port), { ok: true, relay: "neve-motion", v: 1, rooms: 1, riders: 0 });
  const c = new Client(s); assert.equal((await c.hello(room)).room, room); c.ws.close(1000); await sleep(700);
  assert.equal((await health(s.port)).rooms, 0); assert.equal(await new Client(s).refused(room), "no-room");
  assert.equal((await new Client(s).hello(room, { again: true })).room, room);      // someone who was in it may bring it back
});

test("a rider who drops out and returns with their key is the same rider", async () => {
  const [a, b] = [new Client(), new Client()], w = await a.hello(); await b.hello(w.room);
  a.ws.close(3000); await b.next("leave"); const a2 = new Client(), x = await a2.hello(w.room, { key: w.key }); assert.equal(x.you, 1); assert.equal(x.host, 1);
  const a3 = new Client(), y = await a3.hello(w.room, { key: w.key }); assert.equal(y.you, 1); assert.equal((await a2.next("error")).reason, "replaced"); await a2.closed;
  await sleep(50); assert.equal(b.box.filter((m) => m.t === "leave").length, 0);    // the old line going away is not the rider leaving
});

test("sixteen riders fit in a room", async () => {
  const { room } = await new Client().hello(); for (let i = 1; i < 16; i++) await new Client().hello(room);
  assert.equal(await new Client().refused(room), "full");
});

test("rooms and sockets per address are capped", async () => {
  const s = await boot({ limits: { rooms: 2 } }); await new Client(s).hello(); await new Client(s).hello(); assert.equal(await new Client(s).refused(null), "server-full");
  const from = "203.0.113.9", eight = Array.from({ length: 8 }, () => new Client({ from })); await Promise.all(eight.map((c) => c.up));
  const ninth = new Client({ from: `${from}, 10.0.0.1` }); assert.equal((await ninth.next("error")).reason, "too-many"); assert.equal((await ninth.closed).code, 1013);
  eight[0].ws.close(); await eight[0].closed; await sleep(50); await new Client({ from }).hello();
  const v6 = Array.from({ length: 8 }, (_, i) => new Client({ from: `2001:db8:0:1::${i}` })); await Promise.all(v6.map((c) => c.up)); assert.equal((await new Client({ from: "2001:db8:0:1:9:9:9:9" }).next("error")).reason, "too-many");
});

test("oversize and malformed messages do no harm", async () => {
  const big = new Client(); await big.hello(); big.send({ t: "bell", x: "y".repeat(1100) }); assert.equal((await big.closed).code, 1009);
  const c = new Client(); await c.up; for (const m of ["{", "null", "[]", "5", '{"t":"nope"}', '{"t":"__proto__"}']) c.send(m); c.send(new Uint8Array([1, 2, 3]));
  for (let i = 0; i < 7; i++) assert.equal((await c.next("error")).reason, "bad-message");
  assert.equal(c.ws.readyState, 1); c.send("{"); assert.equal((await c.closed).code, 1008);
  await new Promise((ok) => { const s = net.connect(srv.port, "127.0.0.1", () => s.end("GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n")); s.on("close", ok); s.on("error", ok); s.resume(); });
  assert.equal((await health()).ok, true); assert.ok((await new Client().hello()).room);
});

test("more than twelve messages a second are dropped, and a flood is cut off", async () => {
  const [a, b] = [new Client(), new Client()], { room } = await a.hello(); await b.hello(room);
  for (let i = 0; i < 40; i++) b.send({ t: "bell" }); await sleep(200);
  const n = a.box.filter((m) => m.t === "bell").length; assert.ok(n >= 10 && n <= 14, `${n} bells got through`); assert.equal(b.ws.readyState, 1);
  await sleep(1000); b.send({ t: "wave" }); await a.next("wave");
  for (let i = 0; i < 100; i++) b.send({ t: "bell" }); assert.equal((await b.closed).code, 1008); await a.next("leave");
});

test("silent and dead sockets are dropped", async () => {
  const s = await boot({ limits: { hello: 100, ping: 100 } }), quiet = new Client(s); assert.equal((await quiet.next("error")).reason, "no-hello"); await quiet.closed;
  const a = new Client(s), { room } = await a.hello();
  const raw = net.connect(s.port, "127.0.0.1"), gone = new Promise((ok) => raw.on("close", ok)); raw.on("error", () => {}); raw.resume();      // never answers a ping
  raw.write("GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n");
  const text = Buffer.from(JSON.stringify({ t: "hello", v: 1, room, name: "Ghost", route: "hardknott" })); raw.write(Buffer.concat([Buffer.from([0x81, 0x80 | text.length, 0, 0, 0, 0]), text]));
  await a.next("join"); await gone; await a.next("leave"); assert.equal(a.ws.readyState, 1);
});

test("static files: types, caching, and nothing outside web/", async () => {
  const type = async (p) => (await get(p)).headers["content-type"];
  assert.match(await type("/"), /^text\/html/); for (const p of ["/a.js", "/a.mjs?x=1"]) assert.match(await type(p), /^text\/javascript/);
  assert.match(await type("/a.json"), /^application\/json/); assert.equal(await type("/a.wasm"), "application/wasm"); assert.equal(await type("/data/p.nvpk"), "application/octet-stream"); assert.match(await type("/LICENSE"), /^text\/plain/);
  for (const p of ["/", "/a.js", "/a.json"]) assert.equal((await get(p)).headers["cache-control"], "no-cache");
  for (const p of ["/data/p.nvpk", "/vendor/v.js"]) assert.match((await get(p)).headers["cache-control"], /max-age=\d{7}/);
  const { etag } = (await get("/a.js")).headers; assert.equal((await get("/a.js", { "If-None-Match": etag })).status, 304);
  for (const p of ["/../outside.txt", "/%2e%2e/outside.txt", "/data/..%2f..%2foutside.txt", "/..%5coutside.txt", "/.secret", "/data", "/nope", "/%00", "/%zz", "//etc/passwd"]) { const r = await get(p); assert.equal(r.status, 404, p); }
  assert.equal((await get("/a.js", {}, "POST")).status, 405); const h = await get("/a.js", {}, "HEAD"); assert.equal(h.headers["content-length"], "1"); assert.equal(h.body.length, 0); assert.equal((await get("/empty.txt")).status, 200);
});

test("byte ranges", async () => {
  const at = (range, extra) => get("/data/p.nvpk", { Range: range, ...extra });
  const r = await at("bytes=10-19"); assert.equal(r.status, 206); assert.equal(r.headers["content-range"], "bytes 10-19/1000"); assert.equal(r.headers["content-length"], "10"); assert.deepEqual([...r.body], [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  assert.equal((await at("bytes=990-5000")).headers["content-range"], "bytes 990-999/1000"); assert.equal((await at("bytes=998-")).body.length, 2); assert.equal((await at("bytes=-3")).headers["content-range"], "bytes 997-999/1000");
  for (const bad of ["bytes=1000-1001", "bytes=-0"]) { const x = await at(bad); assert.equal(x.status, 416); assert.equal(x.headers["content-range"], "bytes */1000"); }
  for (const ignored of ["bytes=9-3", "lines=1-2", "bytes=0-1,4-5"]) assert.equal((await at(ignored)).status, 200);
  assert.equal((await at("bytes=0-1", { "If-Range": '"old"' })).status, 200); assert.equal((await at("bytes=0-1", { "If-Range": r.headers.etag })).status, 206);
});

test("the real app is served", { skip: !existsSync(path.join(WEB, "index.html")) }, async () => {
  const s = await boot({ root: WEB }), u = (p) => `http://127.0.0.1:${s.port}${p}`;
  assert.match(await (await fetch(u("/"))).text(), /<canvas/); assert.equal((await fetch(u("/neve/wasm/neve_wasm_bg.wasm"))).headers.get("content-type"), "application/wasm"); assert.equal((await fetch(u("/js/room.js"))).status, 200);
});

test("client: knows whether there is a relay", async () => {
  assert.equal(await Room.available(`ws://127.0.0.1:${srv.port}/ws`), true); assert.equal(await Room.available("ws://127.0.0.1:1/ws"), false);
  const plain = http.createServer((_, res) => { res.statusCode = 404; res.end("no"); }); await new Promise((ok) => plain.listen(0, ok));
  assert.equal(await Room.available(`ws://127.0.0.1:${plain.address().port}/ws`), false); plain.close();
  await assert.rejects(rider(1).join({ route: "hardknott" }), { reason: "unreachable" }); await assert.rejects(rider().join({ code: "ZZZZZ", route: "hardknott" }), { reason: "no-room" });
});

test("client: two riders see each other move smoothly", async () => {
  const a = rider(), b = rider(), seen = []; for (const k of ["join", "leave", "bell", "say", "start", "finish"]) b.on(k, (...x) => seen.push([k, ...x]));
  const { code, you, route } = await a.join({ name: "Ann", look: { frame: "#112233" }, route: "hardknott" }); assert.equal(you, 1); assert.equal(route, "hardknott"); assert.ok(a.isHost);
  const j = await b.join({ code: code.toLowerCase(), name: "Bob", look: {}, route: "elsewhere" }); assert.equal(j.route, "hardknott"); assert.equal(b.others.get(1).name, "Ann"); assert.equal(b.at(1), null); assert.equal(b.at(99), null);
  const t0 = performance.now(), V = 10, drawn = []; let sent = 0; const post = a.post; a.post = function (m) { sent++; return post.call(this, m); };
  while (performance.now() - t0 < 3000) { const now = performance.now(); a.send({ s: 500 + (V * (now - t0)) / 1000, v: V, w: 250, c: 90, h: 150, g: 0, lane: -0.45, cda: 0.36 }); const s = b.at(1); if (s !== null) drawn.push([performance.now(), s]); await sleep(8); }
  assert.ok(sent >= 11 && sent <= 13, `${sent} reports in 3 s`);
  for (let i = 1; i < drawn.length; i++) { const [[t, s], [T, S]] = [drawn[i - 1], drawn[i]]; assert.ok(S >= s, "rolled back"); assert.ok(S - s <= 0.5 + (V * 2 * (T - t)) / 1000, `leapt ${S - s} m`); }
  const [T, S] = drawn.at(-1), lag = (T - t0) / 1000 * V + 500 - S; assert.ok(Math.abs(lag) < 0.5, `drawn ${lag.toFixed(1)} m behind`);
  assert.equal(b.predict(1).lane, -0.45); assert.equal("h" in b.others.get(1), false);
  assert.equal(b.others.get(1).w, 250); assert.ok(performance.now() - b.others.get(1).seen < 1000);
  await sleep(1600); const stop = b.at(1); await sleep(100); assert.ok(b.at(1) - stop < 0.5); assert.ok(stop < drawn.at(-1)[1] + 16, "guessed too far");     // no news: they wait
  a.bell(); a.say(0); a.finish({ time: 61.5, segment: "Hardknott Pass" }); a.start(3); await until(() => seen.length >= 4);
  assert.deepEqual(seen.map((x) => x[0]), ["bell", "say", "finish", "start"]); assert.equal(seen[1][2], CHEERS[0]); assert.deepEqual(seen[2][2], { time: 61.5, segment: "Hardknott-Pass" }); assert.ok(Math.abs(seen[3][1].at - performance.now() - 3000) < 300);
  await sleep(300); a.send({ s: 0, v: 0 }); await until(() => b.others.get(1).s === 0); assert.equal(b.at(1), 0);          // back to the start: put there, not rolled there
  a.leave(); await until(() => seen.at(-1)[0] === "leave"); assert.equal(b.others.size, 0); assert.ok(b.isHost); assert.equal(a.code, null);
});

test("client: comes back by itself to the same room, even after the server restarts", async () => {
  let s = await boot(); const port = s.port, a = rider(port), b = rider(port), log = []; a.on("close", (x) => log.push(x)); a.on("open", () => log.push("open"));
  const { code } = await a.join({ name: "Ann", look: {}, route: "hardknott" }); await b.join({ code, name: "Bob", look: {}, route: "hardknott" });
  for (const ws of s.relay.wss.clients) ws.terminate(); await until(() => !a.connected && !b.connected); await until(() => a.connected && b.connected && a.others.size === 1 && b.others.size === 1);
  assert.equal(a.you, 1); assert.equal(b.you, 2); assert.equal(a.code, code); assert.deepEqual(log.map((x) => x.retry ?? x), [true, "open"]);
  await s.close(); await until(() => !a.connected && !b.connected); s = await boot({ port }); await until(() => a.connected && b.connected && a.others.size === 1 && b.others.size === 1, 15_000);
  assert.equal(a.code, code); assert.equal(b.code, code); assert.equal(s.relay.rooms.size, 1);
});

test("current wheel at 50 km/h with delayed reports, reordering and a lost connection", () => {
  const room = rider(), v = 50 / 3.6;
  room.offset = 100;
  room.seat({ id: 7, name: "Matt" }, 0, true);
  const r = room.others.get(7);
  room.report(r, [100, v, 0, 0, 0, 0, 0, 0.5], 1000);
  room.report(r, [100 + v * 0.25, v, 0, 0, 0, 0, 0, 0.6], 1250);
  room.report(r, [0, 0], 1200);
  for (const dt of [0.23, 0.25, 0.27]) {
    const p = room.predict(7, 1350 + 1000 * dt);
    assert.ok(Math.abs(p.s - (100 + v * (0.25 + dt))) < 0.01);
    assert.ok(Math.abs(p.lane - (0.6 + 0.4 * dt)) < 0.01);
    assert.equal(p.weight, 1);
  }
  assert.equal(room.predict(7, 2400).weight, 0.5);
  assert.equal(room.predict(7, 2850).weight, 0);
  assert.equal(room.predict(7, 2850).s, room.predict(7, 1950).s);
});
