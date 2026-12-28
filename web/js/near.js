// The ground within a short walk of the rider: one height per square metre instead of one per
// four, with the road cut level into it and its tarmac drawn by the land shader. The trees and
// bushes standing on it are drawn leaf-edged instead of as the smooth crowns of the distance.
import { CROWN } from "./woodland.js";
import * as T from "../vendor/three.module.min.js";
import { U, LIT } from "./shade.js";
import { season, ORCHARD } from "./crops.js";
import { grassGeometry, grassMaterial } from "./grass.js";
import { STEP } from "./route.js";

export const HALF = 160;                                          // metres from the centre to the edge
const SNAP = 32, RES = 4, SIDE = 2 * HALF, V = SIDE + 1, PX = SIDE * RES, MAXT = 5000, MAXB = 9000;

// A spray of leaves for the exposed tips of the crown. Store lightness in
// red and coverage in alpha. Mipmaps blend the little leaves at a distance.
function leafSpray() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d");
  let seed = 907;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  ctx.translate(128,128);
  for (let i = 0; i < 12; i++) {
    ctx.save();
    ctx.rotate(i * 2.4);
    const length = 58 + 48*rnd();
    ctx.strokeStyle = "#463822"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(length,0); ctx.stroke();
    for (let j = 0; j < 15; j++) {
      const side = j%2 ? 1 : -1, l = 10 + 10*rnd();
      ctx.save();
      ctx.translate(j/15*length, 0);
      ctx.rotate(side*(.38 + rnd()));
      ctx.fillStyle = `rgb(${90+165*rnd()},0,0)`;
      ctx.beginPath(); ctx.moveTo(0,0);
      ctx.quadraticCurveTo(l*.7,-l*.65,l*1.55,0);
      ctx.quadraticCurveTo(l*.8,l*.8,0,0);
      ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }
  return new T.CanvasTexture(canvas);
}

const TREE_VS = LIT + CROWN + /* glsl */ `
in vec3 position, aLump; in float aKind; in vec4 aTree; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uLeaf; uniform float uGale;
out vec3 vW, vN, vC, vQ; out float vA, vT, vK, vGap; uniform float uGap; uniform vec2 uOrchard; out vec2 vOrchard;
void main(){ float h=aTree.w, id=fract(sin(dot(aTree.xz,vec2(12.98,78.23)))*43758.5), id2=fract(id*13.7), bush=step(h,3.5);
  float r=mix(h*(.21+.12*id)+1.1, h*.6+.3, bush), low=mix(h*(.2+.12*id2), 0., bush), yaw=id*6.28; mat2 R=mat2(cos(yaw),-sin(yaw),sin(yaw),cos(yaw));
  vec3 p=position; p.xz=R*p.xz;
  bool spray=aKind>2.5, leaf=spray || (aKind>.5 && aKind<1.5);
  if(leaf){
    p.xz*=vec2(.82+.35*id2,.87+.28*id);
    p.y+=.17*sin(p.x*5.+id*11.)*cos(p.z*5.+id2*15.);
  }
  vOrchard=aForm==6. ? uOrchard : vec2(0.);
  vGap=aForm==2. ? .1 : uGap;
  if(aKind>.5) crown(p,low,h);
  else if(aForm==2.) low=h*.09;
  vec3 c=spray?vec3(0.):aLump; c.xz=R*c.xz; vec3 q, n;
  if(aKind<.5){ float rad=(.08+h*.011)*(1.-.5*p.y)*(1.+.9*exp(-p.y*20.)); q=vec3(p.x*rad,p.y*(low+(h-low)*.55)-.3,p.z*rad); n=vec3(p.x,.08,p.z); }
  else { q=vec3(p.x*r,low+(h-low)*(.5+.5*p.y),p.z*r); vec3 d=p-c*.45; n=!leaf?vec3(d.x,.4,d.z):vec3(d.x,d.y*.75+.22,d.z); }
  q.xz+=vec2(id-.5,id2-.5)*q.y*.16;
  vQ=q+id*91.; float sway=uGale*q.y*q.y/max(h,1.)*.011*(1.+sin(uTime*(2.1+id)+aTree.x*.13)); q.x+=sway; q.z+=sway*.4;
  vK=aKind; vN=n; vA=leaf?(.34+.66*smoothstep(-.85,.95,p.y))*(.55+.45*smoothstep(.15,.95,length(p))):.55;
  vC=leaf?foliage(uLeaf)*(.74+.56*id)*mix(vec3(1.),vec3(1.14,1.,.78),id2):vec3(.085,.07,.055)*(.8+.5*id2);
  vec4 w=vec4(q+aTree.xyz,1.); vW=w.xyz; vT=sunThrough(aTree.xyz+vec3(0.,h,0.)); vec4 eye=viewMatrix*w;
  if(spray){
    float angle=aLump.z+yaw;
    float size=min(1.75,r*.46)*(1.-smoothstep(52.,105.,distance(w.xz,uContact.xy)));
    eye.xy+=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*aLump.xy*size;
    vQ=vec3(aLump.xy+.5,fract(id+aLump.z));
  }
  gl_Position=projectionMatrix*eye; }`;
