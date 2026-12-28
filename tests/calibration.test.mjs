import { areas, profileFit, elevationRide, continuousBlocks } from "../tools/calibration/individual.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Route } from "../web/js/route.js";
import { simulate } from "../web/planner/race.js";
import { team } from "../web/planner/presets.js";
import { weather, interpolate, calm, replay, segments, pedalling, score } from "../tools/calibration/replay.mjs";

const route=new Route(JSON.parse(readFileSync(new URL("../web/routes/bank-road.json",import.meta.url))));
const sample=i=>({ t:i*1000, s:6*i, d:6*i, v:6, z:0, watts:300, rpm:85, grid:calm });
const points=Array.from({length:1200},(_,i)=>sample(i));

test("airport wind is from a compass bearing and interpolates across north",()=>{
  const rows=[weather(0,12,999,4,350),weather(3600000,16,1001,4,10)];
  const mid=interpolate(rows,1800000);
  assert.ok(Math.abs(mid.w10[0])<1e-10);
  assert.ok(Math.abs(mid.w10[1]+4*Math.cos(Math.PI/18))<1e-10);
  assert.equal(mid.T,14);
  assert.equal(mid.msl,1000);
  assert.throws(()=>interpolate(rows,-1),/cover/);
  assert.throws(()=>interpolate([rows[0],{...rows[1],t:10800000}],1000),/gap/);
});

test("exclude stops, gaps and missing power, score coasting separately from fitting",()=>{
  const ride={route:{length:2000},points:points.slice(0,61)};
  const [first,second]=segments(ride);
  assert.deepEqual([first.i,second.i,second.distance],[0,30,180]);
  for (const change of [{t:41000},{v:0},{watts:undefined},{s:NaN},{v:4.1}]) {
    ride.points[5]={...sample(5),...change};
    assert.deepEqual(segments(ride),[second]);
  }
  for (let i=0;i<10;i++) ride.points[i]={...sample(i),watts:0,rpm:0};
  assert.equal(segments(ride).length,2);
  assert.equal(pedalling(ride,first),false);
  assert.equal(pedalling(ride,second),true);
});

test("offline replay matches solo simulation and never invents power past the last timestamp",()=>{
  const [r]=simulate(route,{teams:[team("Solo",["Reference"])],focus:0,weather:calm},
    {dt:.2,powerAt:()=>300});
  const result=replay({points,route});
  assert.ok(Math.abs(r.time-result.finish)<1e-7);
  assert.ok(result.at95<result.finish);
  const short=replay({points:points.slice(0,21),route});
  assert.equal(short.finish,undefined);
  assert.ok(short.remaining>0 && short.distance>0);
  assert.throws(()=>replay({points:[points[0],points[2],points[3]],route}),/Power gap/);
});

test("distance score uses recorded metres and counts errors of both signs",()=>{
  const ride={route,points};
  const w={i:0,seconds:10};
  const d=replay(ride,{},w).distance;
  const {error,bias}=score(ride,{},[{...w,distance:d*.75},{...w,distance:d*1.25}]);
  assert.ok(Math.abs(error-25)<1e-8 && Math.abs(bias)<1e-8);
});

test("profile fitting weights rides equally and rejects extra test days",()=>{
  const day=i=>({n:i?200:10,curve:areas.map((_,j)=>i===j?0:1)});
  const training=[0,0,0,1,1].map(day);
  assert.equal(profileFit(training),areas[0]);
  assert.equal(profileFit([day(1)]),areas[1]);
  assert.throws(()=>profileFit([...training,day(1)]),/five training days/);
});

test("anonymous profiles preserve distance and grade without looking ahead for speed",()=>{
  const rows=Array.from({length:301},(_,i)=>[100+5*i,20+.1*i,150,80]);
  rows[100][0]=rows[99][0];
  const ride=elevationRide(rows);
  assert.ok(Math.abs(ride.route.length-1500)<=.5);
  assert.ok(Math.abs(ride.route.at(800).grade-.02)<.001);
  assert.equal(ride.points[99].v,5);
  assert.equal(ride.points[100].v,2.5);
  assert.equal(ride.points[0].s,0);
  assert.ok(Math.abs(ride.route.at(800).bend)<1e-9);
});

test("five-minute replays keep coasting and reject gaps and missing watts",()=>{
  const p=points.slice(0,901);
  p[50]={...p[50],watts:0,rpm:0};
  p[450]={...p[450],watts:undefined};
  p[840]={...p[840],t:841000};
  assert.deepEqual(continuousBlocks({points:p,route:{length:20000}}),[{i:0,seconds:300,distance:1800}]);
});
