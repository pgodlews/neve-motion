import { databaseName } from "./storage.js";
// Other people's bikes and riders: reads a .glb in the format of docs/KIT_FORMAT.md, sets it up so that it can be ridden,
// and keeps it in the browser. A bike and a rider are two separate slots; an empty slot gets the built-in tubes of rider.js.
import * as T from "../vendor/three.module.min.js";
import { model } from "./rider.js";

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), addon = (name) => import(`../vendor/addons/${name}.js`);
export const LIMITS = { bytes: 25e6, triangles: 400000, many: 150000, texture: 2048 };
const HALF = 0.5, WHEEL = 0.34, CRANK = 0.1725, LEG = 0.86;                               // where the app expects the axles, how big the wheels are
const BB = V(0, 0.28, 0.08), SADDLE = V(0, 0.98, 0.25), GRIP = V(0.2, 0.965, -0.555), PEDAL_X = 0.12;       // the built-in bike's own contact points (app space: forward -Z, right +X)
const X = V(1, 0, 0), UP = V(0, 1, 0), AHEAD = V(0, 0, -1);

// ---- Names --------------------------------------------------------------------------------------
/** A node name as lower-case words: "mixamorig:LeftUpLeg" and "left_up_leg" are both ["left", "up", "leg"]. */
const words = (name) => String(name).replace(/^.*[:|]/, "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w.toLowerCase());
const PREFIX = /^(mixamorig\d*|def|j|bip\d*|c|cc|base|valvebiped|armature)$/, HELPER = /^(org|mch|vis|wgt|ctrl|ctl|control|ik|fk|pole|target|twist|roll|tweak|helper|nub|end)\d*$/;
const SIDED = [                                                   // in this order: a later part does not take a bone that an earlier one has
  ["LowerLeg", "lowerleg shin calf knee leg"], ["UpperLeg", "upperleg upleg thigh hip leg"], ["Foot", "foot ankle"], ["Toes", "toes toe toebase ball"],
  ["LowerArm", "lowerarm forearm elbow"], ["UpperArm", "upperarm uparm arm shoulder"], ["Shoulder", "shoulder clavicle collar collarbone"], ["Hand", "hand wrist"],
], MIDDLE = [["hips", "hips hip pelvis"], ["neck", "neck neck1 neck01"], ["head", "head"]];
const LIMBS = ["left", "right"].flatMap((s) => ["UpperLeg", "LowerLeg", "Foot", "UpperArm", "LowerArm", "Hand"].map((p) => s + p));

/** Finds a humanoid's bones by name: { hips: "mixamorig:Hips", leftUpperLeg: ... }. `nodes` are the manifest's own answers and win. */
export function mapBones(names, nodes = {}) {
  const all = names.map((name) => {
    let w = words(name), side = "", def = w[0] === "def"; if (w.some((x) => HELPER.test(x))) return null;
    w = w.filter((x) => !PREFIX.test(x)); if (w.length === 1) { const m = /^(left|right)(.+)$/.exec(w[0]); if (m) w = [m[1], m[2]]; }
    w = w.filter((x) => { const s = /^(left|l)$/.test(x) ? "left" : /^(right|r)$/.test(x) ? "right" : ""; if (s) side = s; return !s; });
    return { name, side, def, key: w.join("") };
  }).filter(Boolean).sort((a, b) => b.def - a.def);
  const out = {}, used = new Set(), free = (side, key) => all.find((b) => b.side === side && b.key === key && !used.has(b.name));
  const take = (part, side, keys) => { if (!out[part]) for (const k of keys) { const b = free(side, k); if (b) { out[part] = b.name; used.add(b.name); return; } } };
  for (const [part, name] of Object.entries(nodes)) if (names.includes(name)) { out[part] = name; used.add(name); }
  for (const side of ["left", "right"]) for (const [part, keys] of SIDED) take(side + part, side, keys.split(" "));
  for (const [part, keys] of MIDDLE) take(part, "", keys.split(" "));
  // the back: bones called spine and chest, in order. Rigify calls everything from the hips to the head "spine"
  const back = all.filter((b) => !b.side && !used.has(b.name) && /^(spine\d*|(upper|lower)?chest\d*|torso|abdomen|waist)$/.test(b.key)).sort((a, b) => /chest/.test(a.key) - /chest/.test(b.key) || /upper/.test(a.key) - /upper/.test(b.key) || (parseInt(a.key.replace(/\D/g, "")) || 0) - (parseInt(b.key.replace(/\D/g, "")) || 0)).map((b) => b.name);
  if (!out.hips && back.length > 2) out.hips = back.shift();
  if (!out.head && back.length > 4) { out.head = back.pop(); out.neck ??= back.splice(3)[0]; }
  ["spine", "chest", "upperChest"].forEach((k, i) => { if (back[i]) out[k] ??= back[i]; });
  return out;
}
export const missingBones = (map) => LIMBS.filter((k) => !map[k]);

const NOISE = /^(mesh|geo|geometry|node|obj|object|group|grp|assembly|assy|bike|bicycle|the|\d+)$/;
const PARTS = { wheel_front: "front wheel|f wheel", wheel_rear: "rear wheel|back wheel|r wheel", crank: "crank|crankset|crank set|arm crank|chainset", pedal_left: "left pedal|l pedal", pedal_right: "pedal right|pedal r", handlebar: "handlebar|bar handle|bar|cockpit", saddle: "saddle|seat",
  anchor_saddle: "anchor saddle|anchor seat", anchor_grip_left: "anchor grip left|anchor grip l|anchor hand left", anchor_grip_right: "anchor grip right|anchor grip r|anchor hand right" };
const sorted = (w) => w.slice().sort().join(" "), PART_OF = new Map(Object.entries(PARTS).flatMap(([part, s]) => s.split("|").map((k) => [sorted(k.split(" ")), part])));
/** Which bike part a node name means: "Wheel_Front", "front_wheel", "wheel.front.001" and "FrontWheel" are all "wheel_front"; null when it is none. */
export function bikePart(name) {
  const w = words(String(name).replace(/(front|rear|back|left|right|wheel|pedal|anchor|grip|saddle|crank)/gi, " $1 ")).filter((x) => !NOISE.test(x)).map((x) => x.replace(/(?<=[a-z]{3})s$/, "")).filter((x) => x !== "s");
  return PART_OF.get(sorted(w)) ?? null;
}
/** { wheel_front: "FrontWheel", ... } for the parts that can be found. The first of several matches wins: a parent comes before its children. */
export function mapBike(names, nodes = {}) {
  const out = {}; for (const part of Object.keys(PARTS)) if (names.includes(nodes[part])) out[part] = nodes[part];
  for (const n of names) { const p = bikePart(n); if (p && !out[p]) out[p] = n; }
  return out;
}

// ---- The manifest -------------------------------------------------------------------------------
const KINDS = ["bike", "rider", "both"], COLOURS = ["frame", "jersey", "shorts", "helmet", "skin"], TEXTS = ["name", "author", "licence"], ALL = new Set([...Object.keys(PARTS), ...["left", "right"].flatMap((s) => SIDED.map(([p]) => s + p)), "hips", "spine", "chest", "upperChest", "neck", "head"]);
/** Checks a manifest and keeps what is usable. Throws only for what would make the file mean something else. */
export function checkManifest(raw) {
  const m = { version: 1 }, warnings = [], say = (s) => warnings.push(s); if (raw == null) return { manifest: m, warnings };
  if (typeof raw !== "object" || Array.isArray(raw)) throw Error("The manifest is not a JSON object. It should look like { \"version\": 1, \"kind\": \"bike\" }.");
  if (raw.version !== undefined && raw.version !== 1) { if (+raw.version > 1) throw Error(`This file uses version ${raw.version} of the format and this app only knows version 1.`); if (+raw.version !== 1) say("The manifest's version should be the number 1."); }
  if (raw.kind !== undefined) { const k = String(raw.kind).trim().toLowerCase(); if (!KINDS.includes(k)) throw Error(`The manifest says kind "${String(raw.kind).slice(0, 30)}". It must be "bike", "rider" or "both".`); m.kind = k; }
  for (const k of TEXTS) { const v = raw[k] ?? (k === "licence" ? raw.license : undefined); if (typeof v === "string" && v.trim()) m[k] = v.trim().replace(/\s+/g, " ").slice(0, 80); else if (v != null && v !== "") say(`The manifest's ${k} is not text, so it was left out.`); }
  for (const [k, lo, hi] of [["wheelbase", 0.4, 3], ["wheelRadius", 0.1, 0.6]]) if (raw[k] != null) { if (typeof raw[k] === "number" && raw[k] >= lo && raw[k] <= hi) m[k] = raw[k]; else say(`The manifest's ${k} should be a number of metres between ${lo} and ${hi}, so it was left out.`); }
  const colours = raw.colours ?? raw.colors;
  if (colours && typeof colours === "object") for (const [k, v] of Object.entries(colours)) { if (!COLOURS.includes(k)) say(`The manifest has a colour for "${k}", which the app does not use.`); else if (/^#[0-9a-f]{6}$/i.test(v)) (m.colours ??= {})[k] = v.toLowerCase(); else say(`The manifest's colour for ${k} should look like "#c2321f", so it was left out.`); }
  if (raw.nodes && typeof raw.nodes === "object") for (const [k, v] of Object.entries(raw.nodes)) { if (!ALL.has(k)) say(`The manifest names a node for "${k}", which the app does not know.`); else if (typeof v === "string" && v) (m.nodes ??= {})[k] = v; }
  const known = new Set(["version", "kind", ...TEXTS, "license", "wheelbase", "wheelRadius", "colours", "colors", "nodes"]);
  for (const k of Object.keys(raw)) if (!known.has(k)) say(`The manifest has "${k.slice(0, 30)}", which the app does not know.`);
  return { manifest: m, warnings };
}

// ---- The file -----------------------------------------------------------------------------------
/** The JSON part of a .glb, after checking that it is one. */
export function readGlb(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), first = String.fromCharCode(...bytes.subarray(0, 200)).trimStart();
  if (bytes.length < 20 || v.getUint32(0, true) !== 0x46546c67) throw Error(first.startsWith("{") ? "This is a .gltf text file, which keeps its shapes and pictures in other files. Export it again as glTF binary (.glb), one file with everything in it." : "This is not a .glb file. Export the model as glTF binary (.glb).");
  if (v.getUint32(4, true) !== 2) throw Error("This .glb is in the old glTF 1 format. Export it again as glTF 2.0.");
  if (v.getUint32(8, true) > bytes.length) throw Error("This .glb is cut short. Download or export it again.");
  const n = v.getUint32(12, true); if (v.getUint32(16, true) !== 0x4e4f534a || 20 + n > bytes.length) throw Error("This .glb is damaged: its description cannot be found.");
  try { return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + n))); } catch { throw Error("This .glb is damaged: its description cannot be read."); }
}
const PACKED = { KHR_draco_mesh_compression: "Draco", EXT_meshopt_compression: "Meshopt", KHR_meshopt_compression: "Meshopt", KHR_texture_basisu: "Basis (KTX2) texture" };
const CAN = /^(KHR_materials_\w+|KHR_texture_transform|KHR_mesh_quantization|EXT_texture_webp|EXT_texture_avif)$/;
/** What is in the file, judged from its description alone: refuses what cannot be used, counts triangles, finds the parts. */
export function survey(json, nodes = {}) {
  const warnings = [], need = json.extensionsRequired ?? [], list = (k) => (Array.isArray(json[k]) ? json[k] : []);
  for (const e of need) if (PACKED[e]) throw Error(`This file uses ${PACKED[e]} compression, which this app cannot open. Export it again with compression turned off.`);
  const odd = need.filter((e) => !CAN.test(e)); if (odd.length) throw Error(`This file needs the glTF extension ${odd.join(", ")}, which this app does not have. Export it again as plain glTF 2.0.`);
  if (list("materials").some((m) => m.extensions?.KHR_materials_pbrSpecularGlossiness && !m.pbrMetallicRoughness)) warnings.push("Some materials use the old specular-glossiness form and will look plain. Export them as metallic-roughness.");
  if ([...list("buffers"), ...list("images")].some((b) => b.uri && !/^data:/i.test(b.uri))) throw Error("This .glb points to other files for its shapes or pictures. Export it again with everything packed into the one file.");
  const acc = list("accessors"), tris = list("meshes").map((m) => (m.primitives ?? []).reduce((s, p) => { const n = acc[p.indices ?? p.attributes?.POSITION]?.count ?? 0, mode = p.mode ?? 4; return s + (mode === 4 ? n / 3 : mode > 4 ? Math.max(0, n - 2) : 0); }, 0));
  const triangles = Math.round(list("nodes").reduce((s, n) => s + (tris[n.mesh] ?? 0), 0));
  if (!triangles) throw Error("There is no solid shape in this file: it has no triangles.");
  if (triangles > LIMITS.triangles) throw Error(`This model has ${triangles.toLocaleString("en-GB")} triangles and the limit is ${LIMITS.triangles.toLocaleString("en-GB")}. Simplify it (in Blender: the Decimate modifier) and export it again.`);
  if (triangles > LIMITS.many) warnings.push(`This model has ${triangles.toLocaleString("en-GB")} triangles. It will work, but ${LIMITS.many.toLocaleString("en-GB")} or fewer keeps phones and older computers smooth.`);
  const names = list("nodes").map((n) => n.name).filter(Boolean), joints = [...new Set(list("skins").flatMap((s) => s.joints ?? []))].map((i) => json.nodes[i]?.name).filter(Boolean);
  const bones = mapBones(joints, nodes), parts = mapBike(names.filter((n) => !joints.includes(n)), nodes);
  for (const [k, v] of Object.entries(nodes)) if (!names.includes(v)) warnings.push(`The manifest says ${k} is the node "${v}", but the file has no node of that name.`);
  const human = missingBones(bones).length <= 6, bike = !!(parts.wheel_front || parts.wheel_rear || parts.crank);
  return { triangles, bones, parts, rigged: joints.length > 0, kind: human && bike ? "both" : human ? "rider" : bike ? "bike" : null, warnings };
}

