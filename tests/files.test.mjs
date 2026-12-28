// Files in and out: what a rider drops in becomes a clean road, and what the app writes is what other programs expect.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { read, save, list, get, remove, split, inEngland, xml, despike, unstop, unspur } from "../web/js/import.js";
import { Recorder, toTCX, toGPX, toFIT } from "../web/js/export.js";
import { crc16, decode, encode, SEMI, T } from "../web/js/fit.js";
import { Route } from "../web/js/route.js";
import { toBNG, toWGS } from "../web/js/geo.js";
import { asGPX, bigEndianFIT, hairpins, place, random, ridden, START } from "./fixtures/make.mjs";

const fixture = (name) => ({ name, bytes: new Uint8Array(readFileSync(new URL("fixtures/" + name, import.meta.url))) });
const file = (s, name = "ride.gpx") => ({ name, bytes: typeof s === "string" ? new TextEncoder().encode(s) : s });
const xy = ([lon, lat]) => { const [E, N] = toBNG(lat, lon); return [E - 410000, N - 370000]; };
const along = (n, step, f) => Array.from({ length: n }, (_, i) => { const [x, y] = f(i * step); return { x, y, t: i }; });
const line = (n = 100, step = 10) => along(n, step, (s) => [s, 0.02 * s]);
const nearest = (road, x, y) => Math.sqrt(road.reduce((b, p) => Math.min(b, (p[0] - x) ** 2 + (p[1] - y) ** 2), 1e12));
/** How far the app's own curve through a route's points strays from the true road, and how far the road strays from it. */
function fit(doc, road) {
  const r = new Route(doc), E = [], cut = [];
  for (let i = 0; i < r.n; i += 2) E.push([r.E[i] - 410000, r.N[i] - 370000]);
  for (let i = 0; i < road.length - 8; i += 6) cut.push(nearest(E, ...road[i]));
  const off = E.map((p) => nearest(road, ...p));
  return { rms: Math.sqrt(off.reduce((a, d) => a + d * d, 0) / off.length), off: Math.max(...off), cut: Math.max(...cut), length: r.length };
}

test("GPX: a timed ride on hairpins keeps its corners", async () => {
  const road = hairpins(), doc = await read(fixture("hairpins.gpx")), f = fit(doc, road);
  assert.equal(doc.name, "Invented climb"); assert.equal(doc.kind, "ride"); assert.equal(doc.own, true); assert.match(doc.id, /^my-[0-9a-f]{16}$/);
  assert.deepEqual(doc.source, { format: "GPX", points: 226, km: doc.source.km, recorded: "2026-05-03T09:00:00.000Z" }); assert.deepEqual(doc.warnings, []);
  assert.ok(f.rms < 2, `rms ${f.rms}`); assert.ok(f.cut < 5, `cut ${f.cut}`); assert.ok(Math.abs(f.length - road.length / 2) < road.length / 2 * 0.03, `length ${f.length} of ${road.length / 2}`);
});

test("cleaning by itself moves a perfect trace by less than a metre, with points close together on bends only", async () => {
  const road = hairpins(), doc = await read(file(asGPX([ridden(road, 2.5, 0)]))), f = fit(doc, road), P = doc.line.map(xy);
  assert.ok(f.off < 1 && f.cut < 1, JSON.stringify(f));
  const bend = P.filter(([x]) => x > 150 || x < 0), steps = P.slice(1).map((p, i) => ({ d: Math.hypot(p[0] - P[i][0], p[1] - P[i][1]), bend: Math.min(p[0], P[i][0]) > 150 || Math.max(p[0], P[i][0]) < 0 }));
  assert.ok(bend.length >= 9); assert.ok(steps.every((s) => !s.bend || s.d < 15)); assert.ok(Math.max(...steps.map((s) => s.d)) > 60, "straights should be sparse");
});

test("smoothing takes wobble off a straight road", async () => {
  const road = Array.from({ length: 2000 }, (_, i) => [i / 2, 0]), doc = await read(file(asGPX([ridden(road, 7, 1.5, 3)]))), r = new Route(doc);
  assert.ok(r.length < 1012, `length ${r.length}`); assert.ok(Math.max(...r.bend.slice(20, -20).map(Math.abs)) < 0.05);
});

