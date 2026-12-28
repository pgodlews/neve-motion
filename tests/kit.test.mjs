// Bikes and riders from files: names, manifests, the arithmetic, and whole models put together without a screen.
import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../web/vendor/three.module.min.js";
import * as K from "../web/js/kit.js";
import { model } from "../web/js/rider.js";

// three's exporter reads its own Blobs with the browser's FileReader, which Node does not have
globalThis.FileReader ??= class { readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); this.onload?.(); }); } };
const seeded = (a = 1) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const V = (x, y, z) => new T.Vector3(x, y, z), close = (a, b, e, why = "") => assert.ok(Math.abs(a - b) <= e, `${why} ${a} is not within ${e} of ${b}`), near = (a, b, e, why = "") => assert.ok(a.distanceTo(b) <= e, `${why} ${a.toArray().map((x) => x.toFixed(4))} is not within ${e} of ${b.toArray().map((x) => x.toFixed(4))}`);
const pos = (o) => o.getWorldPosition(V()), file = (blob, name) => new File([blob], name);
/** A .glb with another description: `change` edits the JSON. */
async function edit(blob, change) {
  const old = new Uint8Array(await blob.arrayBuffer()), n = new DataView(old.buffer).getUint32(12, true), json = JSON.parse(new TextDecoder().decode(old.subarray(20, 20 + n))); change(json);
  let text = JSON.stringify(json); while (new TextEncoder().encode(text).length % 4) text += " "; const body = new TextEncoder().encode(text), out = new Uint8Array(old.length - n + body.length), v = new DataView(out.buffer);
  out.set(old.subarray(0, 12)); v.setUint32(8, out.length, true); v.setUint32(12, body.length, true); v.setUint32(16, 0x4e4f534a, true); out.set(body, 20); out.set(old.subarray(20 + n), 20 + body.length); return new Blob([out]);
}