// ---- Arithmetic ---------------------------------------------------------------------------------
/** Two bones from `root` towards `target`, bending to the side of `pole`: { mid, end, side, short }. `end` is the target, or the
 *  nearest place the bones can reach, `short` metres away; `side` is the axis of the joint, square to both bones. */
export function twoBone(root, target, l1, l2, pole) {
  const dir = V().subVectors(target, root), far = dir.length(); if (far < 1e-9) dir.set(0, -1, 0); else dir.divideScalar(far);
  const d = clamp(far, Math.abs(l1 - l2) + 1e-5, l1 + l2 - 1e-5), out = V().copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (out.lengthSq() < 1e-10) out.set(dir.y, dir.z, dir.x).addScaledVector(dir, -(dir.y * dir.x + dir.z * dir.y + dir.x * dir.z)); out.normalize();
  const a = (l1 * l1 + d * d - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  return { mid: V().copy(root).addScaledVector(dir, a).addScaledVector(out, h), end: V().copy(root).addScaledVector(dir, d), side: V().crossVectors(dir, out), short: Math.abs(far - d) };
}
/** The turn that carries X to `dir` and Y to `hinge` (made square to `dir` first). */
function facing(dir, hinge) { const x = dir.clone().normalize(), y = hinge.clone().addScaledVector(x, -hinge.dot(x)).normalize(); return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, V().crossVectors(x, y))); }

/** Puts a bike with known axles on the road: rear wheel touching at z = +0.5, front at z = -0.5, level and upright whatever way it was
 *  modelled. All in app axes (forward -Z). `up` is a hint for a bike that is lying down. */
export function fitWheels({ front, rear, rFront, rRear, up = UP }) {
  const f = V().subVectors(front, rear), D = f.length(); f.divideScalar(D); const u = up.clone().addScaledVector(f, -up.dot(f)).normalize(), r = V().crossVectors(f, u);
  const stand = new T.Matrix4().makeBasis(r, u, f.clone().negate()).transpose();                                          // right, up, back become X, Y, Z
  const tilt = Math.asin(clamp((rFront - rRear) / D, -0.5, 0.5)), scale = (2 * HALF) / (D * Math.cos(tilt));                // wheels of two sizes: the bigger one's axle is higher
  const m = new T.Matrix4().makeRotationX(tilt).multiply(stand).premultiply(new T.Matrix4().makeScale(scale, scale, scale)), at = rear.clone().applyMatrix4(m);
  return { matrix: m.premultiply(new T.Matrix4().makeTranslation(-at.x, rRear * scale - at.y, HALF - at.z)), scale, turned: Math.acos(clamp(-f.z, -1, 1)), tipped: Math.acos(clamp(u.y, -1, 1)) };
}
/** The same from nothing but the size of the whole thing: its length is taken to be the wheelbase and half a wheel at each end. */
export function fitBox(box, { wheelbase = 2 * HALF, wheelRadius = WHEEL } = {}) {
  const size = box.getSize(V()), across = size.x > size.z * 1.2, m = new T.Matrix4(); if (across) m.makeRotationY(Math.PI / 2);
  const b = box.clone().applyMatrix4(m), long = b.max.z - b.min.z, scale = ((wheelbase + 2 * wheelRadius) * 2 * HALF) / wheelbase / long, c = b.getCenter(V());
  m.premultiply(new T.Matrix4().makeTranslation(-c.x, -b.min.y, -c.z)).premultiply(new T.Matrix4().makeScale(scale, scale, scale));
  return { matrix: m, scale, across, flat: size.y < Math.min(size.x, size.z), radius: (wheelRadius * 2 * HALF) / wheelbase };
}

