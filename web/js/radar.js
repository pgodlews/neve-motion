// Met Office ground rain rates. Only the 64 km chunk containing the rider
// is needed. Missing scans retain the hourly reanalysis, including at sea.
import { openPackLazy, fetchBlobs } from "../neve/nvpk.js";
import { source, decode, RADAR } from "./io.js";

export function radarCell(ms,E,N) {
  const date=new Date(ms).toISOString().slice(0,10).replaceAll("-","");
  const x=Math.floor(E/1000)+405, y=1549-Math.floor(N/1000);
  if (date<"20040406" || date>"20261221" || x<0 || y<0 || x>=1725 || y>=2175) return null;
  const minutes=date<="20241220" ? 5 : 15;
  const path=`standard/${minutes}min/${date.slice(0,4)}/${date.slice(4,6)}/${date}.nvpk`;
  const scan=(ms%86400000)/(minutes*60000);
  return {path,x,y,minutes,scan};
}

export function rate(a,b,t) {
  if (!(a>=0 && a<=200)) return null;
  return t && b>=0 && b<=200 ? a+(b-a)*t : a;
}

export class RainRadar {
  constructor(wasm) {
    this.wasm=wasm;
    this.io=source(RADAR,"radar");
    this.chunks=new Map();
  }
  async fetch(pack,chunk) {
    const {it,iy,ix}=chunk;
    await pack.ensure(this.io,[chunk]);
    if (pack.sparse(it,iy,ix)) return null;
    const [{bytes,digest}]=await fetchBlobs(this.io,pack,[{...chunk,band:"std"}]);
    const bounds=pack.bounds(it,iy,ix);
    const values=decode(this.wasm,"radar",{op:"chunk",...chunk,shape:bounds.shape,shape3:pack.shape3,bytes,digest});
    return {...bounds,values};
  }
  value(pack,k,x,y) {
    if (k>=pack.shape3[0]) return NaN;
    const [ct,cy,cx]=pack.chunks3;
    const it=Math.floor(k/ct),iy=Math.floor(y/cy),ix=Math.floor(x/cx);
    const key=[it,iy,ix].join("/");
    const cache=this.chunks;
    if (!cache.has(key)) {
      cache.set(key,null);
      this.fetch(pack,{it,iy,ix}).then(data=>{ if (cache.has(key)) cache.set(key,data); })
        .catch(()=>{}); // missing pack or chunk leaves ERA5 available
      if (cache.size>6) cache.delete(cache.keys().next().value);
    }
    const c=cache.get(key);
    return c ? c.values[((k-c.t0)*c.shape[1]+y-c.y0)*c.shape[2]+x-c.x0] : NaN;
  }
  read(ms,E,N) {
    const cell=radarCell(ms,E,N);
    if (!cell) return null;
    const {path,x,y,minutes,scan}=cell;
    if (path!==this.path) {
      this.path=path;
      this.pack=null;
      this.chunks=new Map();
      openPackLazy(this.io,path).then(pack=>{
        if (this.path===path && pack.shape3.join()===`${1440/minutes},2175,1725`) this.pack=pack;
      }).catch(()=>{});
    }
    if (!this.pack) return null;
    const k=Math.floor(scan);
    const rain=rate(this.value(this.pack,k,x,y),this.value(this.pack,k+1,x,y),scan-k);
    return rain===null ? null : {rain,minutes};
  }
}
