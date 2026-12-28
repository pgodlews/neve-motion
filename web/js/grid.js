// Windows of British National Grid rasters held in Névé packs, decoded as they are needed.
import { openPack, fetchBlobs } from "../neve/nvpk.js";
import { decode } from "./io.js";

export class Raster {
  /** step: metres per cell; cells: chunks kept in memory. */
  constructor(io, wasm, { step, keep = 160, headGuess }) {
    Object.assign(this, { io, wasm, step, keep, headGuess });
    this.packs = new Map(); this.chunks = new Map();
  }
  pack(path) {
    if (!this.packs.has(path)) {
      const p = openPack(this.io, path, { headGuess: this.headGuess }).catch((e) => {
        if (e.status === 404) return null;            // no survey here
        this.packs.delete(path);
        throw e;
      });
      this.packs.set(path, p);
    }
    return this.packs.get(path);
  }
  /** Paste cells of a pack (north-west corner at west, north) into `out`: w x h cells whose
   *  north-west corner is at (e, n). */
  async paste(path, west, north, out, e, n, w, h) {
    const pack = await this.pack(path);
    if (!pack) return false;
    this.bound = pack.bound;
    const [, Y, X] = pack.shape3, x = Math.round((e - west) / this.step), y = Math.round((north - n) / this.step);
    const put = (data, iy, ix) => {
      const b = pack.bounds(0, iy, ix), l = Math.max(b.x0, x), r = Math.min(b.x1, x + w);
      if (r <= l) return;
      for (let row = Math.max(b.y0, y); row < Math.min(b.y1, y + h); row++) {
        const i = (row - b.y0) * (b.x1 - b.x0) + l - b.x0;
        out.set(data.subarray(i, i + r - l), (row - y) * w + l - x);
      }
    };
    const jobs = [], wants = [];
    if (x >= X || y >= Y || x + w <= 0 || y + h <= 0) return false;
    for (const [iy, ix] of pack.spatialChunks(Math.max(0, y), Math.min(Y, y + h), Math.max(0, x), Math.min(X, x + w))) {
      if (pack.sparse(0, iy, ix)) continue;
      const k = path + ":" + iy + "," + ix;
      let p = this.chunks.get(k);
      if (p) { this.chunks.delete(k); this.chunks.set(k, p); } else {
        let done, fail;
        p = new Promise((a, b) => { done = a; fail = b; });
        p.catch(() => {});
        this.chunks.set(k, p);
        wants.push({ band: "std", it: 0, iy, ix, k, done, fail });
      }
      jobs.push(p.then((d) => put(d, iy, ix)));
    }
    if (wants.length) {
      try {
        const blobs = await fetchBlobs(this.io, pack, wants, { concurrency: 8 });
        for (const b of blobs) {
          const { shape } = pack.bounds(0, b.iy, b.ix);
          b.done(decode(this.wasm, this.io.kind, { op: "chunk", it: 0, iy: b.iy, ix: b.ix, shape, shape3: pack.shape3, bytes: b.bytes, digest: b.digest }));
        }
      } catch (e) {
        for (const w of wants) { this.chunks.delete(w.k); w.fail(e); }
        throw e;
      }
    }
    await Promise.all(jobs);
    while (this.chunks.size > this.keep) this.chunks.delete(this.chunks.keys().next().value);
    return true;
  }
}