// ---- Loading ------------------------------------------------------------------------------------
const rawName = (o) => o.userData.name ?? o.name;                  // GLTFLoader takes dots and colons out of `name`
const cache = new Map();
/** The parsed scene of a kit, with the app's kind of materials. Kept, because every build makes its own copy of it. */
function sceneOf(kit) {
  if (!cache.has(kit.id)) { cache.set(kit.id, parse(kit.bytes).catch((e) => { cache.delete(kit.id); throw e; })); if (cache.size > 8) cache.delete(cache.keys().next().value); }
  return cache.get(kit.id);
}
async function parse(bytes) {
  const { GLTFLoader } = await addon("GLTFLoader"), manager = new T.LoadingManager(); manager.setURLModifier((u) => (/^(blob|data):/.test(u) ? u : "data:,"));
  let gltf; try { gltf = await new GLTFLoader(manager).parseAsync(bytes.slice().buffer, ""); } catch (e) { throw Error(`This .glb could not be opened (${e.message}).`); }
  const scene = gltf.scene ?? gltf.scenes[0], gone = [], made = new Map(), maps = new Set(), warnings = []; if (!scene) throw Error("This .glb has no scene in it.");
  scene.traverse((o) => { if (o.isLight || o.isCamera || o.isLine || o.isPoints || o.isSprite) gone.push(o); });
  for (const o of gone) { while (o.children.length) o.parent.add(o.children[0]); o.removeFromParent(); }
  const plain = (m, vertexColours) => {
    if (made.has(m)) return made.get(m); if (m.map) maps.add(m.map);
    const soft = m.transparent && !m.map && m.opacity < 0.95;                                                                  // clear plastic; a picture with soft edges is cut out instead
    const n = new T.MeshLambertMaterial({ name: m.name, color: m.color ?? 0xffffff, map: m.map ?? null, vertexColors: vertexColours && m.vertexColors, side: m.side, flatShading: !!m.flatShading, alphaTest: m.alphaTest || (m.transparent && m.map ? 0.4 : 0), ...(soft ? { transparent: true, opacity: m.opacity } : {}) });
    made.set(m, n); return n;
  };
  scene.traverse((o) => { if (o.isMesh) { const has = !!o.geometry.attributes.color; o.material = Array.isArray(o.material) ? o.material.map((m) => plain(m, has)) : plain(o.material, has); for (const a of ["tangent", "uv2", "uv3"]) o.geometry.deleteAttribute(a); if (o.isSkinnedMesh) o.frustumCulled = false; } });
  let shrunk = 0; for (const t of maps) { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; if (shrink(t)) shrunk++; }
  if (shrunk) warnings.push(`${shrunk === 1 ? "One picture was" : shrunk + " pictures were"} larger than ${LIMITS.texture} pixels and ${shrunk === 1 ? "is" : "are"} drawn smaller.`);
  scene.updateMatrixWorld(true); return { scene, warnings };
}
function shrink(t) {
  const i = t.image, k = LIMITS.texture / Math.max(i?.width ?? 0, i?.height ?? 0); if (!i || k >= 1 || typeof document === "undefined") return false;
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(i.width * k)); c.height = Math.max(1, Math.round(i.height * k)); c.getContext("2d").drawImage(i, 0, 0, c.width, c.height); i.close?.(); t.image = c; t.needsUpdate = true; return true;
}
const hash = (bytes) => { let a = 0x811c9dc5, b = 0x9e3779b9; for (let i = 0; i < bytes.length; i++) { a = Math.imul(a ^ bytes[i], 0x01000193); b = Math.imul(b ^ bytes[i], 0x85ebca6b) ^ (b >>> 13); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };

/** A VRM avatar carries its own list of which node is which bone. */
export function vrmBones(json) {
  const h = json.extensions?.VRMC_vrm?.humanoid?.humanBones ?? json.extensions?.VRM?.humanoid?.humanBones; if (!h) return null;
  const out = {}; for (const [bone, node] of Array.isArray(h) ? h.map((b) => [b.bone, b.node]) : Object.entries(h).map(([k, b]) => [k, b?.node])) { const n = json.nodes?.[node]?.name; if (n && ALL.has(bone)) out[bone] = n; } return out;
}
/** Reads a chosen .glb, and the .json next to it if there is one. Throws an Error written for the rider when it cannot be used. */
export async function loadKit(file) {
  const files = file instanceof Blob ? [file] : [...(file ?? [])]; if (!files.length) throw Error("No file was chosen.");
  const side = files.find((f) => /\.json$/i.test(f.name ?? "")), glb = files.find((f) => f !== side && /\.(glb|vrm)$/i.test(f.name ?? "")) ?? files.find((f) => f !== side);
  if (!glb) throw Error("That is only the description (.json). Choose the .glb file together with it.");
  if (glb.size > LIMITS.bytes) throw Error(`This file is ${(glb.size / 1e6).toFixed(0)} MB and the limit is ${LIMITS.bytes / 1e6} MB. Make its pictures smaller (2048 pixels is plenty) or simplify the model.`);
  const bytes = new Uint8Array(await glb.arrayBuffer()), json = readGlb(bytes), scene = json.scenes?.[json.scene ?? 0];
  const inside = scene?.extras?.neveMotion ?? scene?.extras?.neveRide ??
    json.scenes?.[0]?.extras?.neveMotion ?? json.scenes?.[0]?.extras?.neveRide;
  let beside; if (side) { if (side.size > 1e6) throw Error("The .json file is too large to be a description of a bike or rider."); try { beside = JSON.parse(await side.text()); } catch { throw Error(`${side.name} is not valid JSON. Check it for a missing comma or quotation mark.`); } }
  const { manifest, warnings } = checkManifest(beside === undefined && inside === undefined ? null : beside && typeof beside === "object" && !Array.isArray(beside) ? { ...beside, ...inside } : inside ?? beside);
  const avatar = vrmBones(json); if (avatar) manifest.nodes = { ...avatar, ...manifest.nodes };
  const seen = survey(json, manifest.nodes); warnings.push(...seen.warnings);
  const kit = { id: "kit-" + hash(bytes) + (beside ? hash(new TextEncoder().encode(JSON.stringify(manifest))).slice(0, 5) : ""), name: manifest.name || (glb.name ?? "").replace(/\.\w+$/, "").replace(/[_\s]+/g, " ").trim().slice(0, 80) || "My kit", kind: manifest.kind ?? seen.kind, manifest, bytes, size: bytes.length, triangles: seen.triangles };
  const parsed = await sceneOf(kit); warnings.push(...parsed.warnings);
  if (!kit.kind) { const s = new T.Box3().setFromObject(parsed.scene, true).getSize(V()); kit.kind = s.y > Math.max(s.x, s.z) * 0.8 ? "rider" : "bike"; warnings.push(`Nothing in the file says what it is. From its shape it was taken for a ${kit.kind}. A manifest with "kind" settles it.`); }
  const g = await build({ bike: kit.kind === "rider" ? null : kit, rider: kit.kind === "bike" ? null : kit });              // a trial, which finds everything else worth saying
  return Object.assign(kit, { warnings: [...new Set([...warnings, ...g.userData.warnings])], notes: g.userData.notes, fit: g.userData.fit });
}

// ---- A bike to sit on: { group, saddle, grips: { right, left }, pedal(side, angle, out), pose(crank, wheel) } -------------------
const stockPedal = (side, a, out) => { const b = side > 0 ? a : a + Math.PI; return out.set(side * PEDAL_X, BB.y + CRANK * Math.cos(b), BB.z - CRANK * Math.sin(b)); };
function stockBike(look) {
  const g = model(look); g.remove(g.userData.body);
  return { group: g, saddle: SADDLE.clone(), grips: { right: GRIP.clone(), left: V(-GRIP.x, GRIP.y, GRIP.z) }, pedal: stockPedal, pose: g.userData.pose };
}
const eachPoint = (node, m, on) => { const p = V(), k = new T.Matrix4(); node.traverse((o) => { if (!o.isMesh) return; k.multiplyMatrices(m, o.matrixWorld); for (let i = 0, n = o.geometry.attributes.position.count; i < n; i++) on(o.getVertexPosition(i, p).applyMatrix4(k)); }); };
const boxOf = (node, m = new T.Matrix4()) => { const b = new T.Box3(); eachPoint(node, m, (p) => b.expandByPoint(p)); return b; };
/** Takes `node` out of the model and hangs it from a new group at `at`, without moving it. Turning the group then turns it about that point. */
function hang(root, node, at) {
  const g = new T.Group(), still = new T.Group(); g.position.copy(at); still.matrixAutoUpdate = false; still.matrix.makeTranslation(-at.x, -at.y, -at.z).multiply(node.parent.matrixWorld); still.add(node); g.add(still); root.add(g); g.updateMatrixWorld(true); return g;
}
/** The two hands' places on a handlebar: the highest part of it on each side, which is the hoods of a drop bar and the ends of a flat one. */
function hoods(node) {
  const at = { right: [], left: [] }, eye = new T.Matrix4(); eachPoint(node, eye, (p) => { const x = Math.abs(p.x); if (x > 0.13 && x < 0.42 && p.z < -0.2 && p.z > -0.85 && p.y > 0.7 && p.y < 1.4) at[p.x > 0 ? "right" : "left"].push(p.clone()); });
  if (!at.right.length || !at.left.length) return null; const mean = (a) => { const top = a.reduce((m, p) => Math.max(m, p.y), 0), near = a.filter((p) => p.y > top - 0.03); return near.reduce((s, p) => s.add(p), V()).divideScalar(near.length); };
  return { right: mean(at.right), left: mean(at.left) };
}

function ownBike(scene, kit, say, note) {
  const root = new T.Group(), fitted = new T.Group(), byName = new Map(), nodes = kit.manifest.nodes ?? {}; fitted.matrixAutoUpdate = false; fitted.matrix.makeRotationY(Math.PI); fitted.add(scene); root.add(fitted); root.updateMatrixWorld(true);
  const names = []; scene.traverse((o) => { if (o.isBone) return; const n = rawName(o); if (n) { names.push(n); if (!byName.has(n)) byName.set(n, o); } });
  const found = mapBike(names, nodes), part = Object.fromEntries(Object.entries(found).map(([k, n]) => [k, byName.get(n)]));
  // the wheels, measured in their own axes so that a turned front wheel is still round
  const measure = (node) => { const inv = node.matrixWorld.clone().invert(), b = boxOf(node, inv); if (b.isEmpty()) return null; const s = b.getSize(V()), thin = s.x <= s.y && s.x <= s.z ? 0 : s.y <= s.z ? 1 : 2, e = s.toArray(), k = Math.cbrt(Math.abs(node.matrixWorld.determinant())), r = ((e[(thin + 1) % 3] + e[(thin + 2) % 3]) / 4) * k;
    const centre = b.getCenter(V()).applyMatrix4(node.matrixWorld), own = V().setFromMatrixPosition(node.matrixWorld), axis = V().setComponent(thin, 1).transformDirection(node.matrixWorld); return { node, r, axis, own, at: own.distanceTo(centre) < r * 0.15 ? own : centre, off: own.distanceTo(centre) >= r * 0.15 }; };
  const wheel = {}; for (const k of ["front", "rear"]) { const n = part["wheel_" + k]; if (n) { wheel[k] = measure(n); if (!wheel[k]) say(`The node "${rawName(n)}" has no shape under it, so it cannot be used as the ${k} wheel.`); } }
  let fit, radius = { front: WHEEL, rear: WHEEL };
  if (wheel.front && wheel.rear && wheel.front.at.distanceTo(wheel.rear.at) > wheel.rear.r) {
    const f = wheel.front, r = wheel.rear, own = kit.manifest.wheelRadius, dir = V().subVectors(f.at, r.at).normalize(); for (const w of [f, r]) if (own && own / w.r > 0.75 && own / w.r < 1.33) w.r = own;      // a model in other units speaks for itself
    let up = V().crossVectors(r.axis, dir).normalize(); const high = boxOf(scene).getCenter(V()).sub(r.at); if (up.dot(high) < 0) up.negate(); if (!up.lengthSq() || up.y > 0.9) up = UP;
    fit = fitWheels({ front: f.at, rear: r.at, rFront: f.r, rRear: r.r, up }); radius = { front: f.r * fit.scale, rear: r.r * fit.scale };
    if (fit.tipped > 0.4) say("The bike was not standing on its wheels and has been stood up. In the format, +Y is up."); else if (fit.turned > 0.3) say("The bike did not face +Z and has been turned to face the way it rides.");
    if (fit.scale > 1.2 || fit.scale < 0.83) say(`The bike is not modelled at life size: it was made ${fit.scale > 1 ? "larger" : "smaller"}, ${fit.scale.toPrecision(3)} times, so that its wheels are 1 metre apart.`);
    if (radius.front > 0.45 || radius.front < 0.2) say(`The wheels come out ${(radius.front * 200).toFixed(0)} cm across, which is unusual for a bike. Check that the wheel nodes hold only the wheels.`);
  } else {
    fit = fitBox(boxOf(scene), kit.manifest); radius.front = radius.rear = fit.radius; const missing = ["front", "rear"].filter((k) => !wheel[k]).map((k) => "wheel_" + k);
    say(`${missing.length ? `There ${missing.length > 1 ? "are no nodes" : "is no node"} called ${missing.join(" and ")}` : "The two wheels are in the same place"}, so ${missing.length === 1 ? "only one wheel spins" : "the wheels do not spin"} and the size and place of the bike were guessed from its overall length.`);
    if (fit.across) say("The bike lies across the direction of travel and was turned to its long side. If it rides backwards, export it facing +Z."); if (fit.flat) say("The bike seems to be lying on its side. Export it with +Y up.");
  }
  fitted.matrix.premultiply(fit.matrix); root.updateMatrixWorld(true);
  note(`The bike was scaled by ${fit.scale.toFixed(3)}.`);

  // moving parts. Everything is measured before anything is hung from its pivot
  const place = (w) => (w ? { axis: w.axis.transformDirection(fit.matrix), at: w.at.applyMatrix4(fit.matrix), ...w } : null), spin = [], off = [];
  for (const k of ["front", "rear"]) { const w = place(wheel[k]); if (!w) continue; if (Math.abs(w.axis.x) < 0.9) w.axis.copy(X); else if (w.axis.x < 0) w.axis.negate(); if (w.off) off.push(rawName(w.node)); spin.push({ ...w, r: radius[k] }); }
  const pedals = {}; for (const [k, side] of [["pedal_right", 1], ["pedal_left", -1]]) if (part[k]) { const b = boxOf(part[k]); pedals[side] = { node: part[k], at: b.isEmpty() ? V().setFromMatrixPosition(part[k].matrixWorld) : b.getCenter(V()) }; }
  if (pedals[1] && pedals[-1] && pedals[1].at.x < pedals[-1].at.x) { [pedals[1], pedals[-1]] = [pedals[-1], pedals[1]]; say("The left and right pedals had each other's names. Left is the rider's own left."); }
  let hub = BB.clone(), arm = CRANK, rest = 0, crank = part.crank && !boxOf(part.crank).isEmpty() ? part.crank : null;
  if (crank) {
    const b = boxOf(crank), c = b.getCenter(V()); hub.setFromMatrixPosition(crank.matrixWorld); hub.x = 0;
    if (Math.hypot(hub.y - c.y, hub.z - c.z) > 0.09) { hub.set(0, c.y, c.z); off.push(rawName(crank)); }
    // which way the right-hand arm points when the file is at rest: from the pedal, or from the far end of whatever is on the right
    const ends = []; let far = 0; eachPoint(crank, new T.Matrix4(), (p) => { if (p.x > 0.02) { const r = Math.hypot(p.y - hub.y, p.z - hub.z); ends.push([p.clone(), r]); far = Math.max(far, r); } });
    const end = V(); for (const [p, r] of ends) if (r > far * 0.93) end.add(V(0, p.y - hub.y, p.z - hub.z)); if (end.length() > 1e-6) rest = Math.atan2(-end.z, end.y); arm = far > 0.13 ? clamp(far - 0.012, 0.14, 0.19) : CRANK;
  } else say("There is no node called crank, so the crank does not turn. The rider's feet still go round.");
  const one = pedals[1] ?? pedals[-1]; if (one) { const y = one.at.y - hub.y, z = one.at.z - hub.z, r = Math.hypot(y, z); if (r > 0.1 && r < 0.25) { arm = r; rest = Math.atan2(-z, y) + (one === pedals[1] ? 0 : Math.PI); } }
  if (off.length) say(`The origin of ${off.join(", ")} is not at its axle. The middle of the shape is used instead, which is right as long as the part is symmetrical.`);
  const across = { 1: pedals[1]?.at.x ?? PEDAL_X, [-1]: pedals[-1]?.at.x ?? -PEDAL_X }, moving = [];
  const pedal = (side, a, out) => { const b = side > 0 ? a : a + Math.PI; return out.set(clamp(Math.abs(across[side]), 0.07, 0.2) * side, hub.y + arm * Math.cos(b), hub.z - arm * Math.sin(b)); };
  const saddle = part.anchor_saddle ? V().setFromMatrixPosition(part.anchor_saddle.matrixWorld) : (() => {
    const b = part.saddle ? boxOf(part.saddle) : null; if (b && !b.isEmpty()) return V((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
    const top = V(0, 0, SADDLE.z); eachPoint(scene, new T.Matrix4(), (p) => { if (Math.abs(p.x) < 0.1 && p.z > 0.1 && p.z < 0.42 && p.y > top.y) top.y = p.y; });
    if (top.y > 0.6 && top.y < 1.3) { say("There is no anchor_saddle or saddle node, so the rider sits on the highest point where a saddle should be."); return top; } say("No saddle was found, so the rider sits where the built-in bike has one."); return SADDLE.clone();
  })();
  if (Math.abs(saddle.x) > 0.06 || saddle.y < 0.5 || saddle.y > 1.4 || saddle.z < -0.1 || saddle.z > 0.6) { say("The saddle is in an odd place, so the rider sits where the built-in bike has it. Check anchor_saddle."); saddle.copy(SADDLE); }
  let grips = part.anchor_grip_left && part.anchor_grip_right ? { right: V().setFromMatrixPosition(part.anchor_grip_right.matrixWorld), left: V().setFromMatrixPosition(part.anchor_grip_left.matrixWorld) } : null;
  if (grips && grips.right.x < grips.left.x) { grips = { right: grips.left, left: grips.right }; say("anchor_grip_left and anchor_grip_right had each other's names. Left is the rider's own left."); }
  if (!grips) { grips = (part.handlebar && hoods(part.handlebar)) || hoods(scene); if (!grips) grips = { right: GRIP.clone(), left: V(-GRIP.x, GRIP.y, GRIP.z) }; say("There are no anchor_grip_left and anchor_grip_right nodes, so the place of the hands was guessed from the shape of the handlebar."); }
  if (!pedals[1] || !pedals[-1]) note("Without pedal_left and pedal_right nodes the feet follow the ends of the crank.");

  for (const s of [1, -1]) if (pedals[s]) { const g = hang(root, pedals[s].node, pedals[s].at), from = pedals[s].at.clone(), y = from.y - hub.y, z = from.z - hub.z; moving.push((a) => { const t = -(a - rest), c = Math.cos(t), n = Math.sin(t); g.position.set(from.x, hub.y + y * c - z * n, hub.z + y * n + z * c); }); }      // goes round, stays level
  if (crank) { const g = hang(root, crank, hub); moving.push((a) => { g.rotation.x = -(a - rest); }); }
  for (const w of spin) { const g = hang(root, w.node, w.at); moving.push((a, turn) => g.quaternion.setFromAxisAngle(w.axis, (-turn * WHEEL) / w.r)); }
  return { group: root, saddle, grips, pedal, scale: fit.scale, pose: (a, turn) => { for (const f of moving) f(a, turn); } };
}

// ---- A rider to put on it: { group, pose(crank), scale } ---------------------------------------------------------------------------
const longest = (bike, hip, ankle) => { let far = 0; const f = V(); for (const side of [1, -1]) for (let i = 0; i < 72; i++) far = Math.max(far, hip(side).distanceTo(ankle(side, (i / 72) * Math.PI * 2, f))); return far; };

/** The built-in tubes, re-aimed so that they meet the contact points of another bike. */
function tubeRider(look, bike) {
  const body = model(look).userData.body, at = body.children, root = new T.Group(), a = V(), foot = V(); body.removeFromParent(); root.add(body);
  if (at.length !== 21) { body.position.copy(bike.saddle).sub(SADDLE); return { group: root, pose() {} }; }                 // rider.js has changed its tubes: just sit
  const aim = (m, p, q) => { m.position.copy(p).add(q).multiplyScalar(0.5); m.scale.y = p.distanceTo(q); m.quaternion.setFromUnitVectors(UP, a.subVectors(q, p).normalize()); };
  const [trunk, seat, neck, head, helmet] = at, side = (i) => at.slice(5 + i * 8, 13 + i * 8), hip = V(0, bike.saddle.y + 0.01, bike.saddle.z - 0.05), grip = V().addVectors(bike.grips.right, bike.grips.left).multiplyScalar(0.5); grip.x = 0;
  const back = twoBone(hip, grip, 0.522, 0.5, UP).mid, chest = back.clone().add(V(0, 0.015, 0)), moved = chest.clone().sub(V(0, 1.34, -0.2)); aim(trunk, hip, chest); trunk.scale.y = hip.distanceTo(chest) / 0.532;
  seat.position.copy(hip).add(V(0, -0.02, 0.02)); for (const m of [neck, head, helmet]) m.position.add(moved);
  const hipAt = (s) => V(s * 0.09, bike.saddle.y - 0.015, bike.saddle.z - 0.05), ankle = (s, c, out) => { bike.pedal(s, c, out); out.y += 0.055; out.z += 0.01; return out; }, k = clamp(longest(bike, hipAt, ankle) / 0.81, 0.75, 1.2);
  const legs = [1, -1].map((s, i) => {
    const [thigh, shin, knee, shoe, upper, fore, shoulder, hand] = side(i), sh = back.clone().add(V(shoulder.position.x, 0, 0)), to = s > 0 ? bike.grips.right : bike.grips.left, far = Math.max(1, sh.distanceTo(to) / 0.51);
    const el = twoBone(sh, to, 0.277 * far, 0.236 * far, V(s * 0.4, -1, 0.3)).mid; aim(upper, sh, el); aim(fore, el, to); shoulder.position.copy(sh); hand.position.copy(to);
    return { s, h: hipAt(s), thigh, shin, knee, shoe, pole: V(s * 0.05, 0, -1) };
  });
  return { group: root, pose(c) { for (const l of legs) { ankle(l.s, c, foot); const j = twoBone(l.h, foot, 0.43 * k, 0.44 * k, l.pole); aim(l.thigh, l.h, j.mid); aim(l.shin, j.mid, j.end); l.knee.position.copy(j.mid); l.shoe.position.set(j.end.x, j.end.y - 0.012, j.end.z - 0.04); l.shoe.rotation.x = -0.1 + 0.15 * Math.sin(c + (l.s > 0 ? 0 : Math.PI)); } } };
}

/** A figure without a usable skeleton: it does not move, it is only put on the saddle. */
function statue(scene, bike, note) {
  const root = new T.Group(), fitted = new T.Group(); fitted.rotation.y = Math.PI; fitted.add(scene); root.add(fitted); root.updateMatrixWorld(true);
  const b = boxOf(scene), s = b.getSize(V()), standing = s.y > 1.6 * s.z, k = (standing ? 1.75 : 1.5) / s.y, c = b.getCenter(V()); fitted.scale.setScalar(k);
  fitted.position.set(-c.x * k, standing ? bike.saddle.y - 0.47 * s.y * k - b.min.y * k : 0.12 - b.min.y * k, (standing ? bike.saddle.z - 0.05 : -0.1) - c.z * k);
  note(`The figure was scaled by ${k.toFixed(3)}.`); return { group: root, scale: k, pose() {} };
}

function ownRider(scene, kit, bike, say, note) {
  const bones = new Map(); scene.traverse((o) => { if (o.isSkinnedMesh) for (const b of o.skeleton.bones) { const n = rawName(b); if (!bones.has(n)) bones.set(n, b); } });
  const map = mapBones([...bones.keys()], kit.manifest.nodes), lost = missingBones(map);
  if (!bones.size || lost.length) { say(bones.size ? `The skeleton cannot be used because these bones were not found: ${lost.join(", ")}. The rider sits still. Use standard bone names, or name the bones in the manifest.` : "This rider has no skeleton, so it sits on the bike like a statue. Rig it with standard bone names to make it pedal."); return statue(scene, bike, note); }
  const root = new T.Group(), turn = new T.Group(); turn.add(scene); root.add(turn); root.updateMatrixWorld(true);
  const at = (o) => o.getWorldPosition(V()), mid = (p, q) => p.clone().add(q).multiplyScalar(0.5); let B = Object.fromEntries(Object.entries(map).map(([k, n]) => [k, bones.get(n)]));

  // face -Z and stand on Y, going by the skeleton and not by the file's word
  const hipsMid = () => mid(at(B.leftUpperLeg), at(B.rightUpperLeg)), up = V().subVectors(mid(at(B.leftUpperArm), at(B.rightUpperArm)), hipsMid()).normalize(); let right = V().subVectors(at(B.rightUpperLeg), at(B.leftUpperLeg)).add(V().subVectors(at(B.rightUpperArm), at(B.leftUpperArm)));
  if (B.leftToes && B.rightToes) { const toes = V().subVectors(at(B.leftToes), at(B.leftFoot)).add(V().subVectors(at(B.rightToes), at(B.rightFoot))); if (V().crossVectors(up, right).dot(toes) < 0) { B = Object.fromEntries(Object.entries(B).map(([k, b]) => [k.replace(/^(left|right)/, (s) => (s === "left" ? "right" : "left")), b])); right.negate(); say("The bones called left are on the rider's right, judging by the feet. They were swapped."); } }
  right.addScaledVector(up, -right.dot(up)).normalize(); const found = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(right, up, V().crossVectors(right, up))).invert(), plain = new T.Quaternion().setFromAxisAngle(UP, Math.PI);
  if (found.angleTo(plain) > 0.3) { turn.quaternion.copy(found); say("The rider did not stand upright facing +Z and has been turned."); } else turn.quaternion.copy(plain);
  root.updateMatrixWorld(true);

  // size: legs that are nearly straight at the bottom of the stroke, within what a grown rider has
  const len = (a, b) => at(B[a]).distanceTo(at(B[b])), raw = (len("leftUpperLeg", "leftLowerLeg") + len("leftLowerLeg", "leftFoot") + len("rightUpperLeg", "rightLowerLeg") + len("rightLowerLeg", "rightFoot")) / 2, floor = boxOf(scene).min.y, ankleY = (at(B.leftFoot).y + at(B.rightFoot).y) / 2 - floor;
  const heel = { up: V(), back: V() }, toe = B.leftToes && B.rightToes ? (at(B.leftFoot).z - at(B.leftToes).z + at(B.rightFoot).z - at(B.rightToes).z) / 2 : 0, halfHips = Math.abs(at(B.rightUpperLeg).x - at(B.leftUpperLeg).x) / 2;
  let scale = LEG / raw, ankleUp, ball; const sizes = () => { ankleUp = clamp(ankleY * scale, 0.05, 0.13); ball = toe * scale > 0.05 && toe * scale < 0.2 ? toe * scale : 0.13; };
  const pitch = (a) => -0.18 + 0.2 * Math.sin(a), hipAt = (s) => V(s * halfHips * scale, bike.saddle.y + 0.055, bike.saddle.z - 0.02);
  const ankle = (s, a, out) => { const t = pitch(s > 0 ? a : a + Math.PI), c = Math.cos(t), n = Math.sin(t); bike.pedal(s, a, out); out.y += 0.01 + ankleUp * c - ball * n; out.z += ankleUp * n + ball * c; return out; };
  for (let i = 0; i < 3; i++) { sizes(); scale = clamp(longest(bike, hipAt, ankle) / 0.965, 0.74, 0.98) / raw; } sizes();
  turn.scale.setScalar(scale); root.updateMatrixWorld(true);
  note(`The rider was scaled by ${scale.toFixed(3)}, which gives legs of ${(raw * scale).toFixed(2)} m from hip to ankle.`);

  // every bone's rest place, then the back
  const line = (o) => { const a = []; for (; o; o = o.parent) a.unshift(o); return a; }, meet = (...list) => { const l = list.map(line); let k = 0; while (l.every((a) => a[k] && a[k] === l[0][k])) k++; return l[0][k - 1]; };
  const hips = meet(B.leftUpperLeg, B.rightUpperLeg, B.leftUpperArm, B.rightUpperArm), chest = meet(B.leftUpperArm, B.rightUpperArm), rest = new Map(), keep = (b) => { if (!rest.has(b)) rest.set(b, { q: b.getWorldQuaternion(new T.Quaternion()), local: b.quaternion.clone(), pos: b.position.clone() }); return b; };
  const back = line(chest).slice(line(hips).length), neck = B.head ? line(B.head).slice(line(chest).length) : []; if (B.head && !line(B.head).includes(chest)) neck.length = 0;
  [hips, ...back, ...neck, ...Object.values(B)].forEach(keep);
  const q = new T.Quaternion(), setWorld = (b, w) => { b.parent.getWorldQuaternion(q).invert(); b.quaternion.copy(q.multiply(w)); b.updateMatrixWorld(true); }, tilt = (b, a) => setWorld(b, new T.Quaternion().setFromAxisAngle(X, a).multiply(rest.get(b).q));
  const seat = V(0, bike.saddle.y + 0.055, bike.saddle.z - 0.02), arms = ["right", "left"].map((k) => { const s = k === "right" ? 1 : -1, U = B[k + "UpperArm"], L = B[k + "LowerArm"], H = B[k + "Hand"], fingers = []; H.traverse((o) => { if (o !== H && o.isBone && !/thumb/i.test(rawName(o))) fingers.push(o); });
    const dU = V().subVectors(at(L), at(U)), dL = V().subVectors(at(H), at(L)), first = fingers.find((o) => /mid/i.test(rawName(o))) ?? fingers[0], dH = first && at(first).distanceTo(at(H)) > 0.02 ? V().subVectors(at(first), at(H)) : dL.clone(), hinge = V().crossVectors(dU.clone().normalize(), AHEAD);      // the way an elbow bends, for arms held out or hanging
    return { s, U, L, H, fingers, dU, dL, dH, hinge, l1: dU.length(), l2: dL.length(), grip: bike.grips[k], wrist: bike.grips[k].clone().add(V(0, 0.03, 0.075)) }; });
  const lean = (a) => {
    for (const b of [hips, ...back, ...neck]) b.quaternion.copy(rest.get(b).local); hips.position.copy(rest.get(hips).pos); root.updateMatrixWorld(true);
    tilt(hips, back.length ? -a * 0.5 : -a); back.forEach((b, i) => tilt(b, -a * (0.5 + (0.5 * (i + 1)) / back.length)));
    neck.forEach((b, i) => tilt(b, -a + ((a - 0.12) * (i + 1)) / neck.length));                                       // the head comes up again to see the road
    const p = at(hips).add(seat).sub(hipsMid()); hips.parent.worldToLocal(p); hips.position.copy(p); hips.updateMatrixWorld(true);
    return Math.max(...arms.map((m) => at(m.U).distanceTo(m.wrist) / (m.l1 + m.l2)));
  };
  let best = [Infinity, 0.8]; for (let a = 0.15; a < 1.45; a += 0.025) { const r = lean(a); if (r < best[0]) best = [r, a]; if (r < 0.95) break; } if (lean(best[1]) > 1.005) say("The rider's arms are too short to reach the handlebar of this bike.");
  const aim = (b, was, hingeWas, dir, hinge) => setWorld(b, facing(dir, hinge).multiply(facing(was, hingeWas).invert()).multiply(rest.get(b).q));
  for (const m of arms) {
    const from = at(m.U), j = twoBone(from, m.wrist, m.l1, m.l2, V(m.s * 0.45, -1, 0.25)), hinge = j.side.negate(), hand = V().subVectors(m.grip, m.wrist).add(V(0, 0.015, 0)).normalize();
    aim(m.U, m.dU, m.hinge, V().subVectors(j.mid, from), hinge); aim(m.L, m.dL, m.hinge, V().subVectors(j.end, j.mid), hinge); aim(m.H, m.dH, m.hinge, hand, hinge);
    const curl = V().crossVectors(hinge, hand).normalize(); for (const f of m.fingers) setWorld(f, new T.Quaternion().setFromAxisAngle(curl, 0.55).multiply(f.getWorldQuaternion(new T.Quaternion())));
  }

  // the legs move every frame. Their parents do not, so what can be worked out once is worked out here, in the group's own space
  let short = 0; const legs = ["right", "left"].map((k) => {
    const s = k === "right" ? 1 : -1, U = B[k + "UpperLeg"], L = B[k + "LowerLeg"], F = B[k + "Foot"], r = (b) => rest.get(b).q, R = (b) => b.getWorldQuaternion(new T.Quaternion());
    for (const b of [U, L, F]) b.quaternion.copy(rest.get(b).local); U.updateMatrixWorld(true);
    const joint = at(U), pU = R(U), pL = R(L), pF = R(F), l1 = joint.distanceTo(at(L)), l2 = at(L).distanceTo(at(F)), from = R(U.parent).invert(), shin = pU.clone().invert().multiply(R(L.parent)), foot = pL.clone().invert().multiply(R(F.parent));      // a twist bone may sit between two of ours
    const back = pU.clone().multiply(r(U).clone().invert()).invert(), dir = (a, b) => V().subVectors(at(b), at(a)).applyQuaternion(back), dU = dir(U, L), dL = dir(L, F), hinge = (d) => V().crossVectors(d.clone().normalize(), AHEAD);      // as they were in the rest pose
    let level = r(F).clone(); const T0 = B[k + "Toes"]; if (T0) { const d = dir(F, T0).setY(0); if (d.length() > 0.03) level.premultiply(new T.Quaternion().setFromUnitVectors(d.normalize(), AHEAD)); }
    return { s, U, L, F, joint, l1, l2, from, shin, foot, level, cU: facing(dU, hinge(dU)).invert().multiply(r(U)), cL: facing(dL, hinge(dL)).invert().multiply(r(L)), pole: V(s * 0.13, 0.1, -1) };
  });
  const to = V(), dir = V(), qU = new T.Quaternion(), qL = new T.Quaternion(), tip = new T.Quaternion();
  const pose = (a) => { for (const l of legs) {
    const j = twoBone(l.joint, ankle(l.s, a, to), l.l1, l.l2, l.pole); short = Math.max(short, j.short);
    qU.copy(facing(dir.subVectors(j.mid, l.joint), j.side)).multiply(l.cU); l.U.quaternion.copy(l.from).multiply(qU);
    qL.copy(facing(dir.subVectors(j.end, j.mid), j.side)).multiply(l.cL); l.L.quaternion.copy(qU).multiply(l.shin).invert().multiply(qL);
    tip.setFromAxisAngle(X, pitch(l.s > 0 ? a : a + Math.PI)).multiply(l.level); l.F.quaternion.copy(qL).multiply(l.foot).invert().multiply(tip);
  } };
  for (let i = 0; i < 24; i++) pose((i / 24) * Math.PI * 2); if (short > 0.01) say(`The rider's feet miss the pedals by up to ${(short * 100).toFixed(0)} cm: the saddle of this bike is too ${raw * scale > LEG ? "high" : "low"} for a person.`);
  return { group: root, pose, scale, bones: B, ankle };
}

// ---- Building -----------------------------------------------------------------------------------
async function full(kit) { if (typeof kit === "string") kit = await getKit(kit); else if (kit && !kit.bytes) kit = await getKit(kit.id); return kit ?? null; }
/** A copy of a kit's model to change freely; the shapes and pictures are shared. A file with both a bike and a rider gives the half that is asked for. */
async function copyOf(kit, half) {
  const { clone } = await addon("SkeletonUtils"), scene = clone((await sceneOf(kit)).scene), made = new Map(), gone = []; scene.position.set(0, 0, 0); scene.quaternion.identity(); scene.scale.set(1, 1, 1);
  if (kit.kind === "both") { const boned = (o) => { for (; o; o = o.parent) if (o.isBone) return true; return false; }; scene.traverse((o) => { if (half === "rider" ? o.isMesh && !o.isSkinnedMesh && !boned(o) : o.isSkinnedMesh || o.isBone) gone.push(o); }); }
  for (const o of gone) if (half === "rider") { const g = new T.Group(); g.name = o.name; g.position.copy(o.position); g.quaternion.copy(o.quaternion); g.scale.copy(o.scale); while (o.children.length) g.add(o.children[0]); o.parent?.add(g); o.removeFromParent(); } else o.removeFromParent();
  const own = (m) => { if (!made.has(m)) made.set(m, m.clone()); return made.get(m); }; scene.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material); }); return scene;
}
const rigged = async (kit) => { let yes = false; (await sceneOf(kit)).scene.traverse((o) => { yes ||= !!o.isSkinnedMesh; }); return yes; };

