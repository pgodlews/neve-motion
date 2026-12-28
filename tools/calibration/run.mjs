// Usage: node tools/calibration/run.mjs /path/to/public-cache > results.json
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadRide, records, replay, segments, score, fit, mean, pedalling } from "./replay.mjs";

const dir=process.argv[2];
if (!dir) throw Error("Pass the cache prepared by tools/calibration/fetch.py");

async function group(ids) {
  const rides=[];
  for (const id of ids) {
    const r=await loadRide(dir,id);
    r.windows=segments(r);
    rides.push(r);
  }
  return rides;
}

function evaluate(r, models) {
  const active=r.windows.filter(w=>pedalling(r,w));
  const scores={};
  for (const [key,options] of Object.entries(models)) {
    scores[key]={ ...score(r,options), activeError:score(r,options,active).error };
  }
  const whole={};
  if (r.points.every((q,i)=>q.t===r.points[0].t+i*1000 && Number.isFinite(q.watts))) {
    whole.recorded75=checkpoint(r.points,.75);
    whole.recorded95=checkpoint(r.points,.95);
    for (const key of ["calm","station","calibrated"]) whole[key]=replay(r,models[key]);
  }
  return { id:r.id, whole, metres:r.points.at(-1).d-r.points[0].d, seconds:r.route.elapsed,
    power:r.points.filter(p=>Number.isFinite(p.watts)).length,
    cadence:r.points.filter(p=>Number.isFinite(p.rpm)).length,
    windows:r.windows.length, active:active.length, scores };
}

function summarize(rows) {
  const result={};
  for (const k of Object.keys(rows[0].scores)) {
    result[k]={};
    for (const field of ["error","bias","activeError"]) {
      result[k][field]=mean(rows.map(row=>row.scores[k][field]));
    }
  }
  return result;
}

async function meters(ride) {
  const files={Vector:ride.points};
  for (const key of ["Stages","PowerTap","Quarq"]) {
    files[key]=records(await readFile(join(dir,"D7-"+key+".fit")));
  }
  const streams=Object.entries(files).map(([key,points])=>[key,new Map(points
    .filter(q=>Number.isFinite(q.watts)).map(q=>[q.t,q.watts]))]);
  const shared=ride.points.map(q=>q.t).filter(t=>streams.every(([,m])=>m.has(t)));
  const means={};
  for (const [key,m] of streams) means[key]=mean(shared.map(t=>m.get(t)));
  // A sensitivity test for the *scale* of the difference. Do not splice
  // recordings, assume hub and pedal watts are equivalent or fill missing data.
  const sensitivity={};
  for (const [key,value] of Object.entries(means)) {
    const points=ride.points.map(p=>({...p,watts:p.watts*value/means.Vector}));
    sensitivity[key]=replay({...ride,points},{wx:"station"});
  }
  return { shared:shared.length, means, sensitivity };
}

function checkpoint(points, fraction) {
  const d=points[0].d+fraction*(points.at(-1).d-points[0].d);
  const i=points.findIndex(p=>p.d>=d);
  const a=points[i-1], b=points[i];
  return (a.t-points[0].t+(b.t-a.t)*(d-a.d)/(b.d-a.d))/1000;
}

const training=await group(["D3","D4","D5","D6"]);
const fits=[.2,.4,.6,.8].map(exposure=>fit(training,{wx:"station",exposure}));
const best=fits.reduce((a,b)=>a.loss<=b.loss?a:b).params;
const grid=fit(training,{wx:"grid"});
const sensitivity=fit(training,{wx:"station",exposure:best.exposure,crr:.006});
const models={calm:{wx:"calm"}, grid:{wx:"grid"}, station:{wx:"station"},
  fixed:fits[2].params, calibrated:best, gridFit:grid.params, higherCrr:sensitivity.params};
const holdout=await group(["D7","D8","D12","D15"]);
const external=await group(["G0","G1","G33","G37","G41","G43"]);
const groups={};
for (const [label,rides] of Object.entries({training,holdout,external})) {
  const rows=rides.map(r=>evaluate(r,models));
  groups[label]={rows,average:summarize(rows)};
}

const ride=holdout[0], {points,route}=ride;
const runs={};
for (const [key,params] of Object.entries({...models,density:{wx:"density"},
  massOnly:{wx:"station",mass:best.mass},areaOnly:{wx:"station",measured:best.measured},
  exposureOnly:{wx:"station",exposure:best.exposure},fine:{...best,hz:50},
  uncapped:{wx:"station",raw:true}})) {
  runs[key]=replay(ride,params);
}
const original={ recorded:route.elapsed, recorded95:checkpoint(points,.95),
  slowSeconds:points.slice(0,-1).filter(q=>q.v<1).length, routeMetres:route.length,
  meters:await meters(ride), runs };
console.log(JSON.stringify({fits,grid,sensitivity,groups,original},null,2));
