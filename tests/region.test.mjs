import test from "node:test";
import assert from "node:assert/strict";
import { Route } from "../web/js/route.js";
import { groundAt, survey, regionalGrid } from "../web/js/region.js";
import { lamp } from "../web/js/moon.js";

const spec = { lat:-42, lon:170, dx:82000, dy:111000, west:319900, north:512100, width:3,height:3,step:100 };
const heights = Int32Array.from([101000,102000,103000,100000,101000,102000,99000,100000,101000]);
const grid = regionalGrid(spec);
const line = [319900,320000,320100].map(x => grid.toWGS(x,512000).reverse());
const doc = { terrain:spec, line, kind:"ride", traffic:"right" };
const close = (x,y) => assert.ok(Math.abs(x-y)<.001,`${x} vs ${y}`);

test("a regional grid round trips through the route and has a true-north sky", () => {
  const route = new Route(doc);
  const [y,x] = route.toWGS(route.E[0],route.N[0]);
  close(x,line[0][0]); close(y,line[0][1]);
  assert.equal(route.trafficSide,-1);
  const {solar} = lamp(Date.parse("2026-11-01T02:00Z"),y,x,true);
  close(Math.atan2(solar.dir[0],-solar.dir[2])*180/Math.PI,(solar.azimuth+180)%360-180);
});

test("the road and landscape sample the same signed elevations and reject incomplete data", () => {
  const data = { spec,heights };
  close(groundAt(data,319950,512050),1010);
  const route = new Route(doc);
  survey(route,data);
  close(route.at(100).z,1010);
  close(route.at(100).grade,.1);
  assert.throws(()=>survey(route,{spec,heights:heights.slice(1)}),/raster/);
  assert.throws(()=>groundAt(data,0,0,true),/outside/);
});

test("an edge profile can carry the rider above or below the DEM without changing the hills", () => {
  const route = new Route({...doc,profile:[[0,1030],[130,1030],[200,1037]]});
  survey(route,{spec,heights});
  close(route.at(90).z,1030); close(route.at(90).grade,0);
  close(groundAt(route.terrain,320000,512000),1010);
});