/** The same thing as model() in rider.js, with either half replaced: a group facing -Z on y = 0, moved by userData.pose(crank, wheel).
 *  `bike` and `rider` are kits, ids of saved kits, or null. userData also has { body, warnings, notes, fit, dispose }. */
export async function build({ bike = null, rider = null, look = {} } = {}) {
  bike = await full(bike); rider = await full(rider); if (bike?.kind === "rider") throw Error(`"${bike.name}" is a rider, not a bike.`); if (rider?.kind === "bike") throw Error(`"${rider.name}" is a bike, not a rider.`);
  const colours = { ...look, ...bike?.manifest.colours, ...rider?.manifest.colours }, warnings = [], notes = [], say = (s) => warnings.push(s), note = (s) => notes.push(s), group = new T.Group(); let sat;
  const oneShape = bike?.kind === "both" && !(await rigged(bike));                                                          // the rider is part of the bike's own mesh
  if (!bike && !rider) { const g = model(colours); Object.assign(g.userData, { warnings, notes, fit: { bike: 1, rider: 1 }, dispose() {} }); return g; }
  const under = bike ? ownBike(await copyOf(bike, oneShape ? "all" : "bike"), bike, say, note) : stockBike(colours);
  if (oneShape) { sat = { group: new T.Group(), pose() {}, scale: under.scale }; say("The rider in this file has no skeleton and cannot be told apart from the bike, so nobody pedals."); }
  else sat = rider ? ownRider(await copyOf(rider, "rider"), rider, under, say, note) : tubeRider(colours, under);
  group.add(under.group, sat.group); const pose = (crank, wheel) => { under.pose(crank, wheel); sat.pose(crank); }; pose(0.6, 0);
  Object.assign(group.userData, { pose, body: sat.group, warnings, notes, fit: { bike: under.scale ?? 1, rider: sat.scale ?? 1 }, contact: under, bones: sat.bones, ankle: sat.ankle,
    dispose() { group.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) m.dispose(); }); } });
  return group;
}