test("TCX course: name, course points without the turn instructions, no made-up recording date", async () => {
  const doc = await read(fixture("course.tcx"));
  assert.equal(doc.name, "Invented course"); assert.equal(doc.source.format, "TCX"); assert.equal(doc.source.recorded, null); assert.equal(doc.kind, "ride");
  assert.deepEqual(doc.points.map((p) => [p.name, p.kind]), [["Top bend", "saddle"]]); assert.ok(fit(doc, hairpins()).rms < 1.5);
});

test("TCX activity with positions missing from some points", async () => {
  const doc = await read(file(`<TrainingCenterDatabase><Activities><Activity Sport="Biking"><Id>x</Id><Lap><Track>${line().map((p, i) => { const [lon, lat] = place(p.x, p.y); return `<Trackpoint><Time>${new Date(START + i * 1000).toISOString()}</Time>${i % 7 === 3 ? "" : `<Position><LatitudeDegrees>${lat}</LatitudeDegrees><LongitudeDegrees>${lon}</LongitudeDegrees></Position>`}</Trackpoint>`; }).join("")}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`, "morning_ride-2.tcx"));
  assert.equal(doc.name, "morning ride 2"); assert.equal(doc.source.points, 86); assert.equal(doc.source.recorded, new Date(START).toISOString());
});

test("KML: a drawn line with a named place, and a timed gx:Track", async () => {
  const doc = await read(fixture("path.kml")); assert.equal(doc.name, "Invented path"); assert.equal(doc.source.format, "KML"); assert.deepEqual(doc.points.map((p) => p.kind), ["cafe"]);
  const pts = line(), gx = `<kml xmlns:gx="g"><Placemark><name>Walk</name><gx:Track>${pts.map((p) => `<when>${new Date(START + p.t * 8000).toISOString()}</when>`).join("")}${pts.map((p) => `<gx:coord>${place(p.x, p.y).join(" ")} 120</gx:coord>`).join("")}</gx:Track></Placemark></kml>`;
  const walk = await read(file(gx, "w.kml")); assert.equal(walk.kind, "hike"); assert.equal(walk.source.points, 100); assert.ok(walk.source.recorded);
});

test("FIT: big-endian, compressed timestamps, developer and unknown fields, from a file made by hand", async () => {
  const f = fixture("hairpins-big-endian.fit"), { files, warnings } = decode(f.bytes), rec = files[0].filter((m) => m.num === 20);
  assert.deepEqual(warnings, []); assert.equal(rec.length, 226); rec.forEach((m, i) => assert.equal(m.t, START + i * 1000));
  const a = await read(f), b = await read(fixture("hairpins.gpx")); assert.equal(a.name, "hairpins big endian"); assert.equal(a.source.format, "FIT"); assert.equal(a.source.recorded, b.source.recorded); assert.ok(Math.abs(a.source.km - b.source.km) < 0.02);
  assert.equal((await read(file(bigEndianFIT(ridden(hairpins(), 3), { sport: 17 })))).kind, "hike");
});

test("FIT: a wrong checksum only warns, a cut file gives what it has, joined files are read as one", async () => {
  const pts = ridden(hairpins(), 3), bad = await read(file(bigEndianFIT(pts, { corrupt: true }))); assert.match(bad.warnings.join(), /checksum/);
  const cut = await read(file(bigEndianFIT(pts).slice(0, 3000))); assert.match(cut.warnings.join(), /cut short/); assert.ok(cut.source.points > 100);
  const joined = new Uint8Array([...bigEndianFIT(pts.slice(0, 120)), ...bigEndianFIT(pts.slice(120))]), both = await read(file(joined));
  assert.equal(decode(joined).files.length, 2); assert.equal(both.source.points, 226); assert.deepEqual(both.warnings, []);
});

test("FIT: a course file, and an indoor ride without positions", async () => {
  const pts = line(), rec = pts.map((p) => { const [lon, lat] = place(p.x, p.y); return { num: 20, f: [[253, T.u32, 1.1e9 + p.t], [0, T.s32, lat * SEMI], [1, T.s32, lon * SEMI]] }; }), [lon, lat] = place(300, 6);
  const course = encode([{ num: 0, f: [[0, T.enum, 6]] }, { num: 31, f: [[5, T.str, "Über the top"], [4, T.enum, 2]] }, ...rec, { num: 32, f: [[6, T.str, "Col"], [5, T.enum, 1], [2, T.s32, lat * SEMI], [3, T.s32, lon * SEMI]] }, { num: 32, f: [[6, T.str, "Left"], [5, T.enum, 6], [2, T.s32, lat * SEMI], [3, T.s32, lon * SEMI]] }]);
  const doc = await read(file(course)); assert.equal(doc.name, "Über the top"); assert.equal(doc.source.recorded, null); assert.deepEqual(doc.points.map((p) => p.name), ["Col"]);
  await assert.rejects(read(file(encode([{ num: 0, f: [[0, T.enum, 4]] }, { num: 20, f: [[253, T.u32, 1.1e9], [7, T.u16, 200]] }]))), /no positions/);
});

