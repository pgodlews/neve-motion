// Offline comparisons. The public ride splits and eligibility rules are the
// same as the single-parameter study in individual.mjs.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { areas, elevationRide } from "./individual.mjs";
import { loadRide, segments, pedalling, mean, score } from "./replay.mjs";

export async function cohort(dir,source) {
  const flat=source==="gc";
  if (!flat && source!=="zenodo") throw Error("Choose gc or zenodo");
  const rows=flat ? (await readFile(join(dir,"cohort.ndjson"),"utf8")).trim().split("\n").map(JSON.parse)
    : JSON.parse(await readFile(join(dir,"zenodo-index.json"),"utf8"));
  return [...Map.groupBy(rows,r=>r.rider)].map(([rider,rides])=>{
    const mass=rides[0].kg;
    if (rides.length!==10 || rides.some((r,i)=>r.seq!==i+1 || r.kg!==mass)) throw Error("Invalid split");
    return {rider,mass,read:async i=>{
      const row=rides[i];
      const ride=flat ? elevationRide(row.samples) : await loadRide(dir,row.key,{withStation:false});
      ride.windows=segments(ride);
      return ride;
    }};
  });
}

export const rolling=[.002,.004,.006,.008,.010,.012];
export function selectFit(rows,omit=-1) {
  const curve=rolling.map(crr=>{
    const choices=rows.filter(r=>r.crr===crr).map(r=>({
      measured:r.measured, crr, error:mean(r.losses.filter((_,i)=>i!==omit))
    }));
    return choices.reduce((a,b)=>b.error<a.error ? b : a);
  });
  // Prefer the simpler baseline when the training loss is tied.
  const baseline=curve.find(r=>r.crr===.004);
  const best=curve.reduce((a,b)=>b.error<a.error ? b : a,baseline);
  return {baseline,best,curve};
}

export function fitResistance(rides,mass) {
  const sets=rides.map(ride=>{
    const windows=ride.windows.filter(w=>pedalling(ride,w));
    if (!windows.length) throw Error("Missing pedalling windows");
    return {ride,windows};
  });
  const rows=[];
  for (const crr of rolling) for (const measured of areas) {
    const losses=sets.map(({ride,windows})=>score(ride,{mass,crr,measured},windows).error);
    rows.push({crr,measured,losses});
  }
  return {...selectFit(rows), leaveOneOut:rides.map((_,i)=>selectFit(rows,i).best)};
}