// ---- names ---------------------------------------------------------------------------------------
const CORE = ["UpperLeg", "LowerLeg", "Foot", "UpperArm", "LowerArm", "Hand"];
const FAMILY = {
  "VRM, Unity": { mid: ["hips", "spine", "chest", "upperChest", "neck", "head"], side: (s) => [...CORE, "Toes", "Shoulder"].map((p) => s + p) },
  Mixamo: { mid: ["mixamorig:Hips", "mixamorig:Spine", "mixamorig:Spine1", "mixamorig:Spine2", "mixamorig:Neck", "mixamorig:Head"], side: (s) => ["UpLeg", "Leg", "Foot", "Arm", "ForeArm", "Hand", "ToeBase", "Shoulder"].map((p) => `mixamorig:${s[0].toUpperCase() + s.slice(1)}${p}`), extra: ["mixamorig:HeadTop_End", "mixamorig:LeftHandIndex1", "mixamorig:LeftToe_End"] },
  "Mixamo without its colon": { mid: ["mixamorigHips", "mixamorigSpine", "mixamorigSpine1", "mixamorigSpine2", "mixamorigNeck", "mixamorigHead"], side: (s) => ["UpLeg", "Leg", "Foot", "Arm", "ForeArm", "Hand", "ToeBase", "Shoulder"].map((p) => `mixamorig${s[0].toUpperCase() + s.slice(1)}${p}`) },
  "Ready Player Me": { mid: ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"], side: (s) => ["UpLeg", "Leg", "Foot", "Arm", "ForeArm", "Hand", "ToeBase", "Shoulder"].map((p) => s[0].toUpperCase() + s.slice(1) + p), extra: ["LeftHandThumb1", "LeftEye"] },
  "Blender Rigify": { mid: ["DEF-spine", "DEF-spine.001", "DEF-spine.002", "DEF-spine.003", "DEF-spine.004", "DEF-spine.006"], side: (s) => ["thigh", "shin", "foot", "upper_arm", "forearm", "hand", "toe", "shoulder"].map((p) => `DEF-${p}.${s[0].toUpperCase()}`), extra: ["ORG-thigh.L", "MCH-thigh_ik.L", "DEF-thigh.L.001", "thigh_fk.L", "DEF-pelvis.L"] },
  "Blender by hand": { mid: ["hips", "spine", "chest", "upper_chest", "neck", "head"], side: (s) => ["thigh", "shin", "foot", "upper_arm", "forearm", "hand", "toe", "shoulder"].map((p) => `${p}.${s[0].toUpperCase()}`) },
  Unreal: { mid: ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head"], side: (s) => ["thigh", "calf", "foot", "upperarm", "lowerarm", "hand", "ball", "clavicle"].map((p) => `${p}_${s[0]}`), extra: ["thigh_twist_01_l", "ik_foot_l", "index_01_l"] },
  VRoid: { mid: ["J_Bip_C_Hips", "J_Bip_C_Spine", "J_Bip_C_Chest", "J_Bip_C_UpperChest", "J_Bip_C_Neck", "J_Bip_C_Head"], side: (s) => [...CORE, "ToeBase", "Shoulder"].map((p) => `J_Bip_${s[0].toUpperCase()}_${p}`) },
};
for (const [family, { mid, side, extra = [] }] of Object.entries(FAMILY)) test(`bones by name: ${family}`, () => {
  const names = [...extra, ...mid, ...side("left"), ...side("right")], got = K.mapBones(names); assert.deepEqual(K.missingBones(got), []);
  ["hips", "spine", "chest", "upperChest", "neck", "head"].forEach((k, i) => assert.equal(got[k], mid[i], k));
  for (const s of ["left", "right"]) side(s).forEach((n, i) => assert.equal(got[s + [...CORE, "Toes", "Shoulder"][i]], n));
});
test("bones: motion-capture names, overrides, and names that mean nothing", () => {
  const bvh = K.mapBones(["Hips", "LeftHip", "LeftKnee", "LeftAnkle", "LeftShoulder", "LeftElbow", "LeftWrist", "RightHip", "RightKnee", "RightAnkle", "RightShoulder", "RightElbow", "RightWrist"]);
  assert.equal(bvh.leftUpperLeg, "LeftHip"); assert.equal(bvh.leftLowerLeg, "LeftKnee"); assert.equal(bvh.rightUpperArm, "RightShoulder"); assert.equal(bvh.hips, "Hips"); assert.deepEqual(K.missingBones(bvh), []);
  assert.equal(K.mapBones(["LeftUpLeg", "Bone.007"], { leftUpperLeg: "Bone.007" }).leftUpperLeg, "Bone.007"); assert.equal(K.missingBones(K.mapBones(["Bone", "Bone.001", "joint3"])).length, 12);
});
test("bike parts by name", () => {
  for (const [part, names] of Object.entries({ wheel_front: ["wheel_front", "Wheel_Front", "front_wheel", "wheel.front", "FrontWheel", "frontwheel", "Wheel Front.001", "WHEEL-FRONT", "wheel_F", "front_wheel_mesh"], wheel_rear: ["wheel_rear", "RearWheel", "back_wheel", "wheel.R", "rear-wheel"], crank: ["crank", "Crankset", "Cranks", "crank_arms", "crank.001"], pedal_left: ["pedal_left", "PedalLeft", "left_pedal", "pedal.L"], pedal_right: ["pedal_right", "RightPedal", "Pedal_R"], handlebar: ["handlebar", "Handlebars", "handle_bar"], saddle: ["Saddle", "seat"], anchor_saddle: ["anchor_saddle", "AnchorSaddle"], anchor_grip_left: ["anchor_grip_left", "Anchor.Grip.L"], anchor_grip_right: ["anchor_grip_right"] }))
    for (const n of names) assert.equal(K.bikePart(n), part, n);
  for (const n of ["frame", "wheel", "front_fork", "front_wheel_tyre", "seatpost", "front_brake", "Cube.003", "chainring"]) assert.equal(K.bikePart(n), null, n);
  assert.deepEqual(K.mapBike(["wheel_front", "Circle"], { wheel_front: "Circle" }), { wheel_front: "Circle" });
});

// ---- manifest and file -----------------------------------------------------------------------------
test("the manifest", () => {
  assert.deepEqual(K.checkManifest(undefined), { manifest: { version: 1 }, warnings: [] });
  const ok = K.checkManifest({ version: 1, kind: "Bike", name: "  My   bike ", wheelbase: 0.99, wheelRadius: 0.34, colours: { frame: "#C2321F" }, nodes: { crank: "Kurbel" } }); assert.deepEqual(ok.warnings, []); assert.deepEqual(ok.manifest, { version: 1, kind: "bike", name: "My bike", wheelbase: 0.99, wheelRadius: 0.34, colours: { frame: "#c2321f" }, nodes: { crank: "Kurbel" } });
  const odd = K.checkManifest({ version: 1, wheelbase: 990, colours: { frame: "red", socks: "#ffffff" }, nodes: { bell: "x" }, wheelbse: 1, name: 7 }); assert.equal(odd.warnings.length, 6); assert.deepEqual(odd.manifest, { version: 1 });
  assert.throws(() => K.checkManifest({ version: 2 }), /version 2/); assert.throws(() => K.checkManifest({ kind: "car" }), /"bike", "rider" or "both"/); assert.throws(() => K.checkManifest([1]), /JSON object/);
});
test("what a file may hold", () => {
  const j = (o = {}, count = 300) => ({ asset: { version: "2.0" }, accessors: [{ count }], meshes: [{ primitives: [{ indices: 0, attributes: {} }] }], nodes: [{ mesh: 0, name: "front_wheel" }, { mesh: 0 }], ...o });
  assert.equal(K.survey(j()).triangles, 200); assert.equal(K.survey(j()).kind, "bike"); assert.match(K.survey(j({}, 300000)).warnings[0], /200,000 triangles/); assert.throws(() => K.survey(j({}, 900000)), /limit is 400,000/);
  assert.throws(() => K.survey(j({ extensionsRequired: ["KHR_draco_mesh_compression"] })), /Draco/); assert.throws(() => K.survey(j({ extensionsRequired: ["EXT_meshopt_compression"] })), /Meshopt/); assert.throws(() => K.survey(j({ extensionsRequired: ["ACME_x"] })), /ACME_x/); K.survey(j({ extensionsRequired: ["KHR_materials_unlit"] }));
  assert.throws(() => K.survey(j({ images: [{ uri: "https://example.com/a.png" }] })), /other files/); K.survey(j({ images: [{ uri: "data:image/png;base64,AA" }] })); assert.throws(() => K.survey(j({ nodes: [] })), /no solid shape/);
});
test("files that are not models are turned away in plain words", async () => {
  const text = (s) => new TextEncoder().encode(s.padEnd(40)); assert.throws(() => K.readGlb(text('{"asset":{}}')), /\.gltf text file/); assert.throws(() => K.readGlb(text("hello")), /not a \.glb/);
  await assert.rejects(K.loadKit(file("{}", "a.json")), /Choose the \.glb/); await assert.rejects(K.loadKit([]), /No file/); await assert.rejects(K.loadKit({ 0: 1, length: 1, [Symbol.iterator]: function* () { yield { name: "big.glb", size: 26e6 }; } }), /limit is 25 MB/);
});

// ---- arithmetic --------------------------------------------------------------------------------------
test("two-bone reach: 5000 random targets are met, and the knee is in front", () => {
  const r = seeded(7), between = (a, b) => a + (b - a) * r();
  for (let i = 0; i < 5000; i++) {
    const l1 = between(0.35, 0.5), l2 = between(0.35, 0.5), hip = V(between(-0.2, 0.2), between(0.8, 1.2), between(-0.1, 0.4)), d = between(Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.002), th = between(-0.9, 0.9), ph = between(-0.4, 0.4);
    const foot = hip.clone().add(V(Math.sin(ph), -Math.cos(ph) * Math.cos(th), -Math.cos(ph) * Math.sin(th)).multiplyScalar(d)), j = K.twoBone(hip, foot, l1, l2, V(0.1, 0, -1));
    near(j.end, foot, 1e-6); close(j.mid.distanceTo(hip), l1, 1e-6); close(j.mid.distanceTo(foot), l2, 1e-6); close(j.short, 0, 1e-9);
    const t = V().subVectors(foot, hip).normalize(), off = j.mid.clone().sub(hip); off.addScaledVector(t, -off.dot(t)); assert.ok(off.z < 0, `the knee is behind: ${off.z}`); close(j.side.dot(t), 0, 1e-9); assert.ok(j.side.x > 0);
  }
  const far = K.twoBone(V(0, 1, 0), V(0, -1, 0), 0.43, 0.43, V(0, 0, -1)); close(far.short, 1.14, 1e-4); near(far.end, V(0, 0.14, 0), 1e-4);
  for (const p of [V(0, 1, 0), V(0, -1, 0)]) assert.ok(Number.isFinite(K.twoBone(V(0, 1, 0), V(0, 0.4, 0), 0.43, 0.43, p).mid.length()));      // a pole along the limb
});
test("a bike lands on its wheels whatever its size, direction or place", () => {
  const r = seeded(3);
  for (let i = 0; i < 500; i++) {
    const base = 0.7 + r() * 0.5, rR = 0.2 + r() * 0.17, rF = rR * (0.8 + r() * 0.4), move = new T.Matrix4().compose(V(r() * 9, r() * 9, r() * 9), new T.Quaternion().setFromEuler(new T.Euler(0, r() * 6.28, 0)), V(1, 1, 1).multiplyScalar(0.001 + r() * 5)), k = move.getMaxScaleOnAxis();
    const f = K.fitWheels({ front: V(0, rF, -base).applyMatrix4(move), rear: V(0, rR, 0).applyMatrix4(move), rFront: rF * k, rRear: rR * k }), all = f.matrix.clone().multiply(move);
    const a = V(0, rR, 0).applyMatrix4(all), b = V(0, rF, -base).applyMatrix4(all), s = all.getMaxScaleOnAxis(); near(a, V(0, rR * s, 0.5), 1e-6, "rear"); near(b, V(0, rF * s, -0.5), 1e-6, "front"); assert.ok(V(1, 0, 0).transformDirection(all).x > 0.999, "not mirrored"); assert.ok(all.determinant() > 0);
  }
  const lying = K.fitWheels({ front: V(0, 0, -1), rear: V(0, 0, 0), rFront: 0.34, rRear: 0.34, up: V(1, 0, 0) }); near(V(0.3, 0, 0).applyMatrix4(lying.matrix), V(0, 0.64, 0.5), 1e-6); assert.ok(lying.tipped > 1.5);
});
test("without wheels the length decides", () => {
  const f = K.fitBox(new T.Box3(V(-20, 5, 100), V(20, 105, 268))); close(f.scale, 0.01, 1e-9); near(V(0, 5, 100).applyMatrix4(f.matrix), V(0, 0, -0.84), 1e-9);
  const side = K.fitBox(new T.Box3(V(-0.84, 0, -0.2), V(0.84, 1, 0.2))); assert.ok(side.across); near(V(0.84, 0, 0).applyMatrix4(side.matrix), V(0, 0, -0.84), 1e-9);
  close(K.fitBox(new T.Box3(V(-1, 0, 0), V(1, 5, 9)), { wheelbase: 5, wheelRadius: 1.7 }).radius, 0.34, 1e-9);
});

// ---- whole models --------------------------------------------------------------------------------------
const bikeFile = await K.template("bike"), riderFile = await K.template("rider"), bike = await K.loadKit(file(bikeFile, "bike.glb")), rider = await K.loadKit(file(riderFile, "rider.glb"));
function checkRide(g, label) {                                     // every joint of a posed rider, all the way round
  g.updateMatrixWorld(true); const { bones: B, contact, ankle } = g.userData, to = V();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2 + 0.01; g.userData.pose(a, a * 2); g.updateMatrixWorld(true);
    for (const [k, s] of [["right", 1], ["left", -1]]) {
      const hip = pos(B[k + "UpperLeg"]), knee = pos(B[k + "LowerLeg"]), foot = pos(B[k + "Foot"]); near(foot, ankle(s, a, to), 0.001, `${label}: ${k} ankle at ${a.toFixed(2)}`);
      const t = V().subVectors(foot, hip), u = (knee.y - hip.y) / t.y; assert.ok(knee.z < hip.z + t.z * u - 0.005, `${label}: ${k} knee is behind at ${a.toFixed(2)}`); assert.ok(knee.x * s > 0.03 && knee.x * s < 0.3, `${label}: ${k} knee at x ${knee.x}`);
      if (B[k + "Toes"]) { const toe = pos(B[k + "Toes"]), p = contact.pedal(s, a, V()); assert.ok(toe.z < foot.z - 0.05, "toes point forward"); close(toe.z, p.z, 0.03, "ball of the foot over the pedal"); assert.ok(toe.y > p.y - 0.01 && toe.y < p.y + 0.06, `toe ${toe.y} pedal ${p.y}`); }
    }
  }
  for (const [k, s] of [["right", 1], ["left", -1]]) { const h = pos(B[k + "Hand"]); assert.ok(h.distanceTo(contact.grips[k]) < 0.1, `${label}: ${k} hand is ${h.distanceTo(contact.grips[k])} from the bar`); assert.ok(h.x * s > 0); const e = pos(B[k + "LowerArm"]), sh = pos(B[k + "UpperArm"]); assert.ok(e.y < sh.y && e.x * s > 0.1, "elbows down"); }
  assert.ok(pos(B.head).y > pos(B.hips).y + 0.3 && pos(B.head).z < pos(B.hips).z - 0.2, "leaning forward, head up");
}
test("the templates load without a complaint and keep their size", () => {
  assert.deepEqual(bike.warnings, []); assert.deepEqual(rider.warnings, []); assert.equal(bike.kind, "bike"); assert.equal(rider.kind, "rider"); assert.equal(bike.name, "Template bike"); close(bike.fit.bike, 1, 0.005); close(rider.fit.rider, 1, 0.06); assert.ok(bike.triangles > 1000 && rider.triangles > 1000);
});
test("the template bike has the shape and motion of the built-in one", async () => {
  const g = await K.build({ bike }), was = model(); const wheel = () => { const c = g.children[0]; let w; c.traverse((o) => { if (o.name === "wheel_front") w = o; }); return w; };
  for (const [a, w] of [[0, 0], [0.9, 0.4], [2.5, 7]]) {
    g.userData.pose(a, w); was.userData.pose(a, w); g.updateMatrixWorld(true); was.updateMatrixWorld(true);
    const x = new T.Box3().setFromObject(g.children[0], true), y = new T.Box3().setFromObject(was.children[0], true); near(x.min, y.min, 0.004); near(x.max, y.max, 0.004); let right; g.traverse((o) => { if (o.name === "pedal_right") right = o; });
    near(new T.Box3().setFromObject(right, true).getCenter(V()), g.userData.contact.pedal(1, a, V()), 0.002, "pedal"); near(pos(wheel()), V(0, 0.34, -0.5), 0.002);
    const tubes = [...was.userData.body.children], mine = [...g.userData.body.children[0].children]; tubes.forEach((o, i) => near(pos(mine[i]), pos(o), 0.03, `tube ${i} at ${a}`));
  }
  const at = () => V(0, 0.3, 0).applyMatrix4(wheel().matrixWorld); g.userData.pose(0, 0); g.updateMatrixWorld(true); const before = at(); g.userData.pose(0, 0.2); g.updateMatrixWorld(true); assert.ok(at().z < before.z - 0.04, "the top of the wheel goes forward");
});
test("the template rider pedals the built-in bike and the template bike", async () => { checkRide(await K.build({ rider }), "stock"); checkRide(await K.build({ bike, rider }), "both"); });
test("a rider rigged by others: other names, size, axes and an A-pose", async () => {
  const mixamo = (n) => { const m = /^(left|right)(.+)$/.exec(n); return "mixamorig:" + (m ? m[1][0].toUpperCase() + m[1].slice(1) + { UpperLeg: "UpLeg", LowerLeg: "Leg", UpperArm: "Arm", LowerArm: "ForeArm", Toes: "ToeBase" }[m[2]] || m[1] + m[2] : { chest: "Spine1" }[n] ?? n[0].toUpperCase() + n.slice(1)); };
  const other = await edit(riderFile, (j) => { delete j.scenes[0].extras; for (const n of j.nodes) if (n.name !== "body") { const s = n.name; n.name = mixamo(s).includes("undefined") ? "mixamorig:" + s[0].toUpperCase() + s.slice(1) : mixamo(s); }
    j.nodes.push({ name: "Armature", children: [...j.scenes[0].nodes], scale: [100, 100, 100], rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2] }); j.scenes[0].nodes = [j.nodes.length - 1];
    for (const [n, z] of [["LeftArm", -0.35], ["RightArm", 0.35]]) j.nodes.find((o) => o.name === "mixamorig:" + n).rotation = [0, 0, Math.sin(z), Math.cos(z)]; });
  const kit = await K.loadKit(file(other, "Tall_Guy.glb")); assert.equal(kit.kind, "rider"); assert.equal(kit.name, "Tall Guy"); assert.ok(kit.warnings.some((w) => /has been turned/.test(w)), kit.warnings.join()); close(kit.fit.rider, 0.01, 0.001); checkRide(await K.build({ rider: kit }), "mixamo");
});
test("left and right swapped, and a skeleton nobody can read", async () => {
  const swapped = await K.loadKit(file(await edit(riderFile, (j) => { for (const n of j.nodes) n.name = n.name?.replace(/^(left|right)/, (s) => (s === "left" ? "right" : "left")); }), "s.glb")); assert.ok(swapped.warnings.some((w) => /swapped/.test(w))); checkRide(await K.build({ rider: swapped }), "swapped");
  const lost = await K.loadKit(file(await edit(riderFile, (j) => { for (const n of j.nodes) if (n.name === "leftFoot") n.name = "Bone.003"; }), "l.glb")); assert.ok(lost.warnings.some((w) => /leftFoot/.test(w) && /sits still/.test(w)));
  const told = await K.loadKit([file(await edit(riderFile, (j) => { for (const n of j.nodes) if (n.name === "leftFoot") n.name = "Bone.003"; }), "l.glb"), file('{"nodes":{"leftFoot":"Bone.003"},"name":"beside"}', "l.json")]); assert.deepEqual(told.warnings, []); assert.equal(told.name, "Template rider", "what is inside the file wins"); assert.equal(told.manifest.nodes.leftFoot, "Bone.003");
});
test("bikes that break the rules still load, and say so", async () => {
  const load = async (change, name = "b.glb") => K.loadKit(file(await edit(bikeFile, change), name)), box = async (k) => { const g = await K.build({ bike: k }); g.updateMatrixWorld(true); return new T.Box3().setFromObject(g.children[0], true); }, right = (b) => { close(b.min.y, 0, 0.01); close(b.min.z, -0.84, 0.03); close(b.max.z, 0.84, 0.03); assert.ok(b.max.y > 0.9 && b.max.y < 1.1); };
  const still = await load((j) => { for (const n of j.nodes) if (/^wheel/.test(n.name)) n.name = "round"; }); assert.ok(still.warnings.some((w) => /wheel_front and wheel_rear/.test(w) && /guessed/.test(w))); right(await box(still));
  const bare = await load((j) => { delete j.scenes[0].extras; for (const n of j.nodes) n.name = "part"; }); assert.equal(bare.kind, "bike"); assert.ok(bare.warnings.some((w) => /no node called crank/.test(w))); right(await box(bare));
  const wrap = (extra) => (j) => { j.nodes.push({ name: "all", children: [...j.scenes[0].nodes], ...extra }); j.scenes[0].nodes = [j.nodes.length - 1]; };
  const back = await load(wrap({ rotation: [0, 1, 0, 0], scale: [1000, 1000, 1000] })); assert.ok(back.warnings.some((w) => /did not face \+Z/.test(w))); assert.ok(back.warnings.some((w) => /life size/.test(w))); right(await box(back));
  const fallen = await load(wrap({ rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] })); assert.ok(fallen.warnings.some((w) => /stood up/.test(w))); right(await box(fallen));
  await assert.rejects(K.build({ rider: bike }), /is a bike, not a rider/);
});
test("a rider without a skeleton is recognised by shape and sits still", async () => {
  const kit = await K.loadKit(file(await edit(riderFile, (j) => { delete j.scenes[0].extras; delete j.skins; for (const n of j.nodes) { delete n.skin; n.name = "x"; } }), "doll.glb")); assert.equal(kit.kind, "rider"); assert.ok(kit.warnings.some((w) => /no skeleton/.test(w)));
  const g = await K.build({ rider: kit }); g.updateMatrixWorld(true); const b = new T.Box3().setFromObject(g.userData.body, true); close(b.max.y - b.min.y, 1.75, 0.01); assert.ok(b.min.y > 0 && b.max.y < 2.1); g.userData.pose(1, 1);
});
test("a VRM avatar says itself which bone is which", async () => {
  for (const form of [1, 0]) { const kit = await K.loadKit(file(await edit(riderFile, (j) => { delete j.scenes[0].extras; const bones = Object.fromEntries(j.nodes.map((n, i) => [n.name, { node: i }]).filter(([n]) => n !== "body" && n)); j.nodes.forEach((n, i) => { n.name = "n" + i; }); j.extensionsUsed = [form ? "VRMC_vrm" : "VRM"]; j.extensions = form ? { VRMC_vrm: { humanoid: { humanBones: bones } } } : { VRM: { humanoid: { humanBones: Object.entries(bones).map(([bone, b]) => ({ bone, ...b })) } } }; }), "me.vrm")); assert.deepEqual(kit.warnings, []); assert.equal(kit.kind, "rider"); checkRide(await K.build({ rider: kit }), "vrm"); }
});
test("the shelf", async () => { await K.saveKit(bike); await K.saveKit(rider); const all = await K.listKits(); assert.equal(all.length, 2); assert.ok(!("bytes" in all[0])); const g = await K.build({ bike: all.find((k) => k.kind === "bike"), rider: rider.id }); assert.ok(g.userData.bones); await K.removeKit(bike.id); assert.equal(await K.getKit(bike.id), null); assert.equal((await K.listKits()).length, 1); const plain = await K.build({ bike: bike.id }); assert.equal(plain.children.length, 2); });
