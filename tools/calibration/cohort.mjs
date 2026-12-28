// All inputs are local files from cohort.py. Run each source independently.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadRide, mean } from "./replay.mjs";
import { elevationRide, losses, profileFit, validate } from "./individual.mjs";

const [dir,source]=process.argv.slice(2);
if (!dir || !["gc","zenodo"].includes(source)) throw Error("Pass cache directory and gc or zenodo");
const whole=source==="gc";
const rows=whole ? (await readFile(join(dir,"cohort.ndjson"),"utf8")).trim().split("\n").map(JSON.parse)
  : JSON.parse(await readFile(join(dir,"zenodo-index.json"),"utf8"));
const get=row=>whole ? elevationRide(row.samples) : loadRide(dir,row.key,{withStation:false});
const riders=[];
for (const [rider,rides] of Map.groupBy(rows,r=>r.rider)) {
  const kg=rides[0].kg;
  if (rides.length!==10 || rides.some((r,i)=>r.seq!==i+1 || r.kg!==kg)) throw Error("Invalid sample");
  const training=[];
  for (const r of rides.slice(0,5)) {
    const ride=await get(r);
    training.push({...losses(ride,kg),metres:ride.points.at(-1).d-ride.points[0].d});
  }
  const personal=profileFit(training);
  riders.push({rider,kg,personal,training,tests:[]});
  console.error("Fit",rider,kg,personal);
}
for (const r of riders) {
  // The comparison uses only other riders' first five days, with equal weight.
  const other=riders.filter(q=>q!==r);
  const pooled=profileFit(Array.from({length:5},(_,j)=>({
    curve:r.training[j].curve.map((_,i)=>mean(other.map(q=>q.training[j].curve[i])))
  })));
  r.pooled=pooled;
  r.first=profileFit(r.training.slice(0,1));
  for (const row of rows.filter(q=>q.rider===r.rider && q.seq>5)) {
    r.tests.push(validate(await get(row),r.kg,r.personal,pooled,whole,r.first));
  }
  console.error("Test",r.rider,mean(r.tests.map(t=>t.models.personal.error)).toFixed(2));
}
console.log(JSON.stringify(riders,null,2));
