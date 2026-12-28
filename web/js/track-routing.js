import { decodeRoadTile, routeLeg, snap } from "./road-graph.js";
import { planned } from "./import.js";

const base = "https://huggingface.co/datasets/pgodlews/neve-roads-england/resolve/27324870aec2c5242fafcb92e60a03fceb22f2e3/";
const spanBudget = 950000;

// Intersect the segment with each expanded cell. A diagonal ride should not
// download every city in its bounding rectangle.
export function corridor(tiles, a, b, margin) {
  return tiles.filter(({ bbox }) => {
    let lo = 0, hi = 1;
    for (let axis = 0; axis < 2; axis++) {
      const pad = margin / (axis ? 110000 : 60000), delta = b[axis] - a[axis];
      const left = bbox[axis] - pad - a[axis], right = bbox[axis+2] + pad - a[axis];
      if (!delta) {
        if (left > 0 || right < 0) return false;
      } else {
        lo = Math.max(lo, (delta > 0 ? left : right) / delta);
        hi = Math.min(hi, (delta > 0 ? right : left) / delta);
      }
    }
    return lo <= hi;
  });
}

async function download(path, signal) {
  try {
    const response = await fetch(base + path, { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
    if (response.ok) return await response.arrayBuffer();
  } catch { signal.throwIfAborted(); }
  throw Error("Could not load Névé Roads. Check your connection and retry.");
}

export function router() {
  let catalog, spans = 0;
  const cache = new Map(), legs = new Map();
  async function read(entry, signal) {
    const { id } = entry;
    let tile = cache.get(id);
    if (tile) cache.delete(id);
    else {
      const bytes = await download(`tiles/${id.split("-")[0]}/${id}.nrt`, signal);
      tile = await decodeRoadTile(new Uint8Array(bytes), entry, catalog.build);
      signal.throwIfAborted();
      spans += entry.spans;
    }
    cache.set(id, tile);
    while (spans > spanBudget) {
      const [key, old] = cache.entries().next().value;
      spans -= old.span.length;
      cache.delete(key);
    }
    return tile;
  }

  async function leg(a, b, signal) {
    const key = JSON.stringify([a, b]);
    if (legs.has(key)) return legs.get(key);
    const distance = Math.hypot((a[0]-b[0])*60000, (a[1]-b[1])*110000);
    if (distance > 200000) throw Error("The track must be at most 200 km.");
    for (const margin of [Math.min(8000, 1500 + distance/12), 14000]) {
      const entries = corridor(catalog.tiles, a, b, margin);
      if (entries.reduce((n, t) => n + t.spans, 0) > spanBudget)
        throw Error("Too many roads in this area. Add a pin between these points to narrow the search.");
      const tiles = [];
      for (let i = 0; i < entries.length; i += 4) {
        tiles.push(...await Promise.all(entries.slice(i, i+4).map(t => read(t, signal))));
      }
      const start = snap(tiles, a), finish = snap(tiles, b);
      if (!start || !finish) throw Error(`Move the ${start ? "second" : "first"} pin within 500 m of a mapped road in England.`);
      const result = routeLeg(tiles, start, finish);
      if (!result) continue;
      if (result.metres < 1) throw Error("These pins land on the same spot. Move one or remove it.");
      legs.set(key, result);
      if (legs.size > 64) legs.delete(legs.keys().next().value);
      return result;
    }
    throw Error("No connecting road found. Move a pin or add one along the detour.");
  }

  return async (pins, signal, progress) => {
    catalog ??= JSON.parse(new TextDecoder().decode(await download("catalog.json", signal)));
    if (catalog.format !== "neve-roads-tiles-v1") throw Error("Unsupported road graph version.");
    const line = [], snapped = [];
    let total = 0;
    for (let i = 1; i < pins.length; i++) {
      signal.throwIfAborted();
      progress(`Finding roads · leg ${i} of ${pins.length-1}`);
      let part;
      try { part = await leg(pins[i-1].position, pins[i].position, signal); }
      catch (err) { throw Error(`Leg ${i} · ${err.message}`); }
      total += part.metres;
      if (total > 200000) throw Error("The track must be at most 200 km. Move or remove a pin.");
      if (i === 1) snapped.push(part.line[0]);
      snapped.push(part.line.at(-1));
      for (const p of part.line) {
        const xy = p.map(x => +x.toFixed(6)), last = line.at(-1);
        if (!last || last[0] !== xy[0] || last[1] !== xy[1]) line.push(xy);
      }
    }
    return { doc: planned(line, pins), snapped };
  };
}