// ---- Keeping them. The database is shared with import.js, which keeps routes in it ----------------------------------------
const STORE = "kits", memory = new Map(); let opened;
const asked = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(Error("close the other tabs with this app open, then try again")); });
function database() {
  return (opened ??= (async () => {
    const name = await databaseName();
    const at = (v) => { const r = indexedDB.open(name, v); r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "id" }); }; return asked(r); };
    let db = await at(); for (let i = 0; i < 5 && !db.objectStoreNames.contains(STORE); i++) { const v = db.version + 1; db.close(); db = await at(v).catch((e) => { if (e.name === "VersionError") return at(); throw e; }); }      // another module may raise it at the same moment
    db.onversionchange = () => { db.close(); opened = null; }; return db;
  })().catch((e) => { opened = null; throw Error(`Bikes and riders cannot be stored in this browser (${e.message}). A private window may not allow it.`); }));
}
async function store(mode, act) {
  const t = (await database()).transaction(STORE, mode), done = new Promise((ok, no) => { t.oncomplete = ok; t.onabort = t.onerror = () => no(Error(t.error?.name === "QuotaExceededError" ? "There is no room left to store this. Remove a bike or rider you no longer need." : `It could not be stored (${t.error?.message}).`)); });
  const r = act(t.objectStore(STORE)); await done; return r.result;
}
const kept = typeof indexedDB !== "undefined", light = ({ bytes, ...rest }) => rest;
export async function saveKit(kit) { const d = { ...kit, saved: Date.now() }; if (kept) await store("readwrite", (s) => s.put(d)); else memory.set(d.id, structuredClone(d)); return d; }
export async function getKit(id) { return (kept ? await store("readonly", (s) => s.get(id)) : structuredClone(memory.get(id))) ?? null; }
export async function removeKit(id) { if (kept) await store("readwrite", (s) => s.delete(id)); else memory.delete(id); cache.delete(id); }
/** Newest first, without the files themselves (`bytes`); build() fetches those when it is given one of these. */
export async function listKits() { return (kept ? await store("readonly", (s) => s.getAll()) : [...memory.values()]).map(light).sort((a, b) => b.saved - a.saved); }

