// Byte ranges for packs and map tiles, straight from Hugging Face.
import { runJob } from "../neve/decode-ops.js";
const REV = "main";
export const LIDAR = "pgodlews/neve-england-lidar-1m", ERA5 = "pgodlews/neve-era5", RADAR = "pgodlews/neve-uk-rain-radar";
// The map file. With `repo: null` it is read from serve.py --osm instead.
export const MAP = { repo: "pgodlews/england-osm-basemap", path: "england.pmtiles" };
export const stats = { bytes: 0, requests: 0, kinds: {}, failed: 0, hub: 0, decoded: {} };   // hub: requests that huggingface.co itself answers, which it limits
/** Decode one Névé job, and count what came out of it. Empty cells are not counted. */
export function decode(wasm, kind, job) {
  const t = performance.now(), out = runJob(wasm, job), ms = performance.now() - t, d = (stats.decoded[kind] ??= { values: 0, blocks: 0, ms: 0 });
  let n = 0; for (let i = 0; i < out.length; i++) if (out[i] === out[i]) n++;
  d.values += n; d.blocks += job.lengths ? job.lengths.length : 1; d.ms += ms; return out;
}
// A dataset file's address redirects to a signed one on the CDN. Ask once, keep it, and ask again when it expires.
const cdn = new Map(), asking = new Map();

export function source(repo, kind) {
  const base = repo === MAP ? (MAP.repo ? `https://huggingface.co/datasets/${MAP.repo}/resolve/${REV}/` : new URL("/osm/", import.meta.url).href)
    : !repo ? new URL("../data/", import.meta.url).href
    : `https://huggingface.co/datasets/${repo}/resolve/${REV}/`;
  const hosted = /^https:\/\/(huggingface\.co|[^/]+\.hf\.space)\//.test(base);        // answers with a redirect, and is limited
  return {
    kind,
    async range(path, start, end, { signal, allowShort } = {}) {
      const url = base + path;
      const opt = { headers: { Range: `bytes=${start}-${end - 1}` }, cache: "no-store", signal };
      let r, last, first;
      if (!cdn.has(url) && asking.has(url)) await asking.get(url);
      if (!cdn.has(url) && hosted) { const p = new Promise((ok) => (first = ok)); asking.set(url, p); }
      try {
      for (let i = 0; i < 3; i++) {
        try {
          if (!cdn.has(url) && hosted) stats.hub++;
          r = await fetch(cdn.get(url) ?? url, opt);
          if (r.status === 206) break;
          last = Object.assign(Error(`${path}: HTTP ${r.status}`), { status: r.status });
          if (r.status === 404 || r.status === 416) throw last;
        } catch (e) {
          if (e.name === "AbortError" || e.status === 404 || e.status === 416) throw e;
          last = e;
        }
        cdn.delete(url);
        r = null;
        await new Promise((ok) => setTimeout(ok, 400 * 3 ** i));
      }
      if (!r) { stats.failed++; throw last; }
      if (r.redirected) cdn.set(url, r.url);
      } finally { if (first) { asking.delete(url); first(); } }
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.length !== end - start && !allowShort) throw Error(`${path}: short read`);
      stats.bytes += bytes.length; stats.requests++;
      stats.kinds[kind] = (stats.kinds[kind] ?? 0) + bytes.length;
      const m = /\/(\d+)$/.exec(r.headers.get("content-range") ?? "");
      return { bytes, size: m ? +m[1] : undefined };
    },
  };
}
