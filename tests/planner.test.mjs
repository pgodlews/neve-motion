import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Route } from "../web/js/route.js";
import { model } from "../web/planner/config.js";
import { gears, profile, team } from "../web/planner/presets.js";
import { aero, create, effort, limits, prepare, shift, transmission } from "../web/planner/physics.js";
import { simulate, groups, raceWake } from "../web/planner/race.js";
import { equipment, pacing, strategies } from "../web/planner/search.js";
import { samples, fingerprint, track } from "../web/planner/recordings.js";
import { manual } from "../web/planner/weather.js";

const course=id=>new Route(JSON.parse(readFileSync(new URL("../web/routes/"+id+".json",import.meta.url))));
const weather=manual({temp:14,speed:4,bearing:235,rain:0});
const input=()=>({ teams:[team("A",["A1","A2","A3"]),team("B",["B1","B2","B3"])], focus:0, weather, trials:3, seed:42 });
const route=course("bank-road");
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<=e,a+" vs "+b);

test("the drive selects the closest cadence, charges chain line and reports both extremes",()=>{
  for (const [rings,cassette] of Object.values(gears)) {
    const p={...profile("Test"),rings,cassette}, ratios=transmission(p);
    assert.equal(ratios.length,rings.length*cassette.length);
    assert.ok(ratios[0].efficiency<p.efficiency);
    assert.equal(shift(p,ratios,1).limit,"Low");
    assert.equal(shift(p,ratios,32).limit,"High");
    for (const v of [1,4,7,12,19,28]) {
      const g=shift(p,ratios,v);
      near(Math.abs(g.rpmActual-90),Math.min(...ratios.map(j=>Math.abs(j.rpm*v-90))));
    }
    const r=create(p,route);
    near(r.mass+r.bike,p.mass+p.bike-(rings.length===1?p.saveKg:0));
  }
  assert.throws(()=>transmission({...profile("Test"),cassette:[11,13]}));
});

test("measured CdA overrides posture, yaw and bike estimates",()=>{
  const p=profile("Test");
  assert.ok(aero(p,"upright",0)>aero(p,"drops",0));
  assert.ok(aero(p,"tt",.6)>aero(p,"tt",0));
  p.measured=.21;
  assert.equal(aero(p,"upright",.9),.21);
});

test("no free sprints, negative W′, over-recovery or ignored heat and accumulated work",()=>{
  const r=create(profile("Test"),route), p=r.p;
  Object.assign(r,limits(p,0,14));
  for(let i=0;i<5000;i++) {
    const power=effort(r,1e6,1,.2);
    assert.ok(power<=p.sprint && r.reserve>=0 && r.reserve<=p.w);
  }
  near(r.joules-p.cp*1000,p.w,.1);
  near(effort(r,p.sprint,1,.2),p.cp,.01);
  const low=r.reserve;
  effort(r,p.cp-1,1,1);
  assert.ok(r.reserve>low && r.reserve-low<1);
  effort(r,0,1,1e6);
  near(r.reserve,p.w);
  for(const l of [limits(p,1e6,14),limits(p,0,35)]) assert.ok(l.cp<p.cp && l.capacity<p.w);
  assert.ok(effort(r,p.sprint,.5,.2)<=p.sprint*.5);
});

test("road wind, density and wet bend caps are applied locally",()=>{
  const r=create(profile("Test"),route);
  const wx={...weather,bearing:235,rain:2};
  prepare(r,route,wx,false);
  const reach=route.exposed(0,235);
  near(Math.hypot(r.wind,r.cross),reach*4,.001);
  assert.ok(r.rho>1 && r.rho<1.4);
  const dry=r.ahead.map(p=>p[1]);
  prepare(r,route,wx,true);
  r.ahead.forEach((p,i)=>near(p[1],dry[i]/model.wetGrip));
});

test("dense bunch and 50° echelon proxy drag stay in the published ranges",()=>{
  const pack=Array.from({length:21},(_,i)=>{
    const n=11-Math.abs(i-10);
    return Array.from({length:n},(_,j)=>({s:-1.65*i,lane:(j-(n-1)/2)*.8}));
  }).flat();
  const min=Math.min(...pack.map(p=>1-raceWake(p,pack,15,0)));
  assert.ok(min>=.05 && min<=.10);
  for(const side of [1,-1]) {
    const row=[{s:0,lane:0},{s:-.65,lane:.8*side},{s:-1.3,lane:1.6*side},{s:-3.25,lane:1.6*side}];
    const drag=i=>1-raceWake(row[i],row,10,side*10*Math.tan(50*Math.PI/180));
    near(drag(2),.296,.03);
    near(drag(3),1,.04);
  }
});

test("group splits, matched traces, no overlapping wheels or phantom gap from update order",()=>{
  assert.deepEqual(groups([{s:25},{s:23},{s:2}]).map(g=>g.members.length),[2,1]);
  const setup=input(), run=()=>simulate(route,setup,{seed:42,record:true});
  const race=run();
  assert.deepEqual(race,run());
  assert.notEqual(race[0].time,simulate(route,setup,{seed:44})[0].time);
  for (let i=0;i<race[0].trace.length-1;i++) {
    const row=race.map(r=>r.trace[i]), front=Math.max(...row.map(r=>r.s));
    for (const p of row) {
      near(p.gap,front-p.s);
      assert.ok(Math.abs(p.lane)<=route.half-.4+1e-6);
      for (const q of row) if (p!==q && Math.abs(p.s-q.s)<model.bikeLength-1e-5)
        assert.ok(Math.abs(p.lane-q.lane)>=model.clearance-1e-5);
    }
  }
});

