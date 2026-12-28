import test from "node:test";
import assert from "node:assert/strict";
import { Box3 } from "../web/vendor/three.module.min.js";
import { model } from "../web/js/rider.js";

function count(group) {
  let meshes = 0, triangles = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    triangles += o.geometry.index.count / 3;
  });
  return { meshes, triangles };
}

test("batching the stock bike keeps the same geometry and moving joints", () => {
  const original = model(), batched = model({}, { batch: true });
  const a = count(original), b = count(batched);
  assert.equal(b.triangles, a.triangles);
  assert.ok(b.meshes < a.meshes / 2);
  for (const angle of [0, .4, 1.5, 2.2, 3.2, 4.7, 5.9]) {
    const bounds = [original,batched].map((group) => {
      group.userData.pose(angle, angle * 2.7);
      group.updateMatrixWorld(true);
      return group.children.map((part) => new Box3().setFromObject(part,true));
    });
    for (let i = 0; i < 2; i++) {
      for (const key of ["min","max"]) assert.ok(bounds[0][i][key].distanceTo(bounds[1][i][key]) < 1e-5);
    }
  }
});

import { appearance } from "../web/js/appearance.js";

test("older and invalid profile choices get wearable defaults",()=>{
  const look=appearance({jersey:"#BB1731",shorts:"#bbb",depth:700,legs:"long",sleeves:null});
  assert.equal(look.jersey,"#bb1731");
  assert.equal(look.shorts,"#17191c");
  assert.equal(look.legs,"long");
  assert.equal(look.sleeves,"short");
  assert.equal(look.depth,42);
});

test("deep rims fit the same tyres and both disc rotors rotate past fixed callipers",()=>{
  const g=model({rim:"#ff7755",depth:60});
  g.updateMatrixWorld();
  for (const end of ["front","rear"]) {
    const rotor=g.getObjectByName(end+"-rotor"), caliper=g.getObjectByName(end+"-caliper");
    const rim=g.getObjectByName(end+"-rim");
    assert.equal(rim.material.color.getHexString(),"ff7755");
    assert.equal(rotor.parent,rim.parent);
    assert.ok(rotor.position.x<0);
    rim.geometry.computeBoundingBox();
    assert.ok(Math.abs(rim.geometry.boundingBox.max.x-.316)<.001);
    const before=rotor.matrixWorld.clone(), fixed=caliper.matrixWorld.clone();
    g.userData.pose(.8,end==="front" ? .45 : .98);
    g.updateMatrixWorld();
    assert.ok(!before.equals(rotor.matrixWorld));
    assert.ok(fixed.equals(caliper.matrixWorld));
  }
});

test("full kit covers the articulated limbs while retaining the 21 imported-bike joints",()=>{
  const g=model({sleeves:"long",legs:"long",shorts:"#cc4222",jersey:"#43bc71"});
  const parts=g.userData.body.children;
  assert.equal(parts.length,21);
  for (const side of [5,13]) {
    assert.equal(parts[side+1].children[0].material.color.getHexString(),"cc4222");
    assert.equal(parts[side+2].material.color.getHexString(),"cc4222");
    assert.equal(parts[side+5].children[0].material.color.getHexString(),"43bc71");
  }
});

test("build changes the silhouette while hands and feet keep contact throughout a revolution",()=>{
  const figures=[{}, {body:"female"}, {body:"custom",shoulders:120,waist:85,hips:112,arms:80,thighs:115,style:"tied"}].map(look=>model(look));
  const [base,female,custom]=figures.map(g=>g.userData.body.children);
  assert.ok(female[11].position.x<base[11].position.x);
  assert.ok(custom[11].position.x>base[11].position.x);
  assert.ok(custom[1].scale.x>base[1].scale.x);
  assert.ok(custom[9].scale.x<base[9].scale.x);
  for (let a=0;a<6.28;a+=.4) {
    for (const g of figures) g.userData.pose(a,a*2.6);
    for (const i of [8,12,16,20]) for (const parts of [female,custom])
      assert.deepEqual(parts[i].position,base[i].position);
  }
});