test("XML: prefixes, CDATA, entities, comments, either quote and order, decimal commas, CRLF, BOM, unfinished files", async () => {
  const body = line().map((p, i) => { const [lon, lat] = place(p.x, p.y), a = `lon='${lon.toFixed(7).replace(".", ",")}'`, b = `lat = "${lat.toFixed(7).replace(".", ",")}"`; return `<g:trkpt ${i % 2 ? a + " " + b : b + "\r\n" + a}><!-- <trkpt lat="0" lon="0"/> --><g:ele>1</g:ele></g:trkpt>`; }).join("\r\n");
  const s = `\ufeff<?xml version="1.0"?>\r\n<!DOCTYPE gpx [<!ENTITY x "y">]>\r\n<g:gpx xmlns:g="http://www.topografix.com/GPX/1/0" note="a > b"><g:wpt lat="53,2" lon="-1,8"><g:name><![CDATA[Tea & cake]]></g:name></g:wpt><g:trk><g:name>Up &amp; over &#8211; &#x41;&unknown;</g:name><g:trkseg>\r\n${body}`;
  const doc = await read(file(s)); assert.equal(doc.name, "Up & over – A&unknown;"); assert.equal(doc.source.points, 100); assert.equal(doc.points[0].name, "Tea & cake"); assert.equal(doc.points[0].lat, 53.2);
  assert.equal((await read(file(new Uint8Array(Buffer.from("\ufeff" + asGPX([line()]), "utf16le"))))).source.points, 100);
  const latin = Buffer.from(asGPX([line()], { name: "Café" }).replace("UTF-8", "ISO-8859-1"), "latin1"); assert.equal((await read(file(new Uint8Array(latin)))).name, "Café");
  assert.equal(xml("<a><b>1</c></b><d/></a>").c[0].c.length, 2);
});

test("GPX: planned routes, with Garmin's shaping points, and names made safe", async () => {
  const pts = line().map((p) => place(p.x, p.y)), rte = pts.filter((_, i) => i % 10 === 0).map(([lon, lat], k) => `<rtept lat="${lat}" lon="${lon}"><extensions><x:RoutePointExtension>${pts.slice(k * 10 + 1, k * 10 + 10).map(([u, v]) => `<x:rpt lat="${v}" lon="${u}"/>`).join("")}</x:RoutePointExtension></extensions></rtept>`).join("");
  const doc = await read(file(`<gpx><rte><name>&lt;b&gt;Plan&lt;/b&gt;</name>${rte}</rte></gpx>`)); assert.equal(doc.source.points, 100); assert.equal(doc.name, "b Plan /b"); assert.equal(doc.source.recorded, null);
});

test("gzip, and messages for files that are not routes", async () => {
  assert.equal((await read(file(new Uint8Array(gzipSync(asGPX([line()], { name: "" }))), "Long_Hill.gpx.gz"))).name, "Long Hill");
  assert.equal((await read(new File([asGPX([line()], { name: "" })], "My hill.gpx"))).name, "My hill");
  assert.ok((await read({ name: "x.gpx", bytes() {}, arrayBuffer: async () => new TextEncoder().encode(asGPX([line()])).buffer })).line.length > 1, "File in browsers has a bytes method");
  for (const [s, say] of [["", /empty/], ["hello", /not a GPX/], ["<!DOCTYPE html><html><body>Sign in</body></html>", /web page/], [new Uint8Array([0x50, 0x4b, 3, 4]), /KMZ/], [new Uint8Array([0x1f, 0x8b, 8, 0, 1, 2]), /damaged/], [asGPX([line(6)]), /only 6 usable/],
    [asGPX([line(20)]), /1(89|90) m long/], [asGPX([along(2200, 100, (s) => [0, s])], { times: false }), /limit is 200 km/]]) await assert.rejects(read(file(s)), say);
});

