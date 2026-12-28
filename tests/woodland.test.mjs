import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { forestSquare, forestType, form } from "../web/js/woodland.js";

test("England pack covers Porlock with 20 m cells, starting in the north west", async () => {
  const bytes = new Uint8Array(await readFile(new URL("../web/data/woodland.bin",import.meta.url)));
  const offsets = new Uint32Array(bytes.buffer,0,70*130+1);
  assert.equal(offsets[0],offsets.byteLength);
  assert.equal(offsets.at(-1),bytes.length);
  assert.ok(offsets.every((n,i)=>!i || n>=offsets[i-1]));
  const io = {range:async (_,a,b)=>({bytes:bytes.slice(a,b)})};
  const data = await forestSquare(io,283358,146680);
  assert.equal(data.length,250000);
  assert.equal(forestType(data,280001,149999),data[0]);
  assert.equal(forestType(data,289999,140001),data.at(-1));
  assert.ok([2,4].includes(forestType(data,283340,146700)));
  assert.equal(await forestSquare(io,0,0),null);
});

test("forest type guides crown form, with two shrub forms and a stable mix", () => {
  assert.equal(form(2,13,.98),2);
  assert.notEqual(form(1,13,.05),2);
  assert.equal(form(4,13,.52),2);
  assert.notEqual(form(3,13,.52),2);
  assert.equal(form(5,7,.9),3);
  assert.equal(form(7,7,.9),1);
  assert.equal(form(2,2,.2),4);
  assert.equal(form(0,2,.9),5);
});
