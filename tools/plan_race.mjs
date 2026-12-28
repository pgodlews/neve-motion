// Node 22+. Read a scenario or an exported plan and stream results as JSON Lines.
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { parseArgs } from "node:util";
import { analyse, batch, example, observations, Route, trialSeed } from "../web/planner/analysis.js";
import { track } from "../web/planner/recordings.js";
import { survey } from "../web/js/region.js";

const {values:args}=parseArgs({options:{
  example:{type:"boolean"}, input:{type:"string"}, route:{type:"string"},
  job:{type:"string",default:"batch"}, trials:{type:"string"}, dt:{type:"string"},
  trace:{type:"boolean"}, help:{type:"boolean"},
}});
if (args.help) {
  console.log("node tools/plan_race.mjs [--example] [--input scenario.json] [--route ID|path.json|track.gpx] [--job batch|race|solo|equipment|search] [--trials N] [--trace] [--dt SECONDS]");
  process.exit(0);
}
if (args.example) {
  console.log(JSON.stringify(example(),null,2));
  process.exit(0);
}
const json=async path=>JSON.parse(await readFile(path,"utf8"));
async function open(id) {
  if (/\.(fit|gpx|tcx)$/i.test(id)) return track(new File([await readFile(id)],id));
  if (id.startsWith("my-")) throw Error("Pass the original private track with --route.");
  const path=/\.json$/i.test(id) ? id : /^region-[a-z0-9-]+$/.test(id) ?
    new URL("../web/regions/"+id+"/route.json",import.meta.url) :
    new URL("../web/routes/"+encodeURIComponent(id)+".json",import.meta.url);
  const route=new Route(await json(path));
  if (route.grid && route.ready!==route.n) {
    const bytes=await readFile(new URL("ground.bin",path instanceof URL ? path : new URL(path,"file://"+process.cwd()+"/")));
    survey(route,{spec:route.doc.terrain, heights:new Int32Array(Uint8Array.from(bytes).buffer)});
  }
  if (route.foot || route.ready!==route.n) throw Error("Use a complete cycling route.");
  return route;
}
const input=args.input ? await json(args.input) : example();
const scenario=input.scenario??input;
const route=await open(args.route??input.course?.id??"hardknott");
const {job}=args;
if (args.trials!=null) scenario.trials=Number(args.trials);
if (!Number.isSafeInteger(scenario.trials) || scenario.trials<1) throw Error("Use a positive integer trial count.");
if (args.dt && job!=="batch") throw Error("--dt applies to batch simulations.");
async function emit(row) {
  if (!process.stdout.write(JSON.stringify(row)+"\n")) await once(process.stdout,"drain");
}
if (job==="batch") {
  function* seeds() { for(let i=0;i<scenario.trials;i++) yield trialSeed(scenario.seed,i); }
  for (const row of batch(route,scenario,seeds(),{ dt:args.dt==null?undefined:Number(args.dt), record:args.trace })) {
    if (args.trace) {
      for (const sample of observations([row])) await emit({ seed:row.seed, ...sample });
    } else {
      const {trace,...finish}=row;
      await emit(finish);
    }
  }
} else {
  const result=analyse(route,scenario,job);
  if (!args.trace) {
    for (const row of result.race??[]) delete row.trace;
    for (const {rider} of result.ghosts??[]) delete rider.trace;
  }
  await emit(result);
}