test("cleaning: missing, 0,0 and repeated points are dropped", async () => {
  const s = asGPX([line()]).replace("</trkseg>", '<trkpt lat="0" lon="0"/><trkpt lat="x" lon="-1.8"/><trkpt/></trkseg>').replace(/(<trkpt[^>]*>.*?<\/trkpt>)/, "$1$1$1");
  assert.equal((await read(file(s))).source.points, 100);
});

test("cleaning: spikes, by speed, by shape, in a run, and at the start", () => {
  const gps = () => line(60).map((p) => ({ ...p, t: p.t * 1000 })), high = (a) => Math.max(...a.map((p) => Math.abs(p.y)));
  let a = gps(); a[20].y += 300; assert.equal(despike(a).length, 59);
  a = gps(); for (let i = 20; i < 26; i++) a[i].y += 900; assert.equal(despike(a).length, 54);
  a = gps(); a[0].y = 5000; assert.equal(despike(a).length, 59);
  a = gps().map((p) => ({ ...p, t: null })); a[20].y += 80; const out = despike(a); assert.equal(out.length, 59); assert.ok(high(out) < 13);
  a = gps().map((p) => ({ ...p, t: null })); a[20].y += 40; assert.equal(despike(a).length, 60, "40 m to the side may be real");
  // a planned route with a point only at each corner is not a row of spikes
  const zig = Array.from({ length: 12 }, (_, i) => ({ x: i * 150, y: i % 2 ? 200 : 0, t: null })); assert.equal(despike(zig).length, 12);
});

test("cleaning: a stop becomes one point, a slow climb does not", async () => {
  const r = random(5), a = [], at = (x, y, t) => a.push({ x, y, t }); let t = 0;
  for (let s = 0; s <= 500; s += 6) at(s, 0, t++); for (let i = 0; i < 300; i++) at(500 + 8 * (r() - 0.5), 8 * (r() - 0.5), t++); for (let s = 506; s <= 1000; s += 6) at(s, 0, t++);
  const ms = a.map((p) => ({ ...p, t: p.t * 1000 })), out = unstop(ms), still = out.filter((p) => p.still); assert.equal(still.length, 1); assert.ok(Math.hypot(still[0].x - 500, still[0].y) < 4);
  const doc = await read(file(asGPX([a]))); assert.ok(Math.abs(doc.source.km - 1) < 0.02, `${doc.source.km} km`);
  const slow = along(400, 1, (s) => [s, 0]).map((p) => ({ ...p, t: p.t * 1000 })); assert.equal(unstop(slow).length, 400);
  const hill = hairpins(5, 4, 60).filter((_, i) => i % 3 === 0).map(([x, y], i) => ({ x, y, t: i * 1000 })); assert.equal(unstop(hill).filter((p) => p.still).length, 0);
  assert.equal(unstop(hill.map((p) => ({ ...p, t: p.t * 2 }))).filter((p) => p.still).length, 0, "walked round at 0.75 m/s");
});

test("cleaning: segments are joined in order, with a note about a large gap", async () => {
  const p = line(200), doc = await read(file(asGPX([p.slice(0, 80), p.slice(80)]))); assert.ok(Math.abs(doc.source.km - 1.99) < 0.02); assert.deepEqual(doc.warnings, []);
  assert.match((await read(file(asGPX([p.slice(0, 80), p.slice(120)])))).warnings.join(), /gap of 0\.4 km at 0\.8 km/);
  const two = asGPX([line(60)]).replace("</gpx>", asGPX([along(120, 10, (s) => [s + 9000, s])], { name: "Longer" }).match(/<trk>[\s\S]*<\/trk>/)[0] + "</gpx>"), far = await read(file(two)); assert.equal(far.name, "Longer"); assert.match(far.warnings.join(), /2 separate tracks/);
});

test("cleaning: a short dead end is trimmed, a hairpin is not", () => {
  const P = (...a) => a.map(([x, y]) => ({ x, y, t: null })), spur = unspur(P([0, 0], [100, 0], [100, 40], [101, 0], [200, 0])); assert.ok(Math.max(...spur.map((p) => p.y)) < 6, JSON.stringify(spur));
  assert.equal(unspur(P([0, 0], [100, 0], [104, 4], [100, 8], [0, 8])).length, 5); assert.equal(unspur(P([0, 0], [300, 0], [0, 1])).length, 3, "a long way back is real");
});

