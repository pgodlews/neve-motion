import test from "node:test";
import assert from "node:assert/strict";
import { Hourly, corners, sample } from "../web/js/land-weather.js";
import { conditions, sampleWeather } from "../web/js/weather.js";

const close = (x,y) => assert.ok(Math.abs(x-y)<1e-6, `${x} vs ${y}`);
test("Land spans the short last longitude chunk and the Greenwich meridian", () => {
  const points = corners(54,-.05,true);
  assert.deepEqual(points.map(p=>p.ix),[37,0]);
  const values = new Map();
  for (const p of points) {
    const t2m = new Float32Array(p.stride).fill(NaN);
    t2m[p.offset] = p.ix ? 280 : 290;
    values.set(p.tile,{t2m});
  }
  close(sample(points,values,"t2m",0),285);
  values.delete(points[0].tile);
  close(sample(points,values,"t2m",0),290);
  assert.ok(Number.isNaN(sample(points,values,"sd",0)));
});

test("Land and air sample their own grids, interpolate across midnight and skip ocean cells", () => {
  const hourly = new Hourly();
  hourly.prepare = () => {}; // no network
  const data = (land,field,v,h) => {
    const [p] = corners(50,10,land);
    const a = new Float32Array(24*p.stride).fill(NaN);
    a[h*p.stride+p.offset] = v;
    return new Map([[p.tile,{[field]:a}]]);
  };
  for (const [k,h] of [[0,23],[1,0]]) {
    hourly.days.set(k,{land:data(true,"t2m",273+4*k,h),air:data(false,"tp",.001*k,h)});
  }
  const {fields,fromLand} = hourly.read(23.25*3600000,50,10);
  close(fields.t2m,274); close(fields.tp,.00025);
  assert.deepEqual(fromLand,["t2m"]);
});

test("hourly increments, solar flux and surface pressure survive missing atmospheric fields", () => {
  const fields = { t2m:283.15,d2m:280,u10:3,v10:4,tp:.001,sd:.003,ssrd:160,sp:95300 };
  const read = () => conditions({ fields,fromLand:Object.keys(fields) },.4);
  const w = read();
  assert.equal(w.source,"ERA5-Land");
  close(w.T,10); close(w.rain,1); close(w.snow,3); close(w.gust,5);
  assert.equal(w.irradiance,160); assert.equal(w.surfacePa,95300);
  assert.equal(w.estimatedCloud,true);
  fields.tcc = 0;
  assert.equal(read().cloud,0);
  fields.t2m = NaN;
  assert.equal(read(),sampleWeather);
});

import { radarCell, rate } from "../web/js/radar.js";
import { Weather } from "../web/js/weather.js";

test("radar switches from five to fifteen minute scans and indexes from the north",()=>{
  const first=radarCell(Date.parse("2024-12-20T01:15Z"),-404500,1549500);
  assert.deepEqual([first.x,first.y,first.minutes,first.scan],[0,0,5,15]);
  const next=radarCell(Date.parse("2024-12-21T01:15Z"),398900,426900);
  assert.deepEqual([next.x,next.y,next.minutes,next.scan],[803,1123,15,5]);
  assert.equal(radarCell(0,300000,400000),null);
  assert.equal(rate(NaN,0,.5),null);
  assert.equal(rate(0,NaN,.5),0);
  assert.equal(rate(1,3,.25),1.5);
});

test("a dry radar scan can override reanalysis rain, a gap restores it",()=>{
  const w=new Weather();
  w.lat=54; w.lon=-2;
  w.hourly.read=()=>({fields:{t2m:285,d2m:280,tp:.001,u10:0,v10:0,tcc:.75},fromLand:["tp"]});
  w.localRain.read=()=>({rain:0,minutes:5});
  assert.equal(w.now(0).rain,0);
  assert.equal(w.now(0).hourlyRain,1);
  w.grid={};
  assert.equal(w.now(0).rain,1);
  w.grid=null;
  w.localRain.read=()=>null;
  assert.equal(w.now(0).rain,1);
});
