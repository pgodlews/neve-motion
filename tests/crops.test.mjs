import test from "node:test";
import assert from "node:assert/strict";
import { ORCHARD, season, beside } from "../web/js/crops.js";

test("flower, harvest and ripening windows apply to the right crop",()=>{
  assert.equal(season(4,5).stage,"in bloom");
  assert.equal(season(4,9).height,0);
  assert.equal(season(2,7.6).stage,"ripening");
  assert.ok(season(5,9).height>season(5,4).height);
  assert.equal(season(11,5).flower,0);
  assert.equal(season(ORCHARD,5).flower,1);
  assert.equal(season(ORCHARD,9).ripe,1);
});

test("crop labels follow the heading across a tile seam and omit unreliable cover",()=>{
  const crops=new Uint8Array(62500).fill(4);
  const tiles=new Map([["0:0:0",{crops}]]);
  const here={E:1000,N:500,hx:0,hy:1};
  assert.equal(beside(tiles,here,5),"← Oilseed rape in bloom");
  assert.equal(beside(tiles,{...here,hy:-1},5),"Oilseed rape in bloom →");
  crops.fill(11);
  assert.equal(beside(tiles,here,5),"");
});
