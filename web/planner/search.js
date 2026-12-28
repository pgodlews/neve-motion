import { simulate } from "./race.js";
import { planFor } from "./tactics.js";
import { gears, bikes } from "./presets.js";

export const trialSeed=(seed,i)=>(seed+Math.imul(i,2654435761))>>>0;

const policies = {
  "Even effort": { base:1, climb:0, down:1, head:0, finish:0 },
  "Climb focus": { base:.93, climb:.26, down:.15, head:.02, finish:180 },
  "Late surge": { base:1, climb:.02, down:.45, head:0, finish:430 },
  "Wind focus": { base:.98, climb:.05, down:.35, head:.16, finish:240 },
  "Early pressure": { base:1.09, climb:.05, down:.15, head:0, finish:200 },
};
function solo(scenario,p) {
  return { ...scenario, focus:0, teams:[{ ...scenario.teams[scenario.focus], riders:[p] }] };
}

export function pacing(route, scenario, p, compare=false) {
  const input = solo(scenario,p);
  const rows = Object.entries(policies).map(([name,policy]) => {
    const [rider] = simulate(route,input,{ policy });
    return { name, policy, time:rider.time, reserve:rider.reserve };
  }).sort((a,b)=>a.time-b.time);
  const race = simulate(route,input,{ policy:rows[0].policy, record:true });
  const [reference] = simulate(route,input,{ policy:rows[0].policy, dt:.02 });
  const ghosts=compare ? rows.slice(1).map(({name,policy})=>({
    label:name, rider:simulate(route,input,{policy,record:true})[0]
  })) : [];
  return { rows, race, reference:reference.time, ghosts };
}

function stretches(trace) {
  const result = [];
  let current;
  for (const p of trace) {
    if (!p.limit || (!p.power && p.limit!=="High")) { current = null; continue; }
    if (current?.limit !== p.limit) {
      current = { limit:p.limit, from:p.s, to:p.s };
      result.push(current);
    }
    current.to = p.s;
  }
  return result.filter(x=>x.to-x.from>25);
}

export function equipment(route, scenario, progress) {
  const team = scenario.teams[scenario.focus];
  return team.riders.map((p,i)=>{
    const { rows } = pacing(route,scenario,p);
    const { policy, name:pace } = rows[0];
    const candidates = [p];
    for (const [type,bike] of Object.entries(bikes)) {
      for (const [name,[rings,cassette]] of Object.entries(gears)) {
        // Keep the time trial position out of a road-race recommendation.
        if ((type==="Time trial") !== (p.type==="Time trial")) continue;
        if (type!=="Time trial" && name==="1× time trial") continue;
        candidates.push({ ...p, ...bike, type, rings, cassette, preset:name });
      }
    }
    const results = candidates.map((setup,j)=>{
      progress?.((i+j/candidates.length)/team.riders.length);
      const [r] = simulate(route,solo(scenario,setup),{ policy, record:true });
      return { setup, time:r.time, limits:stretches(r.trace), current:!j };
    });
    const baseline = results[0].time;
    for (const row of results) row.delta = row.time-baseline;
    return { name:p.name, pace, results:results.sort((a,b)=>a.time-b.time) };
  });
}

export function strategies(route, scenario, progress) {
  const { teams, focus, trials, seed } = scenario;
  const { objective, plan } = teams[focus];
  const km = route.length/1000;
  const candidates = {
    "Your plan": plan,
    ...Object.fromEntries(["Early break","Cover attacks","Sprint train"].map(name=>[name,planFor(teams[focus],name,km)])),
  };
  const previews=new Map();
  let done = 0;
  const tested = Object.entries(candidates).map(([name,plan])=>{
    const input = { ...scenario, teams:teams.map((team,i)=>i===focus ? { ...team, plan } : team) };
    const outcomes=[];
    let wins=0, place=0, gap=0, breakaways=0;
    for (let i=0; i<trials; i++) {
      progress?.(done++/(trials*Object.keys(candidates).length));
      const order = simulate(route,input,{ seed:trialSeed(seed,i), record:i===0 });
      const ours = order.filter(r=>r.team===focus);
      if (i===0) previews.set(name,ours.find(r=>r.leader));
      const leader=ours.find(r=>r.leader);
      const brokeAway=ours.some(r=>r.breakTime>=30);
      const tactics=Array(teams.length);
      for (const r of order) tactics[r.team]=r.tactic;
      tactics[focus]=name;
      outcomes.push({seed:trialSeed(seed,i),tactics,place:ours[0].place,leaderGap:leader.gap,
        leaderTime:leader.time,brokeAway,weather:leader.weather});
      wins += +(ours[0].place===1);
      place += ours[0].place;
      gap += leader.gap;
      breakaways += +brokeAway;
    }
    return { name, plan, outcomes, wins, win:wins/trials, place:place/trials, gap:gap/trials, breaks:breakaways/trials };
  });
  tested.sort((a,b)=>(objective==="Protect time" ? a.gap-b.gap : objective==="Breakaway" ? b.breaks-a.breaks : 0)
    || b.win-a.win || a.place-b.place || a.gap-b.gap);
  const best = teams.map((team,i)=>i===focus ? { ...team, plan:tested[0].plan } : team);
  const ghosts=tested.slice(1).map(({name})=>({label:name,rider:previews.get(name)}));
  return { rows:tested, ghosts, race:simulate(route,{ ...scenario, teams:best },{ seed, record:true }) };
}
