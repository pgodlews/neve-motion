// Garmin's FIT files, read and written: a header, a run of small binary messages that each follow a
// definition given earlier in the file, and a checksum. Fields are kept by number, as in Garmin's profile.
const EPOCH = 631065600;                                          // 1989-12-31T00:00:00Z in Unix seconds
export const SEMI = 2 ** 31 / 180;                                // semicircles in a degree
export const fitTime = (ms) => Math.round(ms / 1000) - EPOCH;
export const MSG = { file: 0, sport: 12, session: 18, lap: 19, record: 20, event: 21, device: 23, course: 31, coursePoint: 32, activity: 34 };

// Number types by the low five bits of their code: bytes, DataView name, and the value that means "missing".
const TYPE = {
  0: [1, "Uint8", 0xff], 1: [1, "Int8", 0x7f], 2: [1, "Uint8", 0xff], 3: [2, "Int16", 0x7fff], 4: [2, "Uint16", 0xffff], 5: [4, "Int32", 0x7fffffff], 6: [4, "Uint32", 0xffffffff],
  8: [4, "Float32", NaN], 9: [8, "Float64", NaN], 10: [1, "Uint8", 0], 11: [2, "Uint16", 0], 12: [4, "Uint32", 0], 13: [1, "Uint8", 0xff],
};
export const T = { enum: 0x00, s8: 0x01, u8: 0x02, s16: 0x83, u16: 0x84, s32: 0x85, u32: 0x86, str: 0x07, u32z: 0x8c };

const NIBBLE = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];
export function crc16(b, from = 0, to = b.length) {
  let c = 0;
  for (let i = from; i < to; i++) for (const n of [b[i] & 15, b[i] >> 4]) c = (c >> 4) ^ NIBBLE[c & 15] ^ NIBBLE[n];
  return c;
}
export const isFIT = (b, at = 0) => b.length >= at + 12 && b[at + 8] === 46 && b[at + 9] === 70 && b[at + 10] === 73 && b[at + 11] === 84;

/** One field's value: a number, a string, a list of numbers, or undefined when missing or of a kind we have no use for. */
function value(b, v, at, size, type, little) {
  if ((type & 31) === 7) { let e = at; while (e < at + size && b[e]) e++; return e > at ? new TextDecoder().decode(b.subarray(at, e)) : undefined; }
  const [w, get, none] = TYPE[type & 31] ?? []; if (!w || size % w) return undefined;
  const one = (k) => { const x = v["get" + get](k, little); return x === none || x !== x ? undefined : x; };
  return size === w ? one(at) : Array.from({ length: size / w }, (_, i) => one(at + i * w));
}

/** Every message of a FIT file, or of several joined end to end: `files[i]` is a list of { num, t, f } with t in Unix ms and f by field number. */
export function decode(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), files = [], warnings = [], warn = (w) => warnings.includes(w) || warnings.push(w);
  for (let at = 0; isFIT(b, at);) {
    const start = at + b[at], size = v.getUint32(at + 4, true), whole = size > 0 && start + size + 2 <= b.length, end = whole ? start + size : b.length;
    if (!whole) warn("The FIT file is cut short; what was there has been read.");
    else if (crc16(b, at, end) !== v.getUint16(end, true)) warn("The FIT file's checksum does not match, so it may be damaged.");
    const defs = [], out = []; let i = start, last = 0;
    files.push(out);
    try {
      while (i < end) {
        const h = b[i++], packed = h & 0x80, local = packed ? (h >> 5) & 3 : h & 15;
        if (!packed && h & 0x40) {
          const little = b[i + 1] === 0, num = v.getUint16(i + 2, little), n = b[i + 4], fields = []; i += 5;
          for (let k = 0; k < n; k++, i += 3) fields.push([b[i], b[i + 1], b[i + 2]]);
          let skip = 0; if (h & 0x20) for (let k = b[i++]; k > 0; k--, i += 3) skip += b[i + 1];   // developer fields: only their size matters
          defs[local] = { little, num, fields, skip }; continue;
        }
        const d = defs[local]; if (!d) throw RangeError("no definition");
        const f = {};
        for (const [id, n, type] of d.fields) { if (i + n > end) throw RangeError("past the end"); const x = value(b, v, i, n, type, d.little); if (x !== undefined) f[id] = x; i += n; }
        i += d.skip; if (i > end) throw RangeError("past the end");
        // a compressed header carries the low five bits of the time, counted on from the last full one
        if (packed) { if (last) f[253] = last = last + (((h & 31) - (last & 31)) & 31); } else if (typeof f[253] === "number") last = f[253];
        out.push({ num: d.num, t: f[253] >= 0x10000000 ? (f[253] + EPOCH) * 1000 : null, f });   // smaller numbers count from power-on, not from a date
      }
    } catch (e) { if (!(e instanceof RangeError)) throw e; if (whole) warn("Part of the FIT file could not be understood; what came before it has been read."); }
    if (!whole) break;
    at = end + 2;
  }
  return { files, warnings };
}

/** A FIT file from messages [{ num, f: [[field, type, value], ...] }]. A missing value is written as FIT's own "missing". */
export function encode(messages) {
  const out = [], slots = new Map(), put = (x, w) => { for (let k = 0; k < w; k++) { out.push(x & 255); x = Math.floor(x / 256); } }; let next = 0;
  for (const { num, f } of messages) {
    const cells = f.map(([id, type, x]) => {
      if (type === T.str) { const s = [...new TextEncoder().encode(x ?? "").subarray(0, 200), 0]; return { id, type, size: s.length, bytes: s }; }
      const [size, get, none] = TYPE[type & 31], signed = get.startsWith("Int"), top = signed || none === 0 ? 2 ** (8 * size - (signed ? 1 : 0)) - (signed ? 2 : 1) : none - 1;
      const n = Number.isFinite(x) ? Math.max(signed ? -(2 ** (8 * size - 1)) : 0, Math.min(top, Math.round(x))) : none;
      return { id, type, size, n: n < 0 ? n + 2 ** (8 * size) : n };
    });
    const key = num + ":" + cells.map((c) => `${c.id},${c.type},${c.size}`).join(";");
    let slot = slots.get(key);
    if (slot === undefined) {                                     // a new shape of message: say what it looks like first
      slot = next++ % 16; for (const [k, s] of slots) if (s === slot) slots.delete(k);
      slots.set(key, slot); out.push(0x40 | slot, 0, 0); put(num, 2); out.push(cells.length); for (const c of cells) out.push(c.id, c.size, c.type);
    }
    out.push(slot); for (const c of cells) if (c.bytes) out.push(...c.bytes); else put(c.n, c.size);
  }
  const b = new Uint8Array(14 + out.length + 2), v = new DataView(b.buffer);
  b.set([14, 0x20, 0, 0, 0, 0, 0, 0, 46, 70, 73, 84]); v.setUint16(2, 2132, true); v.setUint32(4, out.length, true); v.setUint16(12, crc16(b, 0, 12), true);
  b.set(out, 14); v.setUint16(b.length - 2, crc16(b, 0, b.length - 2), true);
  return b;
}