// ---- The two reference files ----------------------------------------------------------------------------------------------
/** The built-in bike, or a simple rigged person in a T-pose, as a .glb in this very format. */
export async function template(kind, look = {}) {
  if (kind !== "bike" && kind !== "rider") throw Error('A template is "bike" or "rider".');
  const [{ GLTFExporter }, geo] = await Promise.all([addon("GLTFExporter"), addon("BufferGeometryUtils")]), scene = new T.Scene(); scene.name = "neve-motion-" + kind;
  scene.userData.neveMotion = { version: 1, kind, name: kind === "bike" ? "Template bike" : "Template rider", author: "Névé Motion", licence: "CC0-1.0", ...(kind === "bike" ? { wheelbase: 1, wheelRadius: WHEEL } : {}) };
  if (kind === "bike") bikeTemplate(scene, look, geo); else riderTemplate(scene, look);
  scene.updateMatrixWorld(true); return new Blob([await new GLTFExporter().parseAsync(scene, { binary: true, trs: true, onlyVisible: false })], { type: "model/gltf-binary" });
}
const PAINT = { frame: "#c2321f", jersey: "#e8b021", shorts: "#17191c", helmet: "#f1efe8", skin: "#c99a78", shoe: "#e9e6df", dark: "#1b1c1e", metal: "#a9adb2", tyre: "#101011" };
const paint = (name, colour) => { const m = new T.MeshStandardMaterial({ color: colour, roughness: 0.6, metalness: 0 }); m.name = name; return m; };