// Use the same wind and crown outline in the sun pass, including gaps in winter.
const SPRAY = /* glsl */ `
uniform sampler2D uSpray;
float sprayLight(vec3 q, float gap){
  vec4 s=texture(uSpray,q.xy);
  if(s.a<.36 || q.z<smoothstep(.13,.8,gap)) discard;
  return s.r;
}`;
const DEPTH_FS = /* glsl */ `
precision highp float;
${T.ShaderChunk.packing}
in vec3 vQ; in float vK, vGap;
uniform sampler2D uNoise;
out vec4 o;
${SPRAY}
void main(){
  if(vK>2.5) sprayLight(vQ,vGap);
  if(vK>.5 && vK<1.5 && texture(uNoise,vQ.xz*.54+vQ.y*.18).g>.70-vGap*.64) discard;
  o=packDepthToRGBA(gl_FragCoord.z);
}`;
const TREE_FS = LIT + /* glsl */ `
in vec3 vW, vN, vC, vQ; in float vA, vT, vK, vGap; in vec2 vOrchard; out vec4 o; uniform vec3 cameraPosition;
${SPRAY}
void main(){ vec3 n=normalize(vN), v=normalize(cameraPosition-vW), c=vC; float tr=0.;
  if(vK>2.5){
    float shade=sprayLight(vQ,vGap);
    if(vOrchard.x>0. || vOrchard.y>0.){
      float dots=1.-smoothstep(.09,.19,length(fract(vQ.xy*7.+vQ.z)-.5));
      c=mix(c,vec3(1.,.69,.72),vOrchard.x*(.16+.84*dots));
      c=mix(c,vec3(.68,.046,.008),vOrchard.y*dots);
    }
    n=normalize(n+vec3(shade-.5,.17,vQ.z-.5));
    c*=.33+1.34*shade;
    tr=pow(max(dot(-v,uSun),0.),3.)*.56*vT;
    c=mix(c,vec3(.74,.8,.9),uSnow*.85*smoothstep(.15,.85,n.y));
  } else if(vK>.5&&vK<1.5){
    vec3 w=abs(n)+.15; w/=w.x+w.y+w.z;
    float a=texture(uNoise,vQ.xz*.2).g, b=texture(uNoise,vQ.xy*.2+.31).g, e=texture(uNoise,vQ.zy*.2+.67).g, m=a*w.y+b*w.z+e*w.x;
    float fine=texture(uNoise,vQ.xz*.83).g*w.y+texture(uNoise,vQ.xy*.83+.31).g*w.z+texture(uNoise,vQ.zy*.83+.67).g*w.x;
    float facing=abs(dot(n,v));
    vec3 fleck=texture(uNoise,vQ.xz*.34+vQ.y*vec2(.27,-.21)).gba;
    float leaves=m*.46+fine*.24+fleck.r*.3;
    if(leaves>.655-.17*(1.-facing)) discard;
    if(facing<.16+.5*m || m>1.-vGap || fine>1.02-vGap*.9) discard;                 // ragged edges and gaps: leaves, not a balloon
    c*=.41+.38*fine+.72*fleck.r+.46*(fleck.b-.5); n=normalize(n+(vec3(a,fine,e)-.5)*1.3); tr=pow(max(dot(-v,uSun),0.),3.)*.5*vT;
    c=mix(c,vec3(.74,.8,.9),uSnow*.85*smoothstep(.15,.85,n.y));
  } else {
    vec2 bark=vec2(vQ.x+vQ.z,vQ.y*.11);
    c*=.52+.52*texture(uNoise,bark*1.7).g+.35*texture(uNoise,bark*.46).g;
  }
  o=vec4(light(c,n,.3+.7*vA,vA,vT)+c*uSunCol*tr*vA,1.); }`;