test("solo optimisation includes even pacing and checks 200 ms against 20 ms",()=>{
  for (const id of ["hardknott","tdf-2007-prologue","bank-road"]) {
    const r=course(id), s=input();
    const {rows,reference}=pacing(r,s,s.teams[0].riders[0]);
    assert.ok(rows[0].time<=rows.find(p=>p.name==="Even effort").time);
    assert.ok(Math.abs(rows[0].time/reference-1)<.01,id);
  }
});

test("equipment deltas refer to current bike and search compares same-seed races without mutation",()=>{
  const s=input(), original=structuredClone(s);
  for(const e of equipment(route,s)) {
    assert.equal(e.results.find(x=>x.current).delta,0);
    assert.ok(e.results[0].delta<=0 && e.results.every(x=>x.setup.type!=="Time trial"));
  }
  const result=strategies(route,s);
  assert.equal(result.rows.length,4);
  assert.ok(result.rows.every(row=>row.win===row.wins/s.trials && row.win<=result.rows[0].win));
  assert.deepEqual(s,original);
  s.teams[0].plan=result.rows[0].plan;
  assert.deepEqual(result.race,simulate(route,s,{seed:s.seed,record:true}));
});

test("local activities use recorded watts and cadence, report missing heights and flag inferred power",async()=>{
  const points=Array.from({length:30},(_,i)=>'<Trackpoint><Watts>300</Watts><Cadence>88</Cadence></Trackpoint>');
  const tcx=await samples(new File(["<Track>"+points.join("")+"</Track>"],"test.tcx"));
  const p=profile("test");
  const guess=fingerprint(tcx,p,weather);
  assert.equal(guess.patch.low,78);
  assert.equal(guess.patch.cp,285);
  const file=new File([readFileSync(new URL("fixtures/hairpins.gpx",import.meta.url))],"test.gpx");
  const imported=await track(file);
  assert.ok(imported.flatEstimate && imported.elapsed>0);
  const gps=await samples(file);
  assert.throws(()=>fingerprint(gps,p,weather));
  const estimate=fingerprint(gps.map((a,i)=>({...a,z:i*.1})),p,weather);
  assert.match(estimate.note,/uncertainty/);
  assert.ok(estimate.patch.cp>0);
});

import { analyse, batch, example, observations, resolveTeams, playbook } from "../web/planner/analysis.js";
import { interpolate } from "../web/planner/playback.js";
import { Rider as liveRider } from "../web/js/rider.js";
import { Rider as mathRider } from "../web/js/rider-physics.js";

test("live and headless engines share one motion implementation",()=>{
  assert.equal(liveRider,mathRider);
  const scenario=example();
  const rows=[...batch(route,scenario,[23,24])];
  assert.equal(rows.length,18);
  assert.equal(rows[0].seed,23);
  assert.equal(rows.at(-1).seed,24);
  assert.ok(rows.every(row=>row.trace.length===0 && row.time>0));
});

test("random opposition varies by seed, fixed and custom plans are exact",()=>{
  const s=example();
  s.teams[2].rivalMode="Custom";
  s.teams[2].plan.attack=.719;
  const seen=new Set();
  for (let seed=0;seed<50;seed++) {
    const a=resolveTeams(s.teams,0,1,seed);
    assert.deepEqual(a,resolveTeams(s.teams,0,1,seed));
    seen.add(a[1].tactic);
    assert.deepEqual(a[2].plan,s.teams[2].plan);
  }
  assert.deepEqual(seen,new Set(playbook));
  s.teams[1].rivalMode="Sprint train";
  s.variation=false;
  const a=simulate(route,s,{seed:1});
  assert.deepEqual(a,simulate(route,s,{seed:2}));
  assert.ok(a.every(r=>r.form===1 && r.weather.T===s.weather.T));
  assert.ok(a.filter(r=>r.team===2).every(r=>r.plan.attack===.719));
});

test("ghost comparison runs are independent, with matched form, weather and elapsed time",()=>{
  const s=example();
  const {race,ghosts}=analyse(route,s);
  assert.deepEqual(race,simulate(route,s,{seed:s.seed,record:true}));
  const leader=race.find(r=>r.leader && r.team===0), ghost=ghosts[0].rider;
  assert.equal(ghost.id,leader.id);
  assert.deepEqual(leader.weather,ghost.weather);
  assert.equal(leader.form,ghost.form);
  assert.notDeepEqual(leader.plan,ghost.plan);
  const first=observations([leader]).next().value;
  assert.equal(first.rider,leader.id);
  const p=interpolate(ghost.trace,.5);
  near(p.s,(ghost.trace[0].s+ghost.trace[1].s)/2);
  near(interpolate(ghost.trace,1e6).s,route.length);
  s.trials=2;
  const search=analyse(route,s,"search");
  for (const row of search.rows) {
    assert.deepEqual(row.outcomes.map(d=>[d.seed,d.tactics.slice(1),d.weather]),
      search.rows[0].outcomes.map(d=>[d.seed,d.tactics.slice(1),d.weather]));
  }
  assert.deepEqual(search.ghosts.map(g=>g.label),search.rows.slice(1).map(r=>r.name));
  assert.ok(search.ghosts.every(g=>g.rider.id===leader.id && g.rider.trace.length>0));
});
