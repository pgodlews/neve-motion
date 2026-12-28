// Névé Roads NRT1. Keep the graph in columns, including the original OSRM state
// IDs used by turns across tile boundaries. Névé Motion samples its own terrain later.
import { decompress } from "../vendor/fzstd.js";

const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");

export async function decodeRoadTile(bytes, entry, build) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (bytes.length !== entry.bytes || bytes.length <= 68 || header.getUint32(0) !== 0x4e525431 ||
      hex(bytes.subarray(4, 36)) !== build || entry.id !== `${header.getUint16(36, true)}-${header.getUint16(38, true)}` ||
      hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))) !== entry.sha256)
    throw Error("Road tile verification failed. Retry the route.");

  const [n, m, k, turns, samples] = Array.from({ length: 5 }, (_, i) => header.getUint32(48 + 4*i, true));
  const raw = decompress(bytes.subarray(68));
  if (raw.length !== 16*n + 26*m + 12*k + 4*turns + 2*samples) throw Error("Unexpected road tile layout.");
  // Copy only columns needed for routing. The flags can leave uint32 columns unaligned.
  let offset = 8*n; // skip OSM node IDs
  function column(Type, count) {
    const start = offset;
    offset += count * Type.BYTES_PER_ELEMENT;
    return new Type(raw.slice(start, offset).buffer);
  }
  const lon = column(Int32Array, n), lat = column(Int32Array, n);
  const span = column(Uint32Array, m), src = column(Uint32Array, m), dst = column(Uint32Array, m);
  const geometry = column(Uint32Array, m), length = column(Float32Array, m), flags = column(Uint8Array, m);
  offset += 5*m; // direction mask (already encoded in states) and height sample counts
  const ids = column(Uint32Array, k), states = column(Uint32Array, k), degrees = column(Uint32Array, k);
  const targets = column(Uint32Array, turns), turn = new Uint32Array(k + 1);
  const first = new Uint32Array(k), end = new Uint32Array(k), metres = new Float32Array(k);
  const starts = new Map();
  for (let i = 0; i < m; i++) if (geometry[i] !== geometry[i-1]) starts.set(geometry[i], i);
  for (let i = 0; i < k; i++) {
    turn[i+1] = turn[i] + degrees[i];
    const g = states[i] & 0x7fffffff;
    let j = starts.get(g), distance = 0;
    first[i] = j;
    while (geometry[j] === g) {
      distance += flags[j] & 8 ? Infinity : length[j]; // no ferries
      j++;
    }
    end[i] = j;
    metres[i] = distance;
  }
  return { lon, lat, span, src, dst, length, ids, states, first, end, metres, turn, targets };
}

const point = (tile, i) => [tile.lon[i] / 1e6, tile.lat[i] / 1e6];
const forward = (tile, i) => !!(tile.states[i] & 0x80000000);

// Project onto a span, retaining all directed states of the winning geometry.
// A second copy at a tile seam must not affect the choice.
export function snap(tiles, [lon, lat], radius = 500) {
  const scale = 111320 * Math.cos(lat * Math.PI / 180);
  let best = radius, hit;
  for (const t of tiles) {
    for (let i = 0; i < t.ids.length; i++) {
      if (!Number.isFinite(t.metres[i])) continue;
      let before = 0;
      for (let j = t.first[i]; j < t.end[i]; before += t.length[j++]) {
        const a = t.src[j], b = t.dst[j];
        const x = (t.lon[a]/1e6 - lon) * scale, y = (t.lat[a]/1e6 - lat) * 111320;
        const dx = (t.lon[b]-t.lon[a]) * scale/1e6, dy = (t.lat[b]-t.lat[a]) * 0.11132;
        const u = Math.max(0, Math.min(1, -(x*dx + y*dy) / (dx*dx + dy*dy || 1)));
        const gap = Math.hypot(x + u*dx, y + u*dy);
        if (gap > best || (gap === best && t.span[j] > hit?.span)) continue;
        if (!hit || hit.span !== t.span[j]) {
          best = gap;
          hit = { span: t.span[j], gap, position: [lon + (x + u*dx)/scale, lat + (y + u*dy)/111320], offsets: new Map() };
        }
        const along = before + u*t.length[j];
        hit.offsets.set(t.ids[i], forward(t, i) ? along : t.metres[i] - along);
      }
    }
  }
  return hit;
}

function push(heap, item) {
  let i = heap.length;
  while (i && heap[(i-1)>>1].score > item.score) {
    heap[i] = heap[(i-1)>>1];
    i = (i-1)>>1;
  }
  heap[i] = item;
}

function pop(heap) {
  const first = heap[0], last = heap.pop();
  if (heap.length) {
    let i = 0;
    while (2*i+1 < heap.length) {
      let child = 2*i+1;
      if (heap[child+1]?.score < heap[child].score) child++;
      if (last.score <= heap[child].score) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
  }
  return first;
}

// A* costs are metres to the exit of a directed state. Test arrival before
// relaxing, since a one-way street may need to be entered a second time.
export function routeLeg(tiles, start, finish) {
  const index = new Map(), stride = 2 ** 24;
  tiles.forEach((t, k) => {
    for (let i = 0; i < t.ids.length; i++) index.set(t.ids[i], k * stride + i);
  });
  const heap = [], costs = new Map();
  let goal, best = Infinity;
  function visit(id, previous) {
    const key = index.get(id);
    if (key === undefined) return;
    const t = tiles[Math.floor(key / stride)], i = key % stride;
    if (!Number.isFinite(t.metres[i])) return;
    const from = previous ? 0 : start.offsets.get(id), to = finish.offsets.get(id);
    const base = (previous?.cost ?? 0) - from;
    if (to >= from && base + to < best) {
      best = base + to;
      goal = { t, i, previous };
    }
    const cost = base + t.metres[i];
    if (cost >= best || cost >= costs.get(id)) return;
    const node = forward(t, i) ? t.dst[t.end[i]-1] : t.src[t.first[i]];
    // Conservative metres per degree throughout England.
    const estimate = Math.hypot((t.lon[node]/1e6 - finish.position[0])*60000, (t.lat[node]/1e6 - finish.position[1])*110000);
    costs.set(id, cost);
    push(heap, { t, i, previous, cost, score: cost + estimate });
  }
  for (const id of start.offsets.keys()) visit(id, null);
  while (heap.length && heap[0].score < best) {
    const item = pop(heap), { t, i } = item;
    if (item.cost !== costs.get(t.ids[i])) continue;
    for (let j = t.turn[i]; j < t.turn[i+1]; j++) visit(t.targets[j], item);
  }
  if (!goal) return null;

  const path = [], line = [start.position];
  for (let p = goal; p; p = p.previous) path.push(p);
  for (const p of path.reverse()) {
    const { t, i } = p, dir = forward(t, i) ? 1 : -1;
    let drawing = !!p.previous;
    for (let j = dir > 0 ? t.first[i] : t.end[i]-1; j >= t.first[i] && j < t.end[i]; j += dir) {
      if (!drawing && t.span[j] === start.span) drawing = true;
      if (p === goal && t.span[j] === finish.span) break;
      if (drawing) line.push(point(t, dir > 0 ? t.dst[j] : t.src[j]));
    }
  }
  line.push(finish.position);
  return { line, metres: best };
}
