import assert from "node:assert/strict";
import test from "node:test";
import {comparisons, echelon, line, lineWake} from "../tools/calibration/groups.mjs";
import {relayTurns, openingForecast, pursue, sydneyPlan} from "../tools/calibration/pursuit.mjs";
import {readSplits,forecasts} from "../tools/calibration/split_forecast.mjs";

// Synthetic inputs keep the suite independent of third-party timing and power tables.
const nations=relayTurns(["bin,A,B,C,D",...Array.from({length:10},(_,i)=>
  [i,i?500:810,i?460:760,i?450:740,i?430:720].join(","))].join("\n"));
const splits=["meet,category,round,team,heat,k1,k2,k3,finish"];
for (const meet of ["Milton","Worlds"]) for (const category of ["M","W"])
  for (const round of ["Q","R1"]) for (let team=0;team<4;team++) {
    const offset=team+(category==="W"?3:0)+(round==="Q"?1:0)+(meet==="Milton"?2:0);
    splits.push([meet,category,round,team,Math.floor(team/2),
      ...[62,118,174,230].map((s,k)=>s+offset*(1+k/4))].join(","));
  }
const races=readSplits(splits.join("\n"));

test("isolated rider, shelter and field attenuation keep their physical signs",()=>{
  for (const mode of ["planner","tunnel","track"]) {
    assert.deepEqual(lineWake(line([.21]),mode),[0]);
    const wake=lineWake(line([.21,.21,.21,.21]),mode);
    assert.ok(wake.every((d,i)=>d>0 && d<1 && (!i || wake[i-1]<d)));
  }
  const w=line([.21,.21,.21,.21]);
  assert.ok(lineWake(w,"track")[3]<lineWake(w,"tunnel")[3]);
});

test("echelon reverses advantage across yaw and mirrors across the road",()=>{
  for(const yaw of [5,15,25,35,45]) {
    const {baseline,fit}=echelon(yaw);
    assert.deepEqual(echelon(-yaw),{baseline,fit});
    assert.equal(fit[1]<fit[0],yaw<30);
  }
  assert.equal(echelon(60).fit,undefined);
  assert.equal(echelon(25,.74).fit,undefined);
  assert.deepEqual(comparisons().filter(r=>r.study==="Echelon").map(r=>r.condition),
    [5,5,15,15,25,25,35,35,45,45]);
});

test("power replay uses six exchanges, one departure and converges with step size",()=>{
  const run=pursue(nations,"track");
  assert.equal(nations.reduce((s,r)=>s+r.metres,0),4000);
  assert.equal(run.changes.length,7);
  assert.equal(run.wheels.filter(w=>w.wheel>1).length,17);
  assert.deepEqual(run.wheels.filter(w=>w.turn===7).map(w=>w.id),["D","A","B"]);
  assert.ok(Math.abs(run.seconds-run.splits.at(-1))<1e-8);
  assert.ok(Math.abs(run.seconds-pursue(nations,"track",{dt:.01}).seconds)<.2);
  assert.ok(run.seconds>pursue(nations,"track",{exchange:0}).seconds);
  const plan=sydneyPlan("3124");
  assert.equal(plan.turns[1].order,"1243");
  assert.equal(plan.turns.length,16);
});

test("future power cannot affect the opening forecast",()=>{
  const masked=nations.map((r,i)=>i<3 ? r : {...r,bins:null});
  assert.deepEqual(openingForecast("track",nations),openingForecast("track",masked));
});

test("held-out Worlds clocks stay out of training and the corresponding predictions",()=>{
  const {pre,live,params}=forecasts(races);
  assert.equal(races.length,32);
  assert.equal(pre.length,8);
  assert.equal(live.length,16);
  const altered=forecasts(races.map(r=>r.meet==="Milton" || r.round==="Q" ? r :
    {...r,s:r.s.map(s=>s+10)}));
  assert.deepEqual(altered.params,params);
  assert.deepEqual(altered.pre.map(r=>r.forecast),pre.map(r=>r.forecast));
  const future=forecasts(races.map(r=>r.meet==="Milton" ? r :
    {...r,s:r.s.map((s,i)=>i>1 ? s+10 : s)}));
  assert.deepEqual(future.live.map(r=>r.forecast),live.map(r=>r.forecast));
  assert.ok(live.every(r=>r.forecast>r.k2 && r.forecast<300));
  for(const heat of Map.groupBy(pre,r=>r.category+r.heat).values()) assert.equal(heat.length,2);
});
