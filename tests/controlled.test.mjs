import assert from "node:assert/strict";
import test from "node:test";
import { approach, brake, checkWake, controls, fitWake, passes, roll, scenarioSaving, wake }
  from "../tools/calibration/controlled.mjs";
import { elevationRide } from "../tools/calibration/individual.mjs";
import { replay } from "../tools/calibration/replay.mjs";

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+" vs "+b);

test("laboratory curves use SI units and hold endpoints outside the tested domain",()=>{
  near(roll.at(8),.003748);
  near(roll.at(2),roll.at(4));
  near(roll.at(17),roll.at(10));
  near(brake.at(17),4.6/3);
  near(brake.at(44),brake.at(22));
});

test("field drafting uses absolute lateral displacement and holds out intact pairings",()=>{
  assert.equal(passes.length,25);
  near(scenarioSaving,.459248078);
  near(wake.at(.6,.1),wake.at(.6,-.1));
  assert.ok(wake.at(.4,.1)>wake.at(.7,.1));
  assert.ok(wake.at(.6,.02)>wake.at(.6,.12));
  const checks=checkWake();
  assert.deepEqual(checks.folds.map(f=>f.n),[7,7,8,3]);
  near(checks.fitted,7.66959837);
  assert.throws(()=>fitWake([passes[0],passes[0]]),/independent/);
});

test("corner braking accounts for passive resistance and needs both a bend and coasting",()=>{
  const r={v:6,wind:0,cross:0,rho:1.2,cda:.34,draft:0,road:{grade:0},mass:72,
    bike:8,crr:.004,ahead:[[4,.4]]};
  const passive=.5*r.rho*r.cda*r.v**2/80+9.81*r.crr;
  near(approach(r,0)*5.5+passive,brake.at(21.6));
  assert.equal(approach(r,100),0);
  r.ahead=[[4,0]];
  assert.equal(approach(r,0),0);
});

test("missing plan geometry leaves the solo braking comparison unchanged",()=>{
  const ride=elevationRide(Array.from({length:501},(_,i)=>[i*9,0,i%20<6?0:215,86]));
  const w={i:10,seconds:100};
  const run=corner=>replay(ride,{measured:.31,controls:controls({corner})},w);
  assert.deepEqual(run(false),run(true));
});

test("aero calibration uses position ratios without assuming a following rider",()=>{
  const update=controls()();
  const r={pose:"drops",cda:.343,v:12,draft:0};
  assert.equal(update(r,120,true),0);
  near(r.cda,.332);
  near(r.draft,0);
  near(r.crr,roll.at(10));
});