test("made-up course times do not count as speed", async () => {
  const doc = await read(file(asGPX([along(100, 60, (s) => [s, 0])]))); assert.equal(doc.source.recorded, null); assert.ok(Math.abs(doc.source.km - 5.94) < 0.05);
});

test("kind: slow is a hike, unless the file says it was cycling", async () => {
  const slow = line().map((p) => ({ ...p, t: p.t * 7 })); assert.equal((await read(file(asGPX([slow])))).kind, "hike"); assert.equal((await read(file(asGPX([slow], { type: "cycling" })))).kind, "ride"); assert.equal((await read(file(asGPX([line()], { type: "running" })))).kind, "hike");
});

const ends = (parts) => parts.every((p) => !p.warnings.some((w) => /already used/.test(w)));
test("an out-and-back is reported where it turns, and split there", async () => {
  const doc = await read(file(asGPX([along(400, 10, (s) => [s < 2000 ? s : 4000 - s, s < 2000 ? 0 : 3])]))), parts = split(doc);
  assert.match(doc.warnings.join(), /At 2\.0 km the route turns back along road it has already used, for 2\.0 km/);
  assert.equal(parts.length, 2); assert.ok(parts.every((p) => Math.abs(p.source.km - 2) < 0.05), parts.map((p) => p.source.km).join()); assert.ok(ends(parts)); assert.equal(parts[1].name, doc.name + ", part 2"); assert.notEqual(parts[0].id, parts[1].id);
  assert.deepEqual(parts[0].line.at(-1), parts[1].line[0]);
});
test("laps are split one by one, and a finish that overlaps the start is trimmed", async () => {
  const R = 250, lap = 2 * Math.PI * R, ring = (n) => file(asGPX([along(Math.floor((n * lap) / 8), 8, (s) => [R * Math.sin(s / R), R - R * Math.cos(s / R)])]));
  const three = await read(ring(3)), parts = split(three); assert.match(three.warnings.join(), /At 1\.6 km the route joins/); assert.equal(parts.length, 3); assert.ok(ends(parts));
  const once = split(await read(ring(1.1))); assert.equal(once.length, 1); assert.match(once[0].warnings.join(), /left out/); assert.ok(Math.abs(once[0].source.km - lap / 1000) < 0.05);
});
test("a lollipop splits into the way round and the way home", async () => {
  const R = 200, stick = 800, round = 2 * Math.PI * R, f = (s) => (s < stick ? [s, 0] : s < stick + round ? [stick + R * Math.sin((s - stick) / R), R - R * Math.cos((s - stick) / R)] : [stick - (s - stick - round), 0]);
  const parts = split(await read(file(asGPX([along(Math.floor((2 * stick + round) / 8), 8, f)])))); assert.equal(parts.length, 2); assert.ok(ends(parts)); assert.ok(Math.abs(parts[1].source.km - 0.8) < 0.06, `${parts[1].source.km}`);
});
test("a figure of eight and tight hairpins are not road used twice", async () => {
  const eight = await read(file(asGPX([along(390, 8, (s) => { const a = s / 500; return [400 * Math.sin(a), 300 * Math.sin(2 * a)]; })]))); assert.deepEqual(eight.warnings, []); assert.deepEqual(split(eight), [eight]);
  assert.deepEqual((await read(file(asGPX([ridden(hairpins(7, 6, 200), 3, 0.5)])))).warnings, []);
});

