// Run with a local copy of the public Edge recording described in docs/PLANNER.md.
// The activity and its coordinates are never written back into the checkout.
import { readFile } from "node:fs/promises";
import { track, samples } from "../web/planner/recordings.js";
import { simulate } from "../web/planner/race.js";
import { team } from "../web/planner/presets.js";

if (!process.argv[2]) throw Error("Pass the path to the one-second cycling FIT recording.");
const file = new File([await readFile(process.argv[2])],"ride.fit");
const route = await track(file), points = await samples(file);
if (!points.every((p,i)=>p.t===points[0].t+i*1000 && Number.isFinite(p.power))) {
  throw Error("This comparison needs continuous 1 Hz power and timestamps.");
}
const scenario = { teams:[team("Solo",["Reference"])], focus:0, weather:{T:20,msl:1013,w10:[0,0]} };
const powerAt = t=>{
  if (t>=points.length) throw Error("Power recording ended before simulated finish.");
  return points[Math.floor(t)].power;
};
for (const dt of [.2,.02]) {
  const [r]=simulate(route,scenario,{dt,powerAt});
  console.log({ dt, metres:route.length, recorded:route.elapsed, predicted:r.time,
    errorSeconds:r.time-route.elapsed, errorPercent:100*(r.time/route.elapsed-1) });
}
