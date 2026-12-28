// Fit only the drag parameter. Preserve the source's weight for each rider.
import { Route, STEP } from "../../web/js/route.js";
import { calm, segments, pedalling, mean, score, replay } from "./replay.mjs";

export function elevationRide(samples) {
  // GCclean withholds coordinates. Preserve elevation over distance without
  // making up any turns, road shelter or wind direction.
  const points=samples.map(([d,z,watts,rpm],i)=>{
    const s=d-samples[0][0], j=Math.max(0,i-2);
    const v=i ? (d-samples[j][0])/(i-j) : 0;
    return {d:s,s,z,watts,rpm:rpm??NaN,t:i*1000,v,grid:calm,calm};
  });
  const length=points.at(-1).s;
  const route=new Route({line:[[0,0],[length/111195,0]],terrain:{lat:0,lon:0,dx:111195,dy:111195}});
  const heights=new Float32Array(route.n);
  let j=0;
  for (let i=0;i<heights.length;i++) {
    const s=i*STEP;
    while (j+2<points.length && points[j+1].s<=s) j++;
    const a=points[j], b=points[j+1];
    heights[i]=a.z+(b.z-a.z)*(s-a.s)/(b.s-a.s || 1);
  }
  route.heights(0,heights);
  return {points,route};
}

export const areas=Array.from({length:19},(_,i)=>(20+2*i)/100);
export function losses(ride,mass) {
  const active=segments(ride).filter(w=>pedalling(ride,w));
  if (!active.length) throw Error("No training windows");
  return {n:active.length, curve:areas.map(measured=>score(ride,{mass,measured},active).error)};
}

export function profileFit(training) {
  if (![1,5].includes(training.length)) throw Error("Expected one or five training days");
  const curve=areas.map((_,i)=>mean(training.map(row=>row.curve[i])));
  return areas[curve.indexOf(Math.min(...curve))];
}

export function timeAt(points,frac) {
  const target=points[0].d+frac*(points.at(-1).d-points[0].d);
  const i=points.findIndex(q=>q.d>=target);
  const a=points[i-1], b=points[i];
  return i-1+(target-a.d)/(b.d-a.d);
}

// No gap bridging. Include slowdowns and coasting in these longer forecasts.
// Use the first recorded speed only, then let the rider move freely.
export function continuousBlocks({points,route},seconds=300) {
  const blocks=[];
  for (let i=0;i+seconds<points.length;i+=seconds) {
    const start=points[i], end=points[i+seconds];
    if (!(start.s<route.length-25*seconds && start.v>=0 && end.d>start.d)) continue;
    const slice=points.slice(i,i+seconds+1);
    if (!slice.every((p,j)=>p.t===start.t+j*1000 && Number.isFinite(p.watts))) continue;
    blocks.push({i,seconds,distance:end.d-start.d});
  }
  return blocks;
}

export function validate(ride,mass,personal,pooled,whole,first) {
  const windows=segments(ride);
  const blocks=whole ? [] : continuousBlocks(ride);
  const models={reference:{},weight:{mass},pooled:{mass,measured:pooled},
    first:{mass,measured:first},personal:{mass,measured:personal},heavyBike:{mass,bike:11,measured:personal}};
  if (!whole) {
    models.calm={mass,measured:personal,wx:"calm"};
    models.studySetup={mass,bike:6.8,crr:.0045,measured:.32};
  }
  const {points}=ride;
  const out={metres:points.at(-1).d-points[0].d, seconds:(points.at(-1).t-points[0].t)/1000,
    windows:windows.length,blocks:blocks.length,models:{}};
  for (const [key,params] of Object.entries(models)) {
    const row=score(ride,params,windows);
    if (blocks.length) row.error300=score(ride,params,blocks).error;
    if (whole) {
      const run=replay(ride,params);
      row.time75=run.at75==null ? null : 100*(run.at75/timeAt(points,.75)-1);
      row.finish=run.finish==null ? null : 100*(run.finish/out.seconds-1);
      row.remaining=run.remaining??0;
    }
    out.models[key]=row;
  }
  return out;
}