test("England: towns inside and out, and a note on how much of a route is outside", async () => {
  for (const [n, lon, lat] of [["Berwick", -2.0, 55.77], ["Kielder", -2.58, 55.23], ["Carlisle", -2.94, 54.89], ["Hardknott", -3.2, 54.4], ["Whitby", -0.61, 54.49], ["Chester", -2.89, 53.19], ["Oswestry", -3.05, 52.86], ["Hereford", -2.72, 52.06], ["Bristol", -2.59, 51.45], ["Ilfracombe", -4.11, 51.21], ["Land's End", -5.71, 50.07], ["Lizard", -5.2, 49.96], ["Ventnor", -1.2, 50.6], ["Dover", 1.31, 51.13], ["Lowestoft", 1.76, 52.48], ["Cromer", 1.3, 52.93], ["Spurn", 0.12, 53.58], ["London", -0.12, 51.5]]) assert.ok(inEngland(lon, lat), n);
  for (const [n, lon, lat] of [["Cardiff", -3.18, 51.48], ["Newport", -3.0, 51.58], ["Brecon", -3.39, 51.95], ["Wrexham", -3.0, 53.05], ["Rhyl", -3.49, 53.32], ["Snowdon", -4.08, 53.07], ["Dumfries", -3.61, 55.07], ["Hawick", -2.79, 55.42], ["Kelso", -2.43, 55.6], ["Edinburgh", -3.19, 55.95], ["Douglas", -4.48, 54.15], ["Calais", 1.86, 50.95], ["Dublin", -6.26, 53.35]]) assert.ok(!inEngland(lon, lat), n);
  const away = asGPX([line()]).replace(/lon="-1\./g, 'lon="-4.'); assert.match((await read(file(away))).warnings.join(), /^All of this route is outside England/);
});

test("saving, listing and removing", async () => {
  const doc = await read(fixture("hairpins.gpx")); await save(doc); assert.equal((await list()).length, 1); assert.deepEqual((await get(doc.id)).line, doc.line); await save(doc); assert.equal((await list()).length, 1);
  await remove(doc.id); assert.equal(await get(doc.id), null); assert.deepEqual(await list(), []);
});

// ---- out ----
/** Ten minutes on the hairpins at 200 W then 300 W, with a pause, a lap, a dropped heart rate strap and a second with two samples. */
function ride() {
  const rec = new Recorder({ name: "Test <ride> & more", startedAt: START }), road = hairpins(8, 12, 300); let t = START;
  for (let i = 0; i <= 600; i++) {
    const [lon, lat] = place(...road[i * 10]); if (i === 400) t += 120000; if (i === 301) rec.lap({ name: "The climb" });
    rec.add({ t, lat, lon, ele: 100 + i * 0.25, dist: i * 5, speed: 5, power: i <= 300 ? 200 : 300, cadence: i % 100 < 10 ? 0 : 85, heart: i > 500 ? NaN : 150, grade: 0.05, temp: -2 });
    if (i === 50) rec.add({ t: t + 200, lat, lon, ele: NaN, dist: i * 5 }); t += 1000;
  }
  return rec;
}
const near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, `${what}: ${a}, expected ${b}`);

test("totals of a ride", () => {
  const s = ride().summary(); assert.equal(s.time, 720); near(s.timer, 599, 1e-6, "timer"); near(s.km, 3, 1e-9, "km"); near(s.climb, 150, 1, "climb"); near(s.avgPower, 250, 0.5, "power"); assert.equal(s.maxPower, 300);
  near(s.np, ((200 ** 4 + 300 ** 4) / 2) ** 0.25, 1.5, "np"); near(s.avgHeart, 150, 1e-6, "heart"); near(s.avgCadence, 85, 1e-6, "cadence"); near(s.kj, 150, 0.6, "kJ"); near(s.avgSpeed, 5, 0.02, "speed");
  const r = new Recorder({ name: "x" }); assert.deepEqual([r.summary().km, r.summary().np], [0, null]); assert.throws(() => toFIT(r), /Nothing/);
  for (let i = 0; i < 100; i++) r.add({ t: START + i * 1000, dist: i < 50 ? 1000 + i * 5 : (i - 50) * 5, power: 180 }); near(r.summary().km, 0.49, 1e-9, "km after starting again"); near(r.summary().np, 180, 1e-6, "steady np"); assert.equal(r.summary().avgHeart, null);
});

