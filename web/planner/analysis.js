// Pure ES module API. All inputs are passed in, all times in seconds. The
// caller owns file access, worker scheduling, storage and rendering.
import { simulate } from "./race.js";
import { pacing, strategies, equipment } from "./search.js";
import { planFor } from "./tactics.js";
import { field } from "./presets.js";

export { simulate, pacing, strategies, equipment };
export { profile, team, field, bikes, gears } from "./presets.js";
export { resolveTeams, planFor, playbook } from "./tactics.js";
export { Route } from "../js/route.js";
export { model } from "./config.js";

export function example() {
  return { teams:field(), focus:0, seed:42, trials:12, variation:true, wet:true,
    weather:{ T:14, w10:[3.2766081771559663,2.2943057454041855], rain:0, msl:1013, source:"Manual weather" } };
}

export function analyse(route,scenario,job="race",progress) {
  const { teams,focus,seed,trials }=scenario;
  if (!teams[focus]?.riders.length || teams.some(t=>!t.riders.length)) throw Error("Choose a team with riders.");
  if (job==="solo") return pacing(route,scenario,teams[focus].riders[0],true);
  if (job==="equipment") return { equipment:equipment(route,scenario,progress) };
  if (job==="search") {
    if (teams.length<2 || !Number.isSafeInteger(trials) || trials<2) throw Error("Use at least two teams and two trials.");
    return strategies(route,scenario,progress);
  }
  if (job!=="race") throw Error("Choose race, solo, search or equipment.");
  const race=simulate(route,scenario,{seed,record:true});
  const label="Sprint train", plan=planFor(teams[focus],label,route.length/1000);
  const alternative=teams.map((team,i)=>i===focus?{...team,plan}:team);
  const rider=simulate(route,{...scenario,teams:alternative},{seed,record:true}).find(r=>r.team===focus && r.leader);
  return { race, ghosts:[{label,rider}] };
}

export { trialSeed } from "./search.js";

// One result per rider per trial. Streaming keeps memory flat across trials.
// Pass a fixed seed list to compare any two treatments on the same draws.
export function* batch(route,scenario,seeds,options={}) {
  for (const seed of seeds) {
    const race=simulate(route,scenario,{ ...options,seed });
    for (const row of race) yield { seed, teamName:scenario.teams[row.team].name, ...row };
  }
}

export function* observations(race) {
  for (const r of race) {
    for (const sample of r.trace) yield { rider:r.id, team:r.team, tactic:r.tactic, ...sample };
  }
}
