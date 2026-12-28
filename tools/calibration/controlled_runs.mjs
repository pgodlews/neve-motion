import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { cohort } from "./resistance.mjs";
import { score, replay, pedalling, segments } from "./replay.mjs";
import { continuousBlocks, timeAt, areas, profileFit, elevationRide } from "./individual.mjs";
import { measurements, controls, checkWake, scenarioSaving, roll, brake, wake } from "./controlled.mjs";

const [dir,source,index,count]=process.argv.slice(2);
const later=source==="later";
const out=join(dir,later ? "later" : "controlled");
await mkdir(out,{recursive:true});
async function laterGroup() {
  const rows=(await readFile(join(dir,"later.ndjson"),"utf8")).trim().split("\n").map(JSON.parse);
  return [...Map.groupBy(rows,r=>r.rider)].filter(([,days])=>days.length===5).map(([rider,days])=>{
    if (days.some((d,i)=>d.seq!==11+i)) throw Error("Not the subsequent five days");
    return {rider,mass:days[0].kg,read:async j=>{
      const ride=elevationRide(days[j-5].samples);
      ride.windows=segments(ride);
      return ride;
    }};
  });
}
const group=later ? await laterGroup() : await cohort(dir,source);
const gps=source==="zenodo";
if (index==="0") await writeFile(join(out,source+"-lab.json"),JSON.stringify({
  measurements,roll,brake,wake,scenarioSaving,checks:checkWake()
},null,2));

for (const [i,{rider,mass,read}] of group.entries()) {
  if (i%Number(count)!==Number(index)) continue;
  const id=(later ? "gc" : source)+"-"+rider;
  const prior=JSON.parse(await readFile(join(dir,"components",id+".test.json"),"utf8"));
  if (prior.rider!==rider || prior.mass!==mass) throw Error("Wrong prior");
  const personal={mass,measured:prior.baseline.measured};
  // Only this one scale is estimated from the five training days. No changes
  // to the laboratory curves or the previously used light-pedalling trigger.
  let refit,light;
  const training=[];
  if (later) {
    const saved=JSON.parse(await readFile(join(dir,"controlled",id+".json"),"utf8"));
    if (saved.mass!==mass || saved.rider!==rider) throw Error("Wrong profile");
    ({refit,light}=saved);
  } else {
    const positive=[];
    for (let j=0;j<5;j++) {
      const r=await read(j), active=r.windows.filter(w=>pedalling(r,w));
      for (const p of r.points) if (p.watts>15) positive.push(p.watts);
      training.push({curve:areas.map(measured=>score(r,
          {mass,measured,controls:controls({corner:true})},active).error)});
    }
    positive.sort((a,b)=>a-b);
    light=.75*positive[Math.floor(positive.length/2)];
    refit=profileFit(training);
  }
  const models={
    previous:personal,
    weight:{mass},
    lab:{mass,measured:measurements.road.hoods,controls:controls({corner:true})},
    tire:{...personal,controls:controls({pose:false})},
    pose:{...personal,controls:controls({tire:false})},
    road:{...personal,controls:controls()},
    corner:{...personal,controls:controls({corner:true})},
    refit:{mass,measured:refit,controls:controls({corner:true})},
    following:{mass,measured:refit,controls:controls({corner:true,light})},
    labFollowing:{mass,measured:measurements.road.hoods,controls:controls({corner:true,light})}
  };
  const tests=[];
  for (let j=5;j<10;j++) {
    const r=await read(j), blocks=gps ? continuousBlocks(r) : [];
    const test={day:later ? j+6 : j+1,models:{}};
    for (const [name,options] of Object.entries(models)) {
      const m=score(r,options);
      if (gps) m.error300=score(r,options,blocks).error;
      else {
        const run=replay(r,options);
        m.time75=run.at75==null ? null : 100*(run.at75/timeAt(r.points,.75)-1);
        m.remaining=run.remaining??0;
      }
      if (!later && name==="previous") {
        const saved=prior.tests[j-5].models.previous;
        for (const k in m) if (m[k]!==saved[k]) throw Error("Changed baseline "+id+" "+k);
      }
      test.models[name]=m;
    }
    tests.push(test);
  }
  await writeFile(join(out,id+".json"),JSON.stringify({rider,mass,light,refit,
    original:personal.measured,training,tests}));
  console.error("Completed",source,rider);
}
