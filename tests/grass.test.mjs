import test from "node:test";
import assert from "node:assert/strict";
import { grassGeometry } from "../web/js/grass.js";

const ground = [121, 7, 420, 122, 7.2, 420, 121, 7.5, 421, 122, 7.1, 421];
const patch = (offset, distance = 3, pos = ground) =>
  grassGeometry(pos, 1, 1, offset, 160, new Float32Array(321 * 321).fill(distance), 321, 2);

test("grass stays rooted on each triangle when the patch moves 32 m", () => {
  const a = patch(160), b = patch(128);
  assert.ok(a.instanceCount > 0);
  assert.deepEqual(a.attributes.root.array, b.attributes.root.array);
  const p = a.attributes.root;
  const halves = new Set();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) - 121, z = p.getZ(i) - 420;
    halves.add(x + z <= 1);
    const y = x + z <= 1 ? 7 + .2*x + .5*z : 7.1 + .4*(1-x) + .1*(1-z);
    assert.ok(Math.abs(p.getY(i) - y) < .00002);
  }
  assert.equal(halves.size, 2);
});

test("road centres, cliffs and cells outside the near window are skipped", () => {
  assert.equal(patch(160, 0).instanceCount, 0);
  assert.equal(patch(160, 3, ground.with(4, 10)).instanceCount, 0);
  assert.equal(patch(40).instanceCount, 0);
});

test("crop attributes stay aligned with roots and the verge stays short",()=>{
  const fields = new Uint8Array(250*250).fill(4), stages={4:{height:1.1,flower:1,ripe:0}};
  const g=grassGeometry(ground,1,1,160,160,new Float32Array(321*321).fill(10),321,2,fields,stages);
  assert.equal(g.attributes.crop.count,g.instanceCount);
  assert.equal(g.attributes.crop.getY(0),1);
  assert.equal(patch(160).attributes.crop.getX(0),0);
});