/** Unit shapes: a crown of overlapping lumps, a trunk and a few boughs. */
function shape(lumps, boughs) {
  const pos = [], lump = [], kind = [], ico = new T.IcosahedronGeometry(1, 1).attributes.position.array;
  // Reuse vertices within each lobe. Only exposed vertices need leaf tips.
  const indices = [];
  for (const [cx, cy, cz, r] of lumps) {
    const vertices = new Map();
    for (let i = 0; i < ico.length; i += 3) {
      const key = ico.subarray(i,i+3).join();
      if (vertices.has(key)) { indices.push(vertices.get(key)); continue; }
      const k = r * (1 + 0.14 * Math.sin(ico[i] * 5.1 + ico[i + 1] * 3.3 + cx * 9) + 0.1 * Math.sin(ico[i + 2] * 6.7 - ico[i + 1] * 4.1 + cz * 7));
      const x = cx+ico[i]*k, y = cy+ico[i+1]*k*.86, z = cz+ico[i+2]*k;
      vertices.set(key,kind.length); indices.push(kind.length);
      pos.push(x,y,z); lump.push(cx,cy,cz); kind.push(1);
    }
  }
  const count = kind.length;
  for (let j = 0; j < count; j++) {
    const x = pos[3*j], y = pos[3*j+1], z = pos[3*j+2];
    if (lumps.some(([a,b,c,r]) => Math.hypot(x-a,(y-b)/.86,z-c) < r*.87)) continue;
    const i = kind.length;
    for (const [u,v] of [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]) {
      pos.push(x,y,z); lump.push(u,v,j*2.39996); kind.push(3);
    }
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  const wood = kind.length;
  const ring = (n, f) => { for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; f(Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)); } };
  if (boughs) {
    for (let y = 0; y < 4; y++) ring(7, (ax, az, bx, bz) => { const y0 = y / 4, y1 = (y + 1) / 4; for (const [x, yy, z] of [[ax, y0, az], [bx, y1, bz], [bx, y0, bz], [ax, y0, az], [ax, y1, az], [bx, y1, bz]]) { pos.push(x, yy, z); lump.push(0, 0, 0); kind.push(0); } });
    // Fork each bough into tapering shoots so a winter canopy still has structure.
    function branch([x,y,z],[u,v,w],width) {
      ring(3,(ax,az,bx,bz) => {
        for (const [a,h,c] of [[x+width*ax,y,z+width*az],[u,v,w],[x+width*bx,y,z+width*bz]]) {
          pos.push(a,h,c); lump.push(0,y,0); kind.push(2);
        }
      });
    }
    for (const [x,y,z] of boughs) {
      const fork = [x,y,z];
      branch([0,-.72,0],[x*1.2,y+.16,z*1.2],.038);
      for (const sign of [-1,1]) {
        const dx = -sign*z*.44, dz = sign*x*.44;
        const tip = [x*1.16+dx,y+.45,z*1.16+dz];
        branch(fork,tip,.019);
        branch(tip,[tip[0]*1.12,tip[1]+.21,tip[2]*1.12],.009);
        branch(tip,[tip[0]-dx,tip[1]+.3,tip[2]-dz],.008);
      }
      branch([0,0,0],[x*.8,.78,z*.8],.027);
    }
  }
  for (let i = wood; i < kind.length; i++) indices.push(i);
  return { indices, position: new T.BufferAttribute(new Float32Array(pos), 3), lump: new T.BufferAttribute(new Float32Array(lump), 3), kind: new T.BufferAttribute(new Float32Array(kind), 1) };
}
const TREE = shape([[0, 0.02, 0, 0.74], [0.5, -0.16, 0.1, 0.5], [-0.42, -0.22, 0.36, 0.5], [-0.2, -0.12, -0.52, 0.52], [0.32, -0.02, -0.42, 0.46], [0.08, 0.5, 0.04, 0.52], [-0.3, 0.36, -0.1, 0.44], [0.28, 0.34, 0.3, 0.42], [0, -0.5, 0, 0.46]],
  [[0.5, -0.16, 0.1], [-0.42, -0.22, 0.36], [-0.2, -0.12, -0.52], [0.32, 0, -0.42]]);
const BUSH = shape([[0, -0.1, 0, 0.8], [0.42, -0.3, 0.2, 0.52], [-0.4, -0.28, -0.25, 0.55], [0.05, 0.28, -0.1, 0.55]], null);

