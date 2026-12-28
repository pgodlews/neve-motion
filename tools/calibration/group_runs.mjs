// node tools/calibration/group_runs.mjs /tmp/neve-groups /tmp/neve-groups
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {comparisons,fitLine,fieldScale,mean} from "./groups.mjs";
import {pursue,relayTurns,openingForecast,sydney,sydneyPlan} from "./pursuit.mjs";
import {forecasts,readSplits} from "./split_forecast.mjs";

const out=process.argv[2];
if (!out) throw Error("Provide an output directory");
const input=process.argv[3];
const source=file=>readFileSync(input ? join(input,file) : new URL(file,import.meta.url),"utf8");
const nations=relayTurns(source("relays.csv"));
const races=readSplits(source("pursuits.csv"));
mkdirSync(out,{recursive:true});
function csv(name,rows) {
  const fields=Object.keys(rows[0]);
  writeFileSync(join(out,name+".csv"),[fields,...rows.map(row=>fields.map(f=>row[f]))]
    .map(row=>row.join(",")).join("\n")+"\n");
}

function errors(rows,key,observed="finish") {
  const deltas=rows.map(r=>r[key]-r[observed]);
  const abs=deltas.map(Math.abs).sort((a,b)=>a-b);
  return {n:rows.length,mae:mean(abs),bias:mean(deltas),p90:abs[Math.ceil(.90*abs.length)-1],max:abs.at(-1)};
}

// Paired, resampling whole national squads (category and country) to keep
// qualifying and round 1 together. Conditions on the single training meet.
function improvement(rows,base) {
  const squads=[...Map.groupBy(rows,r=>r.category+r.team).values()];
  let seed=73;
  const next=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32);
  const samples=Array.from({length:5000},()=>{
    const draw=squads.flatMap(()=>squads[Math.floor(next()*squads.length)]);
    return mean(draw.map(r=>Math.abs(r[base]-r.finish)-Math.abs(r.forecast-r.finish)));
  }).sort((a,b)=>a-b);
  return [samples[125],samples[4874]];
}

function timed(rows,keys) {
  const heats=Map.groupBy(rows.filter(r=>r.round==="R1"),r=>r.category+r.heat);
  return Object.fromEntries(keys.map(key=>{
    const wins=[...heats.values()].filter(([a,b])=>(a.finish-b.finish)*(a[key]-b[key])>0);
    return [key,{...errors(rows,key),correct:wins.length,heats:heats.size,
      gainInterval:key==="forecast" ? undefined : improvement(rows,key)}];
  }));
}

const {pre,live,params}=forecasts(races), controls=comparisons();
csv("before",pre);
csv("halfway",live);
csv("formations",controls);
const summary={gains:fitLine(),fieldScale,params,
  before:timed(pre,["repeat","planner","forecast"]),
  halfway:timed(live,["steady","levelPower","timeOnly","planner","forecast"]),
  formation:{},races:{}};
for(const [study,rows] of Map.groupBy(controls,r=>r.study))
  summary.formation[study]=["planner","calibrated"].map(key=>errors(rows,key,"observed").mae);

const orders=Object.entries(sydney).map(([name,order])=>[name,sydneyPlan(order)]);
const followers=[];
for(const mode of ["planner","tunnel","track"]) {
  const lead=pursue(nations,mode,{leaderOnly:true});
  const other=lead.wheels.filter(w=>w.wheel>1);
  followers.push(...other.map(w=>({mode,...w})));
  summary.races[mode]={
    sydney:orders.map(([name,{turns,mass}])=>({name,
      observed:name==="final" ? [64.1,122.3,180.8,239.7] : [64.8,124.4,184.9,245.7],
      splits:pursue(turns,mode,{mass}).splits})),
    cup:{observed:230.4,all:pursue(nations,mode).seconds,lead:lead.seconds,
      followers:errors(other,"predicted","observed"),opening:openingForecast(mode,nations),
      markerRange:[openingForecast(mode,nations,237,369),openingForecast(mode,nations,235,371)],
      areaSweep:[.17,.21,.25].map(cda=>pursue(nations,mode,{cda}).seconds)}
  };
}
csv("followers",followers);
writeFileSync(join(out,"summary.json"),JSON.stringify(summary,null,2)+"\n");
console.log("Mean absolute errors for drag in points and power in watts",summary.formation);
console.table(summary.before);
console.table(summary.halfway);
console.table(Object.entries(summary.races).map(([mode,{cup,sydney}])=>({
  mode,qualifier:sydney[0].splits[3],final:sydney[1].splits[3],
  cup:cup.all,leader:cup.lead,followers:cup.followers.mae,forecast:cup.opening.forecast
})));
