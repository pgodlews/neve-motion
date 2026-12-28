import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {appearance,importLook,exportLook,photoPrompt,riderPrompt,kitPrompt,proportions} from "../web/js/appearance.js";

test("a photo patch updates the bike without replacing the rider",()=>{
  const bike=photoPrompt.split("\n")[1];
  const current=appearance({jersey:"#baccef",legs:"long"});
  const fitted=importLook(bike,current);
  assert.deepEqual(fitted,{...current,frame:"#325d66",rim:"#22262b",depth:42});
  assert.notEqual(fitted.frame,current.frame);
});

test("the skill's example imports, round trips and excludes personal profile data",()=>{
  const guide=fs.readFileSync(new URL("../.agents/skills/photo-to-rider/SKILL.md",import.meta.url),"utf8");
  const fitted=importLook(guide.split("```json")[1].split("```")[0]);
  assert.equal(fitted.legs,"long");
  assert.equal(fitted.sleeves,"short");
  const file=exportLook({...fitted,name:"Private",mass:65,ftp:190});
  assert.deepEqual(JSON.parse(file).look,fitted);
  assert.deepEqual(importLook(file),fitted);
});

test("invalid or unrelated files cannot silently reset a look",()=>{
  const text=exportLook({});
  for (const input of ["{}","{",text.replace('"version": 1','"version": 2'),text+" ".repeat(8200),
    text.replace('"rim"', '"__proto__"'),text.replace('"depth": 42','"depth": "42"'),
    text.replace('#17191c','url(img)'),text.replace('"vented"','"fast"')])
    assert.throws(()=>importLook(input));
});

test("rider, kit and bike prompts combine without overwriting unrelated settings",()=>{
  const rider=importLook(riderPrompt.split("\n")[1],{body:"female",frame:"#ee9900"});
  assert.equal(rider.body,"custom");
  assert.equal(rider.shoulders,93);
  assert.equal(rider.frame,"#ee9900");
  const kit=importLook(kitPrompt.split("\n")[1],rider);
  const look=importLook(photoPrompt.split("\n")[1],kit);
  assert.deepEqual(proportions(look),proportions(rider));
  assert.equal(look.style,"tied");
  assert.equal(look.legs,"long");
  assert.equal(look.frame,"#325d66");
  assert.equal(JSON.parse(exportLook(look)).format, "neve-motion-look");
  assert.deepEqual(importLook(exportLook(look)),look);
  assert.deepEqual(importLook(exportLook(look).replace("neve-motion-look", "neve-ride-look")),look);
});

test("a partial custom fit starts at the current preset and rejects invalid scales",()=>{
  const patch=look=>JSON.stringify({format:"neve-motion-look",version:1,look});
  const current=appearance({body:"female"});
  const custom=importLook(patch({hips:99,body:"custom"}),current);
  assert.deepEqual(proportions(custom),{...proportions(current),hips:99});
  assert.equal(importLook(patch({body:"male"}),custom).hips,undefined);
  for (const hips of [null, "100", 89.5, 0, 121])
    assert.throws(()=>importLook(patch({body:"custom",hips})));
  assert.throws(()=>importLook(patch({body:"female",hips:91})));
});