export class Near {
  constructor(terrain, scene) {
    this.t = terrain; this.scene = scene; this.key = ""; this.meshes = new Map();
    this.px = new Uint8Array(PX * PX * 2);                         // distance from the middle of the road, and how far along it (for the dashes of a centre line)
    this.tex = new T.DataTexture(this.px, PX, PX, T.RGFormat); this.tex.magFilter = this.tex.minFilter = T.LinearFilter; this.tex.unpackAlignment = 1; this.tex.needsUpdate = true;
    terrain.road.value = this.tex;
    this.cd = new Float32Array(V * V); this.ch = new Float32Array(V * V); this.gap = { value: 0.1 };
    this.orchard = { value: new T.Vector2() };
    const mat = new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: "precision highp float;\n" + TREE_VS, fragmentShader: TREE_FS, uniforms: { ...U, uLeaf: terrain.leaf, uOrchard: this.orchard, uGale: terrain.gale, uGap: this.gap, uSpray: { value: leafSpray() } }, side: T.DoubleSide });
    const depth = new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: mat.vertexShader, fragmentShader: DEPTH_FS, uniforms: mat.uniforms, side: T.DoubleSide });
    this.plants = [[TREE, MAXT], [BUSH, MAXB]].map(([s, max]) => {
      const g = new T.InstancedBufferGeometry(); g.setIndex(s.indices); g.setAttribute("position", s.position); g.setAttribute("aLump", s.lump); g.setAttribute("aKind", s.kind);
      const data = new Float32Array(max * 4), inst = new T.InstancedBufferAttribute(data, 4); inst.setUsage(T.DynamicDrawUsage); g.setAttribute("aTree", inst); g.instanceCount = 0;
      const forms = new T.InstancedBufferAttribute(new Uint8Array(max),1);
      forms.setUsage(T.DynamicDrawUsage); g.setAttribute("aForm",forms);
      const m = new T.Mesh(g, mat); m.castShadow = true; m.customDepthMaterial = depth; m.frustumCulled = false; scene.add(m); return { g, data, inst, max, forms };
    });
  }
  clear() { for (const [t, m] of this.meshes) { this.scene.remove(m); m.geometry.dispose(); m.tufts.geometry.dispose(); m.tufts.material.dispose(); t.near = null; } this.meshes.clear(); this.key = ""; this.where = ""; this.t.hole.value.set(1, 1, 0, 0); for (const p of this.plants) p.g.instanceCount = 0; }
  /** Move the patch to the rider, and rebuild it if it moved or the ground under it changed. */
  update(E, N, route) {
    const t = this.t, cx = Math.round(E / SNAP) * SNAP, cy = Math.round(N / SNAP) * SNAP, x0 = cx - HALF, n1 = cy + HALF, hw = route.half;
    // the points of the road inside the patch
    const m = hw + 4; let known = 0;
    if (this.where !== cx + ":" + cy + ":" + route.id) {
      this.where = cx + ":" + cy + ":" + route.id; this.inside = [];
      for (let i = 0; i < route.n; i++) { const e = route.E[i] - x0, s = n1 - route.N[i]; if (e > -m && s > -m && e < SIDE + m && s < SIDE + m) this.inside.push(i); }
      // A short run-in under the chase camera, without changing route distance or timing.
      if (this.inside[0] === 0) for (let i = -24; i < 0; i++) this.inside.push(i);
    }
    for (const i of this.inside) if (i < route.ready) known++;
    const key = this.where + ":" + t.version + ":" + known;
    if (key === this.key) return false;
    this.key = key; const t0 = performance.now();

    // distance from the middle of the road, quarter of a metre to a texel; and the level to cut to
    const px = this.px, cd = this.cd, ch = this.ch, R = Math.ceil((hw + 2.4) * RES), C = Math.ceil(hw + 3.4);
    px.fill(255); cd.fill(1e9);
    for (const i of this.inside) {
      const e = (i < 0 ? route.E[0] + route.hx[0] * i * STEP : route.E[i]) - x0;
      const s = n1 - (i < 0 ? route.N[0] + route.hy[0] * i * STEP : route.N[i]), tx = e * RES, ty = s * RES, ax = Math.round(tx), ay = Math.round(ty); const phase = (((i * 0.5) % 6) / 6) * 255;
      for (let y = Math.max(0, ay - R); y <= Math.min(PX - 1, ay + R); y++) for (let x = Math.max(0, ax - R), k = y * PX + x; x <= Math.min(PX - 1, ax + R); x++, k++) {
        const d = Math.hypot(x + 0.5 - tx, y + 0.5 - ty) * (32 / RES); if (d < px[k * 2]) { px[k * 2] = d; px[k * 2 + 1] = phase; }
      }
      if (i >= route.ready || !route.ready) continue;
      const z = i < 0 ? route.z[0] + (route.z[Math.min(6, route.ready - 1)] - route.z[0]) * i / 6 : route.z[i], bx = Math.round(e), by = Math.round(s);
      for (let y = Math.max(0, by - C); y <= Math.min(V - 1, by + C); y++) for (let x = Math.max(0, bx - C), k = y * V + x; x <= Math.min(V - 1, bx + C); x++, k++) {
        const d = Math.hypot(x - e, y - s); if (d < cd[k]) { cd[k] = d; ch[k] = z; }
      }
    }
    this.tex.needsUpdate = true;

    // one mesh for each kilometre tile the patch lies over, drawn with that tile's own picture
    const stages=Array.from({length:17},(_,kind)=>season(kind,t.month));
    this.orchard.value.set(stages[ORCHARD].flower,stages[ORCHARD].ripe);
    const live = new Set(), counts = [0, 0];
    for (let j = Math.floor((cy - HALF) / 1000); j <= Math.floor((cy + HALF - 1) / 1000); j++) for (let i = Math.floor(x0 / 1000); i <= Math.floor((cx + HALF - 1) / 1000); i++) {
      const tile = t.tiles.get("0:" + i + ":" + j); if (!tile?.fine) continue;
      const ax = Math.max(0, x0 - tile.e), bx = Math.min(1000, cx + HALF - tile.e), az = Math.max(0, tile.n + 1000 - n1), bz = Math.min(1000, tile.n + 1000 - (cy - HALF)), nx = bx - ax, nz = bz - az;
      if (nx < 1 || nz < 1) continue;
      const w = nx + 1, pos = new Float32Array(w * (nz + 1) * 3), nor = new Float32Array(w * (nz + 1) * 3), idx = new Uint32Array(nx * nz * 6), f = tile.fine, lo = tile.fineLo, ox = tile.e - x0, oz = n1 - tile.n - 1000;
      let p = 0, low = 1e9, high = -1e9;
      for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) {
        let h = lo + f[z * 1001 + x] / 100; const k = (z + oz) * V + x + ox, d = cd[k];
        if (d < hw + 3.2) { const u = Math.min(1, Math.max(0, (d - hw - 0.45) / 2.75)), q = 1 - u * u * (3 - 2 * u); h += (ch[k] - 0.03 - h) * q; }
        pos[p++] = x; pos[p++] = h; pos[p++] = z; if (h < low) low = h; if (h > high) high = h;
      }
      for (let z = 0, v = 0; z <= nz; z++) for (let x = 0; x <= nx; x++, v++) {
        const l = pos[(v - (x > 0 ? 1 : 0)) * 3 + 1], r = pos[(v + (x < nx ? 1 : 0)) * 3 + 1], u = pos[(v - (z > 0 ? w : 0)) * 3 + 1], dn = pos[(v + (z < nz ? w : 0)) * 3 + 1];
        const sx = (l - r) / (x > 0 && x < nx ? 2 : 1), sz = (u - dn) / (z > 0 && z < nz ? 2 : 1), q = 1 / Math.hypot(sx, 1, sz); nor[v * 3] = sx * q; nor[v * 3 + 1] = q; nor[v * 3 + 2] = sz * q;
      }
      p = 0;
      for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const a = z * w + x, b = a + w; idx[p++] = a; idx[p++] = b; idx[p++] = a + 1; idx[p++] = a + 1; idx[p++] = b; idx[p++] = b + 1; }
      // a skirt hanging from the edge hides the step down to the coarser ground beyond
      const rim = []; for (let x = 0; x < nx; x++) rim.push(x); for (let z = 0; z < nz; z++) rim.push(z * w + nx); for (let x = nx; x > 0; x--) rim.push(nz * w + x); for (let z = nz; z > 0; z--) rim.push(z * w);
      const n0 = w * (nz + 1), P2 = new Float32Array((n0 + rim.length) * 3), N2 = new Float32Array((n0 + rim.length) * 3), I2 = new Uint32Array(idx.length + rim.length * 12); P2.set(pos); N2.set(nor); I2.set(idx); p = idx.length;
      rim.forEach((v, k) => { const o = (n0 + k) * 3; P2[o] = pos[v * 3]; P2[o + 1] = pos[v * 3 + 1] - 6; P2[o + 2] = pos[v * 3 + 2]; N2[o] = nor[v * 3]; N2[o + 1] = nor[v * 3 + 1]; N2[o + 2] = nor[v * 3 + 2];
        const v2 = rim[(k + 1) % rim.length], a = n0 + k, b = n0 + ((k + 1) % rim.length); I2[p++] = v; I2[p++] = v2; I2[p++] = a; I2[p++] = v2; I2[p++] = b; I2[p++] = a; I2[p++] = v; I2[p++] = a; I2[p++] = v2; I2[p++] = v2; I2[p++] = a; I2[p++] = b; });
      const g = new T.BufferGeometry(); g.setIndex(new T.BufferAttribute(I2, 1)); g.setAttribute("position", new T.BufferAttribute(P2, 3)); g.setAttribute("normal", new T.BufferAttribute(N2, 3));
      g.boundingSphere = new T.Sphere(new T.Vector3((ax + bx) / 2, (low + high) / 2, (az + bz) / 2), Math.hypot(nx, nz, high - low) / 2 + 2);
      let mesh = this.meshes.get(tile);
      if (mesh) { mesh.geometry.dispose(); mesh.geometry = g; } else { mesh = new T.Mesh(g, tile.nearMat); mesh.position.set(tile.x, 0, tile.z); mesh.updateMatrixWorld(); this.scene.add(mesh); this.meshes.set(tile, mesh); tile.near = mesh; }
      const turf = grassGeometry(pos, nx, nz, ax + ox, az + oz, cd, V, hw, tile.crops, stages);
      if (mesh.tufts) { mesh.tufts.geometry.dispose(); mesh.tufts.geometry = turf; }
      else {
        mesh.tufts = new T.Mesh(turf, grassMaterial(tile.nearMat, t.gale));
        mesh.tufts.frustumCulled = false;
        mesh.add(mesh.tufts);
      }
      live.add(tile);
      // the trees and bushes of this tile that stand in the patch; none may stand on the road
      const td = tile.treeData;
      if (td) for (let q = 0; q < td.length; q += 4) {
        let x = td[q], z = td[q + 2]; const h = td[q + 3]; if (x <= ax + 1 || x >= bx - 1 || z <= az + 1 || z >= bz - 1) continue;
        const d = route.dist(tile.e + x, tile.n + 1000 - z), clear = hw + (h < 3.5 ? 0.5 + h * 0.6 : 0.9);
        if (d < clear) { if (h < 3.5 || d < 0.3) continue; const k = route.hit, ux = (tile.e + x - route.E[k]) / d, uy = (tile.n + 1000 - z - route.N[k]) / d; x += ux * (clear - d); z -= uy * (clear - d); }
        const which = h < 3.5 ? 1 : 0, pl = this.plants[which]; if (counts[which] >= pl.max) continue;
        pl.forms.array[counts[which]] = tile.forms[q/4];
        const o = counts[which]++ * 4; pl.data[o] = x + tile.x; pl.data[o + 1] = td[q + 1]; pl.data[o + 2] = z + tile.z; pl.data[o + 3] = h;
      }
    }
    this.plants.forEach((pl, i) => { pl.g.instanceCount = counts[i]; pl.forms.needsUpdate = true; pl.inst.clearUpdateRanges?.(); pl.inst.addUpdateRange?.(0, counts[i] * 4); pl.inst.needsUpdate = true; });
    for (const [tile, mesh] of this.meshes) if (!live.has(tile)) { this.scene.remove(mesh); mesh.geometry.dispose(); mesh.tufts.geometry.dispose(); mesh.tufts.material.dispose(); tile.near = null; this.meshes.delete(tile); }
    const sx = x0 - t.E0, sz = t.N0 - n1;
    t.hole.value.set(sx + 1, sz + 1, sx + SIDE - 1, sz + SIDE - 1); t.win.value.set(sx, sz, SIDE, hw);
    const mo = t.month ?? 6; this.gap.value = mo > 11.3 || mo < 3.6 ? 0.8 : mo < 4.6 ? 0.8 - (mo - 3.6) * 0.7 : mo > 10.3 ? 0.1 + (mo - 10.3) * 0.7 : 0.1;
    this.ms = performance.now() - t0; this.count = counts;
    return true;
  }
}
export { STEP };