test("FIT out: header, checksums, order and every total, read back by our own reader", () => {
  const rec = ride(), b = toFIT(rec), v = new DataView(b.buffer), { files, warnings } = decode(b), m = files[0], of = (n) => m.filter((x) => x.num === n), last = START + 720000;
  assert.equal(b[0], 14); assert.equal(v.getUint32(4, true), b.length - 16); assert.equal(v.getUint16(12, true), crc16(b, 0, 12)); assert.equal(crc16(b), 0, "a file followed by its own CRC sums to 0"); assert.deepEqual(warnings, []);
  assert.equal(m[0].num, 0); assert.deepEqual([m[0].f[0], m[0].f[1]], [4, 255]); assert.equal(m.at(-1).num, 34);
  assert.deepEqual(of(21).map((e) => e.f[1]), [0, 4, 0, 4]); const r = of(20); assert.equal(r.length, 601); assert.equal(r[0].t, START); assert.equal(r.at(-1).t, last);
  const [lon, lat] = place(...hairpins(8, 12, 300)[1000]); near(r[100].f[0] / SEMI, lat, 1e-6, "lat"); near(r[100].f[1] / SEMI, lon, 1e-6, "lon"); assert.equal(r[100].f[2] / 5 - 500, 125); assert.equal(r[100].f[5], 50000); assert.equal(r[100].f[6], 5000); assert.equal(r[100].f[13], -2); assert.equal(r[100].f[9], 500);
  assert.equal(r[550].f[3], undefined, "no heart rate"); assert.equal(r[0].f[4], 0, "a real 0 stays");
  const s = of(18)[0].f; assert.deepEqual([s[5], s[6], s[9], s[26], s[21], s[7]], [2, 58, 300000, 2, 300, 720000]); near(s[34], 260, 3, "np"); const l = of(19); assert.equal(l.length, 2); assert.equal(l[0].f[9] + l[1].f[9], 300000); assert.deepEqual(l.map((x) => x.f[254]), [0, 1]);
});

test("TCX and GPX out: well-formed, in schema order, and safe with odd names", () => {
  const rec = ride(), t = xml(toTCX(rec)).c[0], g = xml(toGPX(rec)).c[0], find = (n, ...p) => p.reduce((x, k) => x.c.find((c) => c.n === k), n), act = find(t, "activities", "activity"), laps = act.c.filter((c) => c.n === "lap");
  assert.equal(act.a.sport, "Biking"); assert.equal(find(act, "notes").t, "Test <ride> & more"); assert.equal(laps.length, 2); assert.equal(laps[1].c.find((c) => c.n === "notes").t, "The climb");
  const order = ["totaltimeseconds", "distancemeters", "maximumspeed", "calories", "averageheartratebpm", "maximumheartratebpm", "intensity", "cadence", "triggermethod", "track", "notes", "extensions"]; assert.deepEqual(laps[1].c.map((c) => c.n), order);
  const p = find(laps[0], "track", "trackpoint"); assert.deepEqual(p.c.map((c) => c.n), ["time", "position", "altitudemeters", "distancemeters", "heartratebpm", "cadence", "extensions"]); assert.deepEqual(find(p, "extensions", "tpx").c.map((c) => [c.n, c.t]), [["speed", "5.000"], ["watts", "200"]]); assert.equal(find(p, "time").t, "2026-05-03T09:00:00.000Z");
  const segs = find(g, "trk").c.filter((c) => c.n === "trkseg"); assert.equal(segs.length, 2, "a new segment after the pause"); const e = find(segs[0], "trkpt", "extensions"); assert.equal(find(e, "power").t, "200"); assert.equal(find(e, "trackpointextension", "hr").t, "150"); assert.ok(!/NaN|undefined|null/.test(toTCX(rec) + toGPX(rec)));
});

test("a ride of the built-in route comes back from all three formats on the same road", async () => {
  const src = JSON.parse(readFileSync(new URL("../web/routes/hardknott.json", import.meta.url))), route = new Route(src), rec = new Recorder({ name: src.name });
  for (let i = 0, s = 0; s < route.length; i++, s += 6) { const k = Math.floor(s * 2), [E, N] = [route.E[k], route.N[k]], p = route.at(s), [lat, lon] = toWGS(E, N); rec.add({ t: START + i * 1000, lat, lon, ele: 200, dist: s, speed: 6, power: 220, grade: p.grade }); }
  const road = []; for (let i = 0; i < route.n; i++) road.push([route.E[i], route.N[i]]);
  for (const data of [toFIT(rec), toTCX(rec), toGPX(rec)]) {
    const doc = await read(file(data)), back = new Route(doc); let worst = 0; for (let i = 0; i < back.n; i += 8) worst = Math.max(worst, route.dist(back.E[i], back.N[i]));
    assert.equal(doc.kind, "ride"); assert.ok(worst < 2.5, `${doc.source.format} strays ${worst} m`); near(back.length, route.length, route.length * 0.01, "length"); assert.deepEqual(doc.warnings, []);
  }
});
