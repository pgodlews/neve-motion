// The rider: how fast a given power moves them up this road, and a bicycle and body to look at.
import * as T from "../vendor/three.module.min.js";
import { appearance, proportions } from "./appearance.js";
import { mergeGeometries } from "../vendor/addons/BufferGeometryUtils.js";

export { Rider, GEARS } from "./rider-physics.js";

const Y = new T.Vector3(0, 1, 0), tmp = new T.Vector3();
function between(m, a, b) { m.position.copy(a).add(b).multiplyScalar(0.5); m.scale.set(1, a.distanceTo(b), 1); m.quaternion.setFromUnitVectors(Y, tmp.subVectors(b, a).normalize()); return m; }
const P = (x, y, z) => new T.Vector3(x, y, z);

// Elliptical sections along a limb or torso. The fourth coordinate shifts the
// centre of a section fore/aft to curve the spine and round the shoulders.
function profile(rows, sides = 14) {
  const pos = [], idx = [];
  for (const [y, rx, rz = rx, z = 0] of rows) {
    const start = pos.length / 3;
    for (let i = 0; i < sides; i++) {
      const a = i * 2 * Math.PI / sides, u = start + i, v = start + (i + 1) % sides;
      pos.push(rx * Math.cos(a), y, z + rz * Math.sin(a));
      if (start) idx.push(u-sides, u, v-sides, v-sides, u, v);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// The riding view needs one draw per material on a rigid part. Keep the original
// hierarchy for the kit fitter and the glTF exporter, which address individual parts.
function batchRigid(root, moving = []) {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert(), groups = new Map();
  for (const child of root.children.slice()) {
    if (moving.includes(child)) continue;
    child.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const g = mesh.geometry.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
      g.deleteAttribute("uv");
      if (!groups.has(mesh.material)) groups.set(mesh.material, []);
      groups.get(mesh.material).push(g);
    });
    root.remove(child);
  }
  for (const [material, list] of groups) root.add(new T.Mesh(mergeGeometries(list), material));
}

/** A road bike and its rider, with articulated limbs. Forward is -Z, the ground is y = 0.
 *  Colours and garment choices are normalized in appearance.js. */
export function model(look = {}, { batch = false } = {}) {
  const c = appearance(look), fit = proportions(c);
  const shoulders=fit.shoulders/100, waist=fit.waist/100, hips=fit.hips/100;
  const arms=fit.arms/100, thighs=fit.thighs/100;
  const mat = (col, extra) => new T.MeshPhongMaterial({ color: col, specular: 0x0b0b0b, shininess: 16, ...extra });
  const M = { rim: mat(c.rim,{specular:0x323232,shininess:44}), trim: mat(c.trim), frame: mat(c.frame, { specular: 0x555555, shininess: 66 }), dark: mat("#21242a"), metal: mat("#979da2", { specular: 0xaaaaaa, shininess: 76 }), lens: mat("#163448", { specular: 0x999999, shininess: 62 }), tyre: mat("#101011"), jersey: mat(c.jersey), shorts: mat(c.shorts, { specular: 0x191b1e }), helmet: mat(c.helmet), skin: mat(c.skin), shoe: mat("#e9e6df") };
  const g = new T.Group(), bike = new T.Group(), body = new T.Group(); g.add(bike, body);
  const cyl = new T.CylinderGeometry(1, 1, 1, 10), ball = new T.SphereGeometry(1, 14, 10);
  const tube = (to, r, m, a, b) => { const t = new T.Mesh(cyl, m); t.scale.set(r, 1, r); const w = new T.Group(); w.add(t); between(w, a, b); to.add(w); return w; };
  const R = P(0, 0.34, 0.5), F = P(0, 0.34, -0.5), BB = P(0, 0.28, 0.08), ST = P(0, 0.82, 0.22), HT = P(0, 0.86, -0.34), HB = P(0, 0.73, -0.37), S = P(0, 0.95, 0.25), B = P(0, 0.9, -0.46);
  tube(bike, 0.018, M.frame, BB, ST); tube(bike, 0.016, M.frame, ST, HT); tube(bike, 0.021, M.frame, BB, HB); tube(bike, 0.02, M.frame, HT, HB);
  for (const x of [-0.05, 0.05]) { tube(bike, 0.01, M.frame, P(x, R.y, R.z), P(x * 0.5, BB.y, BB.z)); tube(bike, 0.008, M.frame, P(x, R.y, R.z), P(x * 0.3, ST.y - 0.04, ST.z - 0.01)); tube(bike, 0.014, M.frame, P(x, F.y, F.z), P(x * 0.4, HB.y, HB.z)); }
  tube(bike, 0.012, M.dark, ST, S); tube(bike, 0.013, M.dark, HT, B); tube(bike, 0.011, M.dark, P(-0.2, 0.9, -0.46), P(0.2, 0.9, -0.46));
  for (const x of [-0.2, 0.2]) { tube(bike, 0.011, M.dark, P(x, 0.9, -0.46), P(x, 0.905, -0.55)); tube(bike, 0.011, M.dark, P(x, 0.905, -0.55), P(x, 0.79, -0.535)); tube(bike, 0.011, M.dark, P(x, 0.79, -0.535), P(x, 0.765, -0.45)); tube(bike, 0.016, M.dark, P(x, 0.9, -0.545), P(x, 0.96, -0.575)); }
  const saddle = new T.Mesh(ball, M.dark); saddle.scale.set(.071,.021,.137); saddle.position.copy(S).add(P(0, 0.015, 0)); bike.add(saddle);
  const frame = new T.Group(); bike.add(frame);
  // The cassette is on +X. The two disc rotors turn with their hubs on
  // the opposite side, while the callipers stay on the fork and chainstay.
  const wheels = [R, F].map((at) => {
    const front=at===F, label=front ? "front" : "rear";
    const w=new T.Group(), spin=new T.Group();
    w.position.copy(at); w.add(spin); bike.add(w);
    spin.name=label+"-wheel";
    const hoop=(geometry,material,name) => {
      const mesh=new T.Mesh(geometry,material);
      mesh.name=label+"-"+name;
      mesh.rotation.y=Math.PI/2;
      spin.add(mesh);
      return mesh;
    };
    hoop(new T.TorusGeometry(.327,.0135,12,80),M.tyre,"tyre");
    hoop(new T.TorusGeometry(.317,.0058,6,80),mat("#ae8655"),"bead");
    const inner=.316-c.depth/1000;
    // Shallow alloy and deep aero profiles share the tyre's bead diameter.
    const rim=new T.Mesh(profile([[-.012,.316],[.012,.316],[.014,.309],
      [.009,inner+.006],[0,inner],[-.009,inner+.006],[-.014,.309],[-.012,.316]],80),M.rim);
    rim.rotation.z=Math.PI/2; rim.name=label+"-rim"; spin.add(rim);
    for (let i=0;i<3;i++) {
      const decal=hoop(new T.TorusGeometry(.303,.0017,4,9,.27),M.metal,"decal");
      decal.rotation.x=i*2*Math.PI/3;
      decal.position.x=.014;
      const other=decal.clone(); other.position.x=-.014; spin.add(other);
    }
    for (let i=0;i<24;i++) {
      const a=i*Math.PI/12, b=a+(i%4<2 ? .24 : -.24);
      tube(spin,.0011,M.dark,P(i%2 ? .026 : -.026, .016*Math.cos(b),.016*Math.sin(b)),
        P(0,(inner+.005)*Math.cos(a),(inner+.005)*Math.sin(a)));
    }
    tube(spin,.016,M.metal,P(-.05,0,0),P(.05,0,0));
    const radius=front ? .08 : .07, x=-.036;
    const rotor=new T.Mesh(profile([[-.001,radius],[.001,radius],[.001,radius-.013],
      [-.001,radius-.013],[-.001,radius]],64),M.metal);
    rotor.name=label+"-rotor"; rotor.rotation.z=Math.PI/2; rotor.position.x=x; spin.add(rotor);
    for (let i=0;i<6;i++) {
      const a=i*Math.PI/3;
      tube(spin,.0045,M.metal,P(x,.014*Math.cos(a),.014*Math.sin(a)),
        P(x,(radius-.011)*Math.cos(a+.23),(radius-.011)*Math.sin(a+.23)));
      for (const offset of [.13,.37,.61,.85]) {
        const y=(radius-.006)*Math.cos(a+offset),z=(radius-.006)*Math.sin(a+offset);
        tube(spin,.0021,M.dark,P(x-.0013,y,z),P(x+.0013,y,z));
      }
    }
    const angle=front ? .48 : -1.06;
    const caliper=new T.Mesh(new T.BoxGeometry(.029,.035,.062),M.dark);
    caliper.name=label+"-caliper";
    caliper.rotation.x=angle;
    caliper.position.set(x-.006,at.y+radius*Math.cos(angle),at.z+radius*Math.sin(angle));
    frame.add(caliper);
    tube(bike,.005,M.dark,caliper.position,front ? P(-.031,.69,-.38) : P(-.035,.30,.085));
    return spin;
  });
  // Drivetrain, bottle and rear light. Fixed parts belong to the frame group.
  for (const sign of [-1,1]) tube(frame,.0036,M.metal,P(.049,R.y+sign*.055,R.z),P(.049,BB.y+sign*.097,BB.z));
  for (let i=0; i<5; i++) {
    const r=.067-i*.009, cog=new T.Mesh(new T.CylinderGeometry(r,r,.004,24),M.metal);
    cog.rotation.z=Math.PI/2; cog.position.set(.034+i*.006,R.y,R.z); frame.add(cog);
  }
  tube(frame,.012,M.dark,P(.051,.34,.5),P(.051,.23,.536));
  tube(frame,.0036,M.metal,P(.051,.23,.536),P(.049,BB.y-.097,BB.z));
  const bottle = new T.Mesh(profile([[-.1,.035],[.043,.035],[.069,.022],[.09,.022]]),M.shoe);
  bottle.position.set(0,.485,.041); bottle.rotation.x=.28; frame.add(bottle);
  tube(frame,.038,M.frame,P(0,.47,.037),P(0,.514,.049));
  tube(frame,.023,M.dark,P(0,.563,.064),P(0,.584,.07));
  tube(frame,.022,mat("#c42714",{emissive:0x9a1100}),P(0,.862,.246),P(0,.898,.254));
  const crank = new T.Group(); crank.position.copy(BB); bike.add(crank);
  const ring = new T.Mesh(new T.TorusGeometry(.09,.009,6,36), M.dark); ring.rotation.y = Math.PI / 2; ring.position.x = 0.045; crank.add(ring);
  for (let i=0; i<5; i++) tube(crank,.009,M.dark,P(.045,0,0),P(.045,.09*Math.cos(i*1.257),.09*Math.sin(i*1.257)));
  for (const [x, sgn] of [[0.075, 1], [-0.075, -1]]) { tube(crank, 0.009, M.metal, P(x, 0, 0), P(x, sgn * 0.1725, 0)); const pedal = new T.Mesh(new T.BoxGeometry(0.09, 0.016, 0.07), M.dark); pedal.position.set(x + sgn * 0.045, sgn * 0.1725, 0); crank.add(pedal); crank.userData[sgn > 0 ? "right" : "left"] = pedal; }

  // Keep the 21 attachment points used by kit.js. Tailoring and equipment sit
  // beneath those joints, so they follow the same fit on an imported bicycle.
  const joint = (at, size, material, parent = body) => {
    const m = new T.Mesh(ball, material); m.position.copy(at); m.scale.copy(size); parent.add(m); return m;
  };
  const limb = (rings, material, a, b) => {
    const group = new T.Group();
    group.add(new T.Mesh(profile(rings), material)); body.add(group);
    if (a) between(group, a, b);
    return group;
  };
  const hip = P(0, .99, .2), chest = P(0, 1.34, -.2);
  const trunk = new T.Group(); body.add(trunk); between(trunk, hip, chest); trunk.scale.y = 1;
  const jersey = [
    [-.22,.137,.102],[-.18,.15,.112],[-.10,.143,.116,.009],[.02,.16,.13,.017],
    [.14,.193,.128,.022],[.22,.201,.105,.025],[.265,.156,.083,.022],[.30,.079,.068,.01],[.31,.064,.061]
  ];
  // Tailor the fabric and its decoration together. Keep the collar, saddle
  // and contact points fixed so changing build doesn't change the bike fit.
  function tailor([y,rx,rz,z]) {
    const mix=T.MathUtils.lerp, step=(a,b)=>T.MathUtils.smoothstep(y,a,b);
    const mid=mix(hips,waist,step(-.22,-.07));
    const width=mix(mix(mid,shoulders,step(-.07,.15)),1,step(.22,.30));
    const depth=mix(mix(mid,1,step(-.06,.17)),1,.24);
    return [y,rx*width,rz*depth,z];
  }
  const band = (rows, material) => trunk.add(new T.Mesh(profile(rows.map(tailor),24),material));
  // Cut stripes from the same surface as the jersey. Separate overlays
  // would disappear into the torso when a custom waist or shoulder changes.
  const stripes=c.design==="band" ? [[.08,.095,M.shorts],[.11,.14,M.trim]]
    : c.design==="hoops" ? [-.04,.025,.09].map(y=>[y,y+.035,M.trim]) : [];
  const heights=[...new Set([...jersey.map(r=>r[0]),...stripes.flatMap(([a,b])=>[a,b])])].sort((a,b)=>a-b);
  function section(y) {
    const i=jersey.findIndex(r=>r[0]>=y);
    if (jersey[i][0]===y) return jersey[i];
    const a=jersey[i-1],b=jersey[i],t=(y-a[0])/(b[0]-a[0]);
    return [y,...[1,2,3].map(j=>T.MathUtils.lerp(a[j]??0,b[j]??0,t))];
  }
  let from=heights[0];
  for (const [a,b,material] of stripes) {
    band(heights.filter(y=>y>=from && y<=a).map(section),M.jersey);
    band([section(a),section(b)],material);
    from=b;
  }
  band(heights.filter(y=>y>=from).map(section),M.jersey);
  band([[-.215,.141,.106],[-.186,.154,.116]],M.shorts);
  band([[.297,.083,.073,.01],[.324,.074,.064,.01]],M.shorts);
  // Three loaded rear pockets and a reflective seam.
  for (let i = -1; i <= 1; i++) {
    const pocket = joint(P(i*.086*waist,-.102,(.118-i*i*.018)*(.24+.76*waist)), P(.048*waist,.087,.026), M.jersey, trunk);
    pocket.rotation.y = i*.48;
    joint(P(0,.39,.91),P(.82,.055,.13),M.trim,pocket);
  }
  joint(P(0,.974,.224),P(.168*hips,.132,.156*Math.sqrt(hips)),M.shorts);
  limb([[-.54,.069],[-.12,.061],[.38,.052],[.54,.057]],M.skin,P(0,1.36,-.24),P(0,1.49,-.325));
  const head = new T.Group(); head.position.set(0,1.505,-.349); body.add(head);
  joint(P(0,0,0), P(.086,.111,.101),M.skin,head);
  joint(P(0,-.049,-.046),P(.068,.064,.061),M.skin,head);
  joint(P(0,-.022,-.098),P(.017,.026,.022),M.skin,head);
  if (c.style!=="shaved") {
    const hair=mat(c.hair);
    joint(P(0,.004,.033),P(.09,.091,.084),hair,head);
    if (c.style==="tied") {
      joint(P(0,-.024,.107),P(.042,.038,.038),hair,head);
      const tail=new T.Mesh(profile([
        [-.165,.003,.004,.32],[-.117,.019,.017,.253],[-.068,.029,.026,.18],
        [-.045,.028,.027,.14],[-.022,.019,.02,.119]
      ]),hair);
      head.add(tail);
      joint(P(0,-.032,.127),P(.031,.014,.024),M.trim,head).rotation.x=-.65;
    }
  }
  for (const side of [-1,1]) {
    joint(P(side*.084,-.01,.002),P(.014,.027,.017),M.skin,head);
    joint(P(side*.041,.006,-.087),P(.055,.029,.027),M.lens,head).rotation.y=-side*.34;
    tube(head,.005,M.dark,P(side*.087,.013,-.08),P(side*.088,.014,.026));
    for (const z of [-.054,.046]) tube(head,.0045,M.dark,P(side*.09,.049,z),P(side*.056,-.088,-.021));
  }
  const helmet = new T.Group(); helmet.position.set(0,1.576,-.345); helmet.rotation.x=-.19; body.add(helmet);
  joint(P(0,-.014,.005),P(.107,.074,.149),M.dark,helmet);
  joint(P(0,.005,0),P(.114,.078,c.shell==="aero" ? .176 : .158),M.helmet,helmet);
  if (c.shell==="aero") joint(P(0,-.01,.084),P(.101,.058,.117),M.helmet,helmet);
  // Longitudinal vents following the shell.
  for (const side of [-1,1]) {
    for (const t of c.shell==="aero" ? [1.13] : [.27,.68,1.06]) {
      const slot = joint(P(side*.105*Math.sin(t),.005+.067*Math.cos(t),.006),P(.012,.014,.079),M.dark,helmet);
      slot.rotation.z=-side*t;
    }
    joint(P(side*.054,-.003,.129),P(.017,.018,.016),M.dark,helmet);
  }
  const leg = c.legs==="long" ? M.shorts : M.skin;
  const sleeve = c.sleeves==="long" ? M.jersey : M.skin;
  const parts = { thigh: [], shin: [], knee: [], foot: [] };
  for (const side of [1, -1]) {
    // Keep the knee joint aligned while varying the upper leg.
    const taper=rows=>rows.map(([y,r])=>[y,r*T.MathUtils.lerp(thighs,1,T.MathUtils.smoothstep(y,0,.49))]);
    const thigh = limb(taper([[-.58,.06],[-.43,.086],[-.27,.089],[-.04,.081],[.19,.072],[.31,.066]]),M.shorts);
    thigh.add(new T.Mesh(profile(taper([[.235,.073],[.26,.072]])),M.jersey));
    thigh.add(new T.Mesh(profile(taper([[.29,.063],[.43,.055],[.52,.05]])),leg));
    parts.thigh.push(thigh);
    const shin = limb([[-.54,.044],[-.45,.048],[-.28,.056],[-.14,.054],[.04,.041],[.29,.031],[.52,.029]],leg);
    if (c.legs==="short") shin.add(new T.Mesh(profile([[.12,.041],[.29,.034],[.57,.035]]),M.shoe));
    if (c.legs==="short") shin.add(new T.Mesh(profile([[.15,.041],[.19,.04]]),M.dark));
    else shin.add(new T.Mesh(profile([[.37,.033],[.40,.032]]),M.trim));
    parts.shin.push(shin);
    parts.knee.push(joint(P(0,0,0),P(.053,.06,.055),leg));
    const foot = new T.Group(); body.add(foot); parts.foot.push(foot);
    joint(P(0,.005,.008),P(.046,.041,.13),M.shoe,foot);
    joint(P(0,.029,.057),P(.04,.04,.065),M.shoe,foot);
    joint(P(0,-.021,0),P(.046,.014,.132),M.dark,foot);
    for (const z of [-.036,.006]) joint(P(0,.033,z),P(.039,.009,.009),M.dark,foot);
    const sh = P(side*.175*shoulders,1.325,-.2), el = P(side*.215,1.11,-.37), hand = P(side*.2,.965,-.555);
    const arm = limb([[-.57,.062],[-.36,.07],[-.1,.061],[.15,.053],[.32,.05]],M.jersey,sh,el);
    arm.add(new T.Mesh(profile([[.19,.054],[.32,.051]]),M.shorts));
    arm.add(new T.Mesh(profile([[.27,.047],[.5,.041],[.59,.028]]),sleeve));
    const fore=limb([[-.61,.032],[-.44,.045],[-.24,.043],[.32,.027],[.5,.027]],sleeve,el,hand);
    for (const part of [arm,fore]) part.scale.x=part.scale.z=arms;
    joint(sh,P(.068*arms,.068*arms,.075*arms),M.jersey);
    joint(hand,P(.039,.047,.061),M.dark);
  }
  const THIGH = 0.43, SHIN = 0.44, hipAt = P(0, 0, 0), footAt = P(0, 0, 0), kneeAt = P(0, 0, 0);
  g.userData.pose = (crankAngle, wheelAngle) => {
    crank.rotation.x = -crankAngle; for (const w of wheels) w.rotation.x = -wheelAngle;
    [1, -1].forEach((side, i) => {
      const a = crankAngle + (side > 0 ? 0 : Math.PI), x = side * 0.11;
      hipAt.set(side * 0.09, 0.965, 0.2); footAt.set(x, BB.y + 0.1725 * Math.cos(a) + 0.055, BB.z - 0.1725 * Math.sin(a) + 0.01);
      const dy = footAt.y - hipAt.y, dz = footAt.z - hipAt.z, d = Math.min(THIGH + SHIN - 0.004, Math.hypot(dy, dz)), base = Math.atan2(dz, dy);
      const k = base + Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));                  // knee bends forward
      kneeAt.set((hipAt.x + x) / 2, hipAt.y + THIGH * Math.cos(k), hipAt.z + THIGH * Math.sin(k));
      between(parts.thigh[i], hipAt, kneeAt); between(parts.shin[i], kneeAt, footAt); parts.knee[i].position.copy(kneeAt);
      parts.foot[i].position.set(x, footAt.y - 0.012, footAt.z - 0.04); parts.foot[i].rotation.x = -0.1 + 0.15 * Math.sin(a);
      const pedal = crank.userData[side > 0 ? "right" : "left"]; pedal.rotation.x = crankAngle;
    });
  };
  if (batch) {
    batchRigid(bike, [crank, ...wheels.map((wheel) => wheel.parent)]);
    for (const wheel of wheels) batchRigid(wheel);
    batchRigid(crank, [crank.userData.right, crank.userData.left]);
    batchRigid(body, Object.values(parts).flat());
    for (const shoe of parts.foot) batchRigid(shoe);
  }
  g.userData.body = body; g.userData.pose(0.6, 0);
  return g;
}

