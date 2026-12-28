import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { decodeRoadTile, snap, routeLeg } from "../web/js/road-graph.js";
import { corridor, router } from "../web/js/track-routing.js";
import { planned, save, get } from "../web/js/import.js";
import { Route } from "../web/js/route.js";

// Three spans in two geometries. The first runs both ways, the second is
// one-way. The odd span count leaves the state and turn columns unaligned.
const build = "00".repeat(32);
function fixture() {
  const u32 = (...values) => Buffer.from(new Uint32Array(values).buffer);
  const raw = Buffer.concat([
    Buffer.alloc(4*8), u32(-1500000, -1500000, -1500000, -1500000), u32(53800000, 53802000, 53804000, 53806000),
    u32(10, 11, 12), u32(0, 1, 2), u32(1, 2, 3), u32(4, 4, 6),
    Buffer.from(new Float32Array([222, 222, 222]).buffer), Buffer.from([0, 0, 0, 3, 3, 1]), u32(0, 0, 0),
    u32(100, 102, 103), u32(0x80000004, 4, 0x80000006), u32(1, 0, 0), u32(103),
  ]);
  // Single-segment Zstandard frame with a single raw block.
  const frame = Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x20, raw.length, 0, 0, 0]);
  frame.writeUIntLE(raw.length*8 + 1, 6, 3);
  const header = Buffer.alloc(48);
  header.write("NRT1");
  header.writeUInt16LE(892, 36);
  header.writeUInt16LE(1150, 38);
  header.writeDoubleLE(0.02, 40);
  const bytes = Buffer.concat([header, u32(4, 3, 3, 1, 0), frame, raw]);
  const entry = { id: "892-1150", bytes: bytes.length, spans: 3, bbox: [-1.6, 53.75, -1.4, 53.875],
    sha256: createHash("sha256").update(bytes).digest("hex") };
  return { entry, bytes };
}
async function tile() {
  const { bytes, entry } = fixture();
  return decodeRoadTile(bytes, entry, build);
}
const at = i => [-1.5, (53800 + i)/1000];

test("a road tile must match both the catalogue and the pinned graph", async () => {
  const { bytes, entry } = fixture();
  await assert.rejects(decodeRoadTile(bytes, entry, "bad"), /verification/);
  bytes[bytes.length-1] ^= 1;
  await assert.rejects(decodeRoadTile(bytes, entry, build), /verification/);
});

test("snapping clips both ends, follows turns and handles reverse travel on the same geometry", async () => {
  const t = await tile(), tiles = [t];
  assert.equal(snap(tiles, [-1.6, 53.8]), undefined);
  const a = snap(tiles, [-1.5001, 53.801]), b = snap(tiles, at(3)), c = snap(tiles, at(5));
  assert.equal(a.offsets.size, 2);
  assert.ok(a.gap > 6 && a.gap < 7);
  const out = routeLeg(tiles, a, c);
  assert.ok(Math.abs(out.metres - 444) < 0.01);
  assert.deepEqual(out.line, [at(1), at(2), at(4), at(5)]);
  assert.deepEqual(routeLeg(tiles, b, a).line, [at(3), at(2), at(1)]);
  assert.equal(routeLeg(tiles, c, b), null);
  t.targets[0] = 999;
  assert.equal(routeLeg(tiles, a, c), null);
});

test("turns resolve by state ID across tiles even with duplicated seam spans", async () => {
  const t = await tile(), other = await tile();
  // State 100 is only on the west tile, 103 only on the east.
  // Both have the reverse state 102.
  t.ids = t.ids.slice(0, 2);
  other.ids[0] = 999;
  other.metres[0] = Infinity;
  const tiles = [t, other], a = snap(tiles, at(1)), b = snap(tiles, at(5));
  assert.deepEqual(routeLeg(tiles, a, b).line, [at(1), at(2), at(4), at(5)]);
  other.metres[2] = Infinity;
  assert.equal(routeLeg(tiles, a, b), null);
});

test("the search corridor excludes remote corners and includes neighbouring cells near a seam", () => {
  const cells = [{ bbox: [-2, 53, -1.9, 53.1] }, { bbox: [-2, 54, -1.9, 54.1] }, { bbox: [-1.89, 53, -1.8, 53.1] }];
  assert.deepEqual(corridor(cells, [-2, 53], [-1, 54], 100), [cells[0]]);
  assert.deepEqual(corridor(cells, [-1.895, 53], [-1.895, 53.1], 1000), [cells[0], cells[2]]);
});

test("ordered pins join without duplicate points, persist locally and load as a ride", async t => {
  const { entry, bytes } = fixture();
  const requests = t.mock.method(globalThis, "fetch", async url => url.endsWith("catalog.json")
    ? Response.json({ build, format: "neve-roads-tiles-v1", tiles: [entry] }) : new Response(bytes));
  const route = router(), signal = new AbortController().signal;
  const pins = [1, 3, 5].map(i => ({ position: at(i) }));
  const { doc, snapped } = await route(pins, signal, () => {});
  assert.deepEqual(snapped, pins.map(p => p.position));
  assert.deepEqual(doc.line, [1, 2, 3, 4, 5].map(at));
  assert.equal(requests.mock.callCount(), 2);
  assert.match(doc.id, /^my-[0-9a-f]{16}$/);
  await save(doc);
  const ride = new Route(await get(doc.id));
  assert.deepEqual(ride.doc.pins, pins);
  assert.ok(Math.abs(ride.length - 445) < 2);
  await assert.rejects(route(pins.slice(1), signal, () => {}), /300 m/);
  await assert.rejects(route([pins[0], pins[0]], signal, () => {}), /same spot/);
  await assert.rejects(route(pins, AbortSignal.abort(), () => {}), { name: "AbortError" });
  assert.throws(() => planned([at(0), at(3000)], []), /200 km/);
});