function bikeTemplate(scene, look, geo) {
  const g = model({ ...PAINT, ...look }), bike = g.children[0], body = g.userData.body; g.userData.pose(0, 0); body.removeFromParent(); g.rotation.y = Math.PI; g.updateMatrixWorld(true);      // the file faces +Z
  const middle = V(), nodes = {}, mats = new Map(), name = (m) => { const c = "#" + m.color.getHexString(); return Object.keys(PAINT).find((k) => ({ ...PAINT, ...look })[k] === c) ?? c; }, add = (part, mesh) => (nodes[part] ??= []).push(mesh);
  for (const o of bike.children) {
    if (o.userData.right) { const { right, left } = o.userData; o.traverse((m) => { if (m.isMesh) add(m === right ? "pedal_right" : m === left ? "pedal_left" : "crank", m); }); nodes.crank.origin = o.getWorldPosition(V()); continue; }
    const p = o.position, isWheel = o.children[0]?.children.length > 5; let part = o.isMesh ? "saddle" : isWheel ? (p.z < 0 ? "wheel_front" : "wheel_rear") : p.z < -0.43 && p.y > 0.75 ? "handlebar" : "frame";
    o.traverse((m) => { if (m.isMesh) add(part, m); }); if (isWheel) nodes[part].origin = o.getWorldPosition(V());
  }
  for (const [part, meshes] of Object.entries(nodes)) {
    const at = meshes.origin ?? (part === "frame" ? V() : meshes[0].getWorldPosition(middle).clone()), node = new T.Group(), by = new Map(); node.name = part; node.position.copy(at); if (part === "handlebar") node.position.x = 0;
    for (const m of meshes) { const k = name(m.material); if (!mats.has(k)) mats.set(k, paint(k, m.material.color)); const s = m.geometry.clone().applyMatrix4(m.matrixWorld).translate(-node.position.x, -node.position.y, -node.position.z); s.deleteAttribute("uv"); by.set(k, [...(by.get(k) ?? []), s]); }
    for (const [k, list] of by) { const mesh = new T.Mesh(geo.mergeGeometries(list), mats.get(k)); mesh.name = `${part}_${k}_surface`; node.add(mesh); } scene.add(node);
  }
  for (const [n, p] of [["anchor_saddle", SADDLE], ["anchor_grip_right", GRIP], ["anchor_grip_left", V(-GRIP.x, GRIP.y, GRIP.z)]]) { const o = new T.Object3D(); o.name = n; o.position.set(-p.x, p.y, -p.z); scene.add(o); }
}