/** Someone on foot: a hill walker with a rucksack and boots, or with `run` a runner in shoes who leans into it. */
export function walker(look = {}, { run = false } = {}) {
  const c = { jersey: "#e8b021", shorts: "#17191c", helmet: "#f1efe8", skin: "#c99a78", frame: "#c2321f", ...look };
  const mat = (col) => new T.MeshLambertMaterial({ color: col }), M = { top: mat(c.jersey), legs: mat(c.shorts), hat: mat(c.helmet), skin: mat(c.skin), boot: mat(run ? "#e9e6df" : "#3a2f27"), sack: mat(c.frame) };
  const g = new T.Group(), cyl = new T.CylinderGeometry(1, 1, 1, 10), ball = new T.SphereGeometry(1, 14, 10);
  const limb = (r, m) => { const t = new T.Mesh(cyl, m); t.scale.set(r, 1, r); const w = new T.Group(); w.add(t); g.add(w); return w; }, joint = (r, m) => { const b = new T.Mesh(ball, m); b.scale.setScalar(r); g.add(b); return b; };
  const body = new T.Group(); g.add(body);
  const trunk = new T.Mesh(profile([[.95,.16,.115],[1.11,.15,.105],[1.32,.188,.13],[1.41,.2,.113],[1.47,.152,.087],[1.49,.061,.06]]),M.top);
  body.add(trunk);
  const detail = (parent, m, x,y,z, a,b,c) => {
    const mesh = new T.Mesh(ball,m); mesh.position.set(x,y,z); mesh.scale.set(a,b,c); parent.add(mesh);
  };
  detail(body,M.skin,0,1.52,0,.055,.102,.054);
  detail(body,M.legs,0,1.63,.024,.101,.11,.091);
  detail(body,M.hat,0,1.681,-.112,.094,.009,.081);
  if (run) body.add(new T.Mesh(profile([[1.296,.189,.132],[1.33,.194,.134]]),M.hat));
  else {
    detail(body,M.legs,0,1.245,.178,.138,.186,.104);
    detail(body,M.sack,0,1.19,.247,.101,.114,.052);
    for (const x of [-.088,.088]) detail(body,M.legs,x,1.4,.122,.024,.073,.091);
  }
  const sack = new T.Mesh(new T.CapsuleGeometry(0.12, 0.22, 4, 10), M.sack); sack.position.set(0, 1.24, 0.17); sack.scale.set(1.15, 1, 0.8); if (!run) body.add(sack);
  const head = new T.Mesh(ball, M.skin); head.scale.setScalar(0.105); head.position.set(0, 1.64, -0.02); body.add(head);
  const hat = new T.Mesh(ball, M.hat); hat.scale.set(0.112, 0.075, 0.118); hat.position.set(0, 1.7, -0.01); body.add(hat);
  const hips = new T.Mesh(ball, M.legs); hips.scale.set(0.17, 0.13, 0.13); hips.position.set(0, 0.95, 0); body.add(hips);
  const L = { thigh: [], shin: [], foot: [], upper: [], fore: [], hand: [] };
  for (let i = 0; i < 2; i++) {
    const thigh = limb(.07,M.legs), shin = limb(.05,run ? M.skin : M.legs);
    thigh.children[0].geometry = profile([[-.58,1.08],[-.33,1.26],[.08,1.09],[.54,.76]]);
    shin.children[0].geometry = profile([[-.57,.92],[-.23,1.14],[.22,.74],[.54,.68]]);
    if (run) {
      thigh.add(new T.Mesh(profile([[.17,.075],[.51,.052]]),M.skin));
      shin.add(new T.Mesh(profile([[.29,.041],[.53,.04]]),M.hat));
    }
    L.thigh.push(thigh); L.shin.push(shin);
    const f = new T.Group(); g.add(f);
    detail(f,M.boot,0,.006,0,.057,.046,.133);
    detail(f,M.boot,0,.035,.055,.051,.052,.068);
    detail(f,M.legs,0,-.025,0,.057,.016,.137);
    L.foot.push(f);
    const arm = limb(.056,M.top);
    detail(arm,M.top,0,-.46,0,.063,.23,.067);
    detail(arm,M.skin,0,.48,0,.044,.17,.044);
    L.upper.push(arm); L.fore.push(limb(.038,M.skin)); L.hand.push(joint(.042,M.skin));
  }
  const TH = 0.45, SH = 0.46, hip = P(0, 0, 0), foot = P(0, 0, 0), knee = P(0, 0, 0), sh = P(0, 0, 0), el = P(0, 0, 0), ha = P(0, 0, 0);
  g.userData.pose = (stride) => {
    const bob = Math.sin(stride) ** 2 * (run ? .055 : .022);
    // Lean about the hips so shoulders and arms meet during the stride.
    body.rotation.x = run ? -.16 : -.1;
    body.position.set(0,bob+.95*(1-Math.cos(body.rotation.x)),-.95*Math.sin(body.rotation.x));
    [1, -1].forEach((side, i) => {
      const a = stride + (side > 0 ? 0 : Math.PI), sw = Math.sin(a), lift = Math.max(0, Math.cos(a)) * (run ? .31 : .13);                // the foot swings forward in the air and back on the ground
      hip.set(side * 0.1, 0.93 + bob, 0); foot.set(side * 0.1, 0.07 + lift, -sw * 0.34 + (run ? lift * .91 : 0));
      const dy = hip.y - foot.y, dz = foot.z - hip.z, d = Math.min(TH + SH - 0.004, Math.hypot(dy, dz)), base = Math.atan2(dz, dy), k = base - Math.acos((TH * TH + d * d - SH * SH) / (2 * TH * d));      // knee forward (-Z)
      knee.set(hip.x, hip.y - TH * Math.cos(k), hip.z + TH * Math.sin(k)); between(L.thigh[i], hip, knee); between(L.shin[i], knee, foot);
      L.foot[i].position.set(foot.x, foot.y - 0.03, foot.z - 0.05); L.foot[i].rotation.x = -lift * 2.2;
      sh.set(side * .18, 1.412 + bob, .46 * Math.sin(body.rotation.x));
      const swing = (run ? .62 : .38) * sw + .2, bend = swing - (run ? 1.58 : .65);
      el.set(side*.225, sh.y-.278*Math.cos(swing), sh.z+.278*Math.sin(swing));
      ha.set(side*.215, el.y-.26*Math.cos(bend), el.z+.26*Math.sin(bend));
      between(L.upper[i], sh, el); between(L.fore[i], el, ha); L.hand[i].position.copy(ha);
    });
  };
  g.userData.pose(0.7); return g;
}
