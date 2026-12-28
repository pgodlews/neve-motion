import test from "node:test";
import assert from "node:assert/strict";
import { balance } from "../tools/calibration/energy.mjs";
import { policy } from "../tools/calibration/effects.mjs";
import { elevationRide } from "../tools/calibration/individual.mjs";
import { replay } from "../tools/calibration/replay.mjs";
import { selectFit, rolling } from "../tools/calibration/resistance.mjs";

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+" vs "+b);
const area=.32, crr=.006;
function steady(speed, saving=0, brakeN=0) {
  const distance=100, kg=80, ground=distance, air=.5*1.2*speed**2*distance;
  const work=kg*9.81*ground*crr+air*area*(1-saving)+brakeN*distance;
  return {distance,kg,air,work,ground,climb:0,kinetic:0};
}

test("controlled speeds separate two loads but uniform shelter aliases drag",()=>{
  const slow=steady(5), fast=steady(12);
  const fitted=(fast.work-slow.work)/(fast.air-slow.air);
  near(fitted,area);
  near((slow.work-fitted*slow.air)/(slow.kg*9.81*slow.ground),crr);
  const draft=steady(12,.25);
  near(balance(draft,area,crr).saving,.25);
  near(balance(draft,area*.75,crr).residual,0);
  near(balance(steady(7,0,14),area,crr).excessN,14);
  // Extra brake work can exactly cancel the work saved by shelter.
  near(balance(steady(12,.25,.25*area*fast.air/fast.distance),area,crr).residual,0);
});

test("a weak joint fit retains the prior when losses tie and excludes omitted days",()=>{
  const rows=rolling.map(crr=>({crr,measured:area,losses:[crr===.012 ? 0 : 1,1,1,1,1]}));
  assert.equal(selectFit(rows).best.crr,.012);
  assert.equal(selectFit(rows,0).best.crr,.004);
});

test("coasting and soft-pedalling controls reset and do not compound within a second",()=>{
  const start=policy({decel:.3,saving:.2,light:120});
  const tick=start(), r={v:9,road:{grade:0}};
  for (let i=0;i<5;i++) tick(r,100,true);
  near(r.draft,.2);
  r.road.grade=.06;
  tick(r,100,false);
  near(r.draft,0);
  near(tick(r,0,true),0);
  near(tick(r,0,false),0);
  near(tick(r,0,true),.3/5.5);
  near(start()(r,0,true),0);
});

test("forward controls ignore measured speeds after the block start",()=>{
  const samples=Array.from({length:501},(_,i)=>[i*8,0,i%20<5 ? 0 : 120,85]);
  const ride=elevationRide(samples), window={i:10,seconds:90};
  const options={controls:policy({decel:.15,saving:.2,light:135})};
  const a=replay(ride,options,window);
  assert.ok(a.brakes>0);
  for (const p of ride.points.slice(11)) p.v=30;
  assert.deepEqual(replay(ride,options,window),a);
  const plain=replay(ride,{},window);
  assert.deepEqual(replay(ride,{controls:policy({light:120})},window),plain);
});
