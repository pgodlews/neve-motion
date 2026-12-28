// Full-resolution, hourly ERA5-Land chunks, using the same profile, grid and
// base + detail decoder as Névé Globe. No global previews for a point query.
import { openPackLazy, fetchBlobs } from "../neve/nvpk.js";
import { openPack, fetchTileDays, tileOf, tileBounds, monthsOf } from "../neve/era5.js";
import { source, decode, ERA5 } from "./io.js";

const land = source("pgodlews/neve-era5-land", "ERA5-Land"), air = source(ERA5, "ERA5");
const core = ["t2m", "d2m", "u10", "v10", "tp"];
const surface = [...core, "sd", "ssrd", "sp"];
const atmosphere = ["tcc", "u100", "v100", "i10fg", "cape", "msl"];
const hour = 3600000, day = 24*hour;
const cache = new Map();

// Changing the hour should not fetch another copy of the same day.
function reuse(key, load) {
  if (!cache.has(key)) {
    const p = load().catch(e => { if (cache.get(key) === p) cache.delete(key); throw e; });
    cache.set(key,p);
    if (cache.size > 64) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

async function readLand(wasm, v, month, it, iy, ix) {
  for (const profile of ["compact", "standard", "fine"]) {
    if (profile === "fine" && !["t2m","d2m","tp"].includes(v)) break;
    const path = `${profile}/${v}/${v}_${month}.nvpk`;
    let pack;
    try { pack = await openPackLazy(land,path); }
    catch (err) { if (err.status === 404) continue; throw err; }
    if (pack.chunks3.join() !== "24,96,96" || pack.shape3.slice(1).join() !== "1801,3600" ||
        pack.stride !== 4 || it*24 >= pack.shape3[0]) throw Error("Unexpected ERA5-Land grid " + path);
    const chunk = { it, iy, ix };
    await pack.ensure(land, [chunk]);
    if (pack.sparse(it,iy,ix)) return null;
    const [base,detail] = await fetchBlobs(land, pack, ["base","detail"].map(band => ({ band,...chunk })));
    const { shape } = pack.bounds(it,iy,ix);
    return decode(wasm,"ERA5-Land",{ op:"full", ...chunk, shape, shape3:pack.shape3,
      base:base.bytes, detail:detail.bytes, baseDigest:base.digest, detailDigest:detail.digest });
  }
  return null;
}

async function readAir(wasm, v, month, it, tile) {
  const io = { range: async (p,a,z,signal) => (await air.range(p,a,z,{signal})).bytes };
  const tier = v === "msl" || v === "sd" ? 3 : 2;
  const pack = await openPack(io, `tier${tier}/${v}/${month.slice(0,4)}/${month}.e5c`);
  const span = await fetchTileDays(io,pack,tile,it);
  return decode(wasm,"ERA5",{ op:"tiles", ...span });
}

// Each corner belongs to its own chunk, including either side of Greenwich.
// The last chunk on each axis can be smaller than 96 samples.
export function corners(lat, lon, isLand) {
  const scale = isLand ? 10 : 4, width = 360*scale;
  const x = ((lon*scale % width) + width) % width, y = Math.min(180*scale, Math.max(0,(90-lat)*scale));
  const i = Math.floor(x), j = Math.floor(y), u = x-i, v = y-j;
  const out = [];
  for (const [r,wy] of [[j,1-v],[j+1,v]]) for (const [c,wx] of [[i,1-u],[(i+1)%width,u]]) {
    if (!(wx*wy > 0)) continue;
    const iy = Math.floor(r/96), ix = Math.floor(c/96);
    const tile = isLand ? iy*38+ix : tileOf(r,c);
    const { x0,y0,nx,ny } = isLand ? { x0:ix*96, y0:iy*96, nx:Math.min(96,width-ix*96),
      ny:Math.min(96,1801-iy*96) } : tileBounds(tile);
    out.push({ tile, iy, ix, offset:(r-y0)*nx+c-x0, stride:nx*ny, weight:wx*wy });
  }
  return out;
}

export function sample(points, tiles, field, h) {
  let total = 0, weight = 0;
  for (const p of points) {
    const n = tiles.get(p.tile)?.[field]?.[p.offset + h*p.stride];
    if (Number.isFinite(n)) { total += p.weight*n; weight += p.weight; }
  }
  return weight ? total/weight : NaN;
}

export class Hourly {
  constructor(wasm) { this.wasm = wasm; this.days = new Map(); }

  async prepare(ms, lat, lon) {
    const date = new Date(ms).toISOString().slice(0,10), month = date.slice(0,7), it = +date.slice(8)-1;
    const k = Math.floor(ms/day);
    if (!this.days.has(k)) this.days.set(k,{ land:new Map(), air:new Map() });
    const grid = this.days.get(k);
    const load = async (isLand, vars) => {
      const target = isLand ? grid.land : grid.air;
      const points = corners(lat,lon,isLand);
      const unique = [...new Map(points.map(p => [p.tile,p])).values()];
      await Promise.all(unique.flatMap(({tile,iy,ix}) => vars.map(async v => {
        if (!target.has(tile)) target.set(tile,{});
        const fields = target.get(tile);
        if (v in fields) return;
        const key = [isLand,date,tile,v].join("/");
        try {
          fields[v] = await reuse(key, () => isLand ? readLand(this.wasm,v,month,it,iy,ix)
            : readAir(this.wasm,v,month,it,tile));
        } catch (e) {
          fields[v] = null;
          if (e.status !== 404) console.warn("Weather field unavailable",key,e);
        }
      })));
    };
    // ERA5 and Land have different publication lags. Keep the Land fields
    // even if the atmospheric archive hasn't caught up yet.
    const year = month.slice(0,4);
    const published = reuse("air/"+year, async () => monthsOf({ json: async url => {
      const r = await fetch(url);
      if (r.status === 404) return [];
      if (!r.ok) throw Error("ERA5 catalogue unavailable");
      return r.json();
    }},year)).then(list => list.includes(month), () => true);
    await Promise.all([load(true,surface), published.then(ok => ok && load(false,atmosphere))]);
    const points = corners(lat,lon,true);
    const missing = [...core,"sd"].filter(v => !Number.isFinite(sample(points,grid.land,v,0)));
    if (missing.length && await published) await load(false,missing);
    for (const key of this.days.keys()) if (key < k-1) this.days.delete(key);
  }

  read(ms, lat, lon) {
    const h = Math.floor(ms/hour), t = ms/hour-h;
    const a = corners(lat,lon,true), b = corners(lat,lon,false);
    const grid = this.days.get(Math.floor(ms/day));
    const coast = grid && core.some(v => !Number.isFinite(sample(a,grid.land,v,h%24)));
    const key = [Math.floor(ms/day), coast, ...new Set(a.map(p=>p.tile)), "-", ...new Set(b.map(p=>p.tile)), h%24===23].join("/");
    if (this.key !== key) {
      this.key = key;
      this.prepare(ms,lat,lon);
      if (h%24===23) this.prepare(ms+hour,lat,lon);
    }
    const read = (v,step,isLand) => {
      const g = this.days.get(Math.floor(step/24));
      if (!g) return NaN;
      const n = ((step%24)+24)%24;
      return isLand ? sample(a,g.land,v,n) : sample(b,g.air,v,n);
    };
    const fields = {}, fromLand = [];
    for (const v of [...surface,...atmosphere]) {
      let x = surface.includes(v) ? read(v,h,true) : NaN;
      const useLand = Number.isFinite(x);
      if (useLand) fromLand.push(v);
      else x = read(v,h,false);
      const y = read(v,h+1,useLand);
      fields[v] = Number.isFinite(y) ? x+(y-x)*t : x;
    }
    return { fields, fromLand };
  }
}