function riderTemplate(scene, look) {
  const c = { ...PAINT, ...look }, J = { hips: [0, 0.98, 0], spine: [0, 1.08, -0.01, "hips"], chest: [0, 1.24, -0.01, "spine"], neck: [0, 1.47, -0.01, "chest"], head: [0, 1.55, 0, "neck"] };
  for (const [k, s] of [["left", 1], ["right", -1]]) Object.assign(J, { [k + "Shoulder"]: [s * 0.04, 1.42, -0.01, "chest"], [k + "UpperArm"]: [s * 0.175, 1.42, -0.01, k + "Shoulder"], [k + "LowerArm"]: [s * 0.455, 1.42, -0.01, k + "UpperArm"], [k + "Hand"]: [s * 0.71, 1.42, -0.01, k + "LowerArm"], [k + "UpperLeg"]: [s * 0.09, 0.95, 0, "hips"], [k + "LowerLeg"]: [s * 0.09, 0.515, 0.005, k + "UpperLeg"], [k + "Foot"]: [s * 0.09, 0.09, -0.01, k + "LowerLeg"], [k + "Toes"]: [s * 0.09, 0.025, 0.125, k + "Foot"] });
  const names = Object.keys(J), bones = names.map((n) => { const b = new T.Bone(); b.name = n; return b; });
  names.forEach((n, i) => { const [x, y, z, up] = J[n], p = up ? J[up] : [0, 0, 0]; bones[i].position.set(x - p[0], y - p[1], z - p[2]); if (up) bones[names.indexOf(up)].add(bones[i]); });
  const pos = [], skinI = [], skinW = [], faces = {}, N = 16;
  /** A closed skin through rings [centre, radius along u, radius along v, { bone: weight }], which go in the direction u x v. */
  const loft = (mat, u, v, rings) => {
    const first = pos.length / 3, f = (faces[mat] ??= []), last = rings.length - 1;
    const point = (p, w) => { pos.push(...p); const e = Object.entries(w); for (let i = 0; i < 4; i++) { skinI.push(e[i] ? names.indexOf(e[i][0]) : 0); skinW.push(e[i]?.[1] ?? 0); } };
    for (const [p, a, b, w] of rings) for (let i = 0; i < N; i++) { const t = (i / N) * Math.PI * 2, x = Math.cos(t) * a, y = Math.sin(t) * b; point([0, 1, 2].map((k) => p[k] + u[k] * x + v[k] * y), w); }
    for (let r = 0; r < last; r++) for (let i = 0; i < N; i++) { const a = first + r * N + i, b = first + r * N + ((i + 1) % N); f.push(a, b, b + N, a, b + N, a + N); }
    const s = pos.length / 3; point(rings[0][0], rings[0][3]); point(rings[last][0], rings[last][3]); for (let i = 0; i < N; i++) { const j = (i + 1) % N; f.push(s, first + j, first + i, s + 1, first + last * N + i, first + last * N + j); }
  };
  const x = [1, 0, 0], y = [0, 1, 0], z = [0, 0, 1], mix = (a, b, t) => (t <= 0 ? { [a]: 1 } : t >= 1 ? { [b]: 1 } : { [a]: 1 - t, [b]: t });
  loft("shorts", z, x, [[[0, 0.86, -0.005], 0.07, 0.1, { hips: 1 }], [[0, 0.9, -0.01], 0.115, 0.165, { hips: 1 }], [[0, 0.97, -0.01], 0.118, 0.17, { hips: 1 }], [[0, 1.05, -0.005], 0.1, 0.15, mix("hips", "spine", 0.5)]]);
  loft("jersey", z, x, [[[0, 1.0, -0.005], 0.121, 0.172, mix("hips", "spine", 0.25)], [[0, 1.08, 0], 0.112, 0.156, mix("hips", "spine", 0.7)], [[0, 1.16, 0], 0.115, 0.158, mix("spine", "chest", 0.35)], [[0, 1.26, 0], 0.125, 0.17, mix("spine", "chest", 0.8)], [[0, 1.36, -0.005], 0.12, 0.178, { chest: 1 }], [[0, 1.43, -0.01], 0.088, 0.16, { chest: 1 }], [[0, 1.475, -0.01], 0.058, 0.075, mix("chest", "neck", 0.4)]]);
  loft("skin", z, x, [[[0, 1.44, -0.01], 0.05, 0.053, mix("chest", "neck", 0.4)], [[0, 1.5, -0.005], 0.05, 0.05, { neck: 1 }], [[0, 1.555, 0], 0.052, 0.05, mix("neck", "head", 0.7)]]);
  loft("skin", z, x, [[[0, 1.525, 0.03], 0.045, 0.035, { head: 1 }], [[0, 1.55, 0.02], 0.08, 0.058, { head: 1 }], [[0, 1.6, 0.012], 0.098, 0.073, { head: 1 }], [[0, 1.66, 0.005], 0.1, 0.078, { head: 1 }], [[0, 1.73, 0], 0.08, 0.065, { head: 1 }]]);
  loft("helmet", z, x, [[[0, 1.665, -0.005], 0.128, 0.094, { head: 1 }], [[0, 1.69, -0.005], 0.14, 0.1, { head: 1 }], [[0, 1.735, -0.01], 0.125, 0.09, { head: 1 }], [[0, 1.775, -0.015], 0.08, 0.055, { head: 1 }], [[0, 1.785, -0.015], 0.03, 0.02, { head: 1 }]]);
  loft("dark", y, z, [[[-0.066, 1.635, 0.082], 0.014, 0.012, { head: 1 }], [[-0.03, 1.633, 0.102], 0.022, 0.012, { head: 1 }], [[0, 1.637, 0.108], 0.014, 0.01, { head: 1 }], [[0.03, 1.633, 0.102], 0.022, 0.012, { head: 1 }], [[0.066, 1.635, 0.082], 0.014, 0.012, { head: 1 }]]);      // glasses, which show the way it faces
  for (const [k, s] of [["left", 1], ["right", -1]]) {
    const [U, L, H, T1, S1, F1, Sh] = ["UpperArm", "LowerArm", "Hand", "UpperLeg", "LowerLeg", "Foot", "Shoulder"].map((n) => k + n), a = s > 0 ? y : z, b = s > 0 ? z : y, arm = (px, r, w, flat = 1, dy = 0) => [[s * px, 1.42 + dy, -0.01], s > 0 ? r * flat : r, s > 0 ? r : r * flat, w], leg = (py, r, w, dz = 0) => [[s * 0.09, py, dz], r, r, w];
    loft("jersey", a, b, [arm(0.11, 0.06, { chest: 0.7, [Sh]: 0.3 }), arm(0.15, 0.068, { chest: 0.3, [Sh]: 0.3, [U]: 0.4 }), arm(0.2, 0.06, { [U]: 1 }), arm(0.28, 0.052, { [U]: 1 }), arm(0.35, 0.05, { [U]: 1 })]);
    loft("skin", a, b, [arm(0.33, 0.043, { [U]: 1 }), arm(0.41, 0.041, mix(U, L, 0.15)), arm(0.455, 0.04, mix(U, L, 0.5)), arm(0.5, 0.042, mix(U, L, 0.85)), arm(0.58, 0.038, { [L]: 1 }), arm(0.68, 0.028, mix(L, H, 0.2)), arm(0.73, 0.03, { [H]: 1 }, 0.8)]);
    loft("dark", a, b, [arm(0.705, 0.031, mix(L, H, 0.7)), arm(0.75, 0.042, { [H]: 1 }, 0.55), arm(0.8, 0.044, { [H]: 1 }, 0.5), arm(0.835, 0.04, { [H]: 1 }, 0.5, -0.008), arm(0.86, 0.028, { [H]: 1 }, 0.5, -0.014)]);      // gloves
    loft("shorts", x, z, [leg(0.95, 0.088, mix("hips", T1, 0.4)), leg(0.88, 0.09, mix("hips", T1, 0.8)), leg(0.8, 0.083, { [T1]: 1 }), leg(0.7, 0.073, { [T1]: 1 }), leg(0.6, 0.063, { [T1]: 1 })]);
    loft("skin", x, z, [leg(0.62, 0.057, { [T1]: 1 }), leg(0.56, 0.056, mix(T1, S1, 0.15)), leg(0.515, 0.055, mix(T1, S1, 0.5), 0.004), leg(0.47, 0.051, mix(T1, S1, 0.85)), leg(0.38, 0.054, { [S1]: 1 }, -0.012), leg(0.25, 0.042, { [S1]: 1 }, -0.012), leg(0.13, 0.032, { [S1]: 1 }, -0.01), leg(0.08, 0.034, mix(S1, F1, 0.6), -0.01)]);
    const shoe = (pz, w, h) => [[s * 0.09, h, pz], w, h, pz > 0.12 ? { [k + "Toes"]: 1 } : { [F1]: 1 }]; loft("shoe", x, y, [shoe(-0.07, 0.022, 0.03), shoe(-0.055, 0.034, 0.048), shoe(-0.01, 0.038, 0.052), shoe(0.05, 0.042, 0.042), shoe(0.12, 0.046, 0.032), shoe(0.17, 0.04, 0.026), shoe(0.195, 0.022, 0.02)]);
  }
  const g = new T.BufferGeometry(), mats = Object.keys(faces), index = []; g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("skinIndex", new T.Uint16BufferAttribute(skinI, 4)); g.setAttribute("skinWeight", new T.Float32BufferAttribute(skinW, 4));
  mats.forEach((m, i) => { g.addGroup(index.length, faces[m].length, i); for (const f of faces[m]) index.push(f); }); g.setIndex(index); g.computeVertexNormals();
  const mesh = new T.SkinnedMesh(g, mats.map((m) => paint(m, c[m]))); mesh.name = "body"; scene.add(bones[0], mesh); scene.updateMatrixWorld(true); mesh.bind(new T.Skeleton(bones), new T.Matrix4());
}
