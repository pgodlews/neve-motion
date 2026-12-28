import test from "node:test";
import assert from "node:assert/strict";
import { herdType, CATTLE, ROUGH, openFell, GRASS, PASTURE, SHEEP, fieldEvidence, grazingAt, grazingGrid } from "../web/js/grazing.js";

test("a named animal takes precedence over pasture and meadow is ambiguous", () => {
  assert.equal(fieldEvidence({use:"meadow"}),GRASS);
  assert.equal(fieldEvidence({meadow:"pasture"}),PASTURE);
  assert.equal(fieldEvidence({meadow:"pasture",animal:"cattle"}),CATTLE);
  assert.equal(fieldEvidence({animal:"horse; sheep"}),SHEEP);
});

test("only open grass or regional field evidence permits sheep", () => {
  const crop = new Uint8Array(36).fill(1), field = new Uint8Array(144);
  const over = field.slice(), urban = field.slice(), buildings = new Uint8Array(36), canopy = buildings.slice();
  const grid = region => grazingGrid(6,1,crop,region,over,urban,buildings,canopy)[0];
  assert.equal(grid(),GRASS);
  for (const [layer,index,value] of [[over,31,255],[urban,31,255],[buildings,7,1],[canopy,7,3],[crop,28,2]]) {
    const prev = layer[index];
    layer[index] = value;
    assert.equal(grid(),0);
    layer[index] = prev;
  }
  assert.equal(grid(field),0);
  for (let i=0; i<36; i++) field.set([1,1,SHEEP,255],i*4);
  assert.equal(grid(field),SHEEP);
  field[31] = 190;
  assert.equal(grid(field),0);
});

test("grazing samples have the same orientation and seams as the terrain", () => {
  const grazing = new Uint8Array(62500);
  grazing[0] = SHEEP;
  grazing[62499] = GRASS;
  const tiles = new Map([["0:3:1",{grazing}]]);
  assert.equal(grazingAt(tiles,3000,1999.5),SHEEP);
  assert.equal(grazingAt(tiles,3999.5,1000),GRASS);
  assert.equal(grazingAt(tiles,4000,1000),0);
  assert.equal(grazingAt(tiles,3000,2000),0);
});

test("local open grazing admits rough grass within the reported stretch only", () => {
  const ranges = [[4202,13854]], grazing = new Uint8Array(62500).fill(ROUGH);
  const tiles = new Map([["0:0:0",{grazing}]]);
  assert.equal(grazingAt(tiles,0,0,openFell(ranges,4000)),0);
  assert.equal(grazingAt(tiles,0,0,openFell(ranges,6318)),ROUGH);
  assert.equal(grazingAt(tiles,0,0,openFell(ranges,11328)),ROUGH);
  assert.equal(openFell(ranges,13854),false);
  assert.equal(openFell(undefined,6318),false);
  assert.equal(grazingAt(tiles,1500,0,true),0);
});

test("herd estimates favour grazing on gentle ground and respect reported animals", () => {
  assert.equal(herdType(GRASS,false,110,.04,6,.2),CATTLE);
  assert.equal(herdType(GRASS,false,410,.25,6,.2),SHEEP);
  assert.equal(herdType(GRASS,false,110,.04,6,.9),0);
  assert.equal(herdType(GRASS,false,110,.04,1,.43),0);
  assert.equal(herdType(GRASS,true,110,.04,6,.2),SHEEP);
  assert.equal(herdType(CATTLE,true,110,.04,1,.9),CATTLE);
  assert.equal(herdType(fieldEvidence({animal:"horse"}),true,110,.04,6,.2),0);
});

test("cattle render in both poses without sheep sounds and release their meshes", async () => {
  const {Livestock} = await import("../web/js/livestock.js");
  const {Scene} = await import("../web/vendor/three.module.min.js");
  const scene = new Scene(), tiles = new Map([["0:0:0",{grazing:new Uint8Array(62500).fill(CATTLE)}]]);
  const t={tiles,fine:()=>20,month:6,E0:500,N0:500}, r={doc:{},dist:()=>30,half:2};
  const animals=new Livestock(t,scene,r);
  assert.equal(animals.update(500,500,0,.1),0);
  assert.ok(animals.meshes.slice(2).every(m=>m.count>0));
  animals.dispose();
  assert.equal(scene.children.length,0);
});
