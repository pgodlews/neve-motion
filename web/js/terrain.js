// Three nested rings of streamed tiles round the rider, and the 1 m ground heights of the nearest.
import { CROWN } from "./woodland.js";
import * as T from "../vendor/three.module.min.js";
import { U, LIT, SHADOW, srgb } from "./shade.js";
import { palette } from "./colours.js";

const SIZE = [1000, 4000, 16000], CELLS = [250, 80, 160], MASK = 64;
const TINT = [new T.Color(1.5, 0.78, 0.16), new T.Color(0.12, 1.05, 0.85), new T.Color(0.35, 0.6, 1.5)];

function mesh(cells) {                                           // grid with a skirt; heights come per tile
  const V = cells + 1, idx = [], at = (i, j) => j * V + i;
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) idx.push(at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
  const rim = [];
  for (let i = 0; i < cells; i++) rim.push([i, 0]);
  for (let j = 0; j < cells; j++) rim.push([cells, j]);
  for (let i = cells; i > 0; i--) rim.push([i, cells]);
  for (let j = cells; j > 0; j--) rim.push([0, j]);
  rim.forEach(([i, j], k) => { const [a, b] = rim[(k + 1) % rim.length], p = at(i, j), q = at(a, b), r = V * V + k, s = V * V + ((k + 1) % rim.length); idx.push(p, q, r, q, s, r); });
  return { index: new T.BufferAttribute(new Uint32Array(idx), 1), rim, V };
}
const LAND_VS = /* glsl */ `
in vec3 position, normal; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform float uSize; out vec3 vW, vNor; out vec2 vUv;
void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vNor=normal; vUv=vec2(position.x/uSize,1.-position.z/uSize); gl_Position=projectionMatrix*viewMatrix*w; }`;
const LAND_FS = LIT + SHADOW + /* glsl */ `
in vec3 vW, vNor; in vec2 vUv; out vec4 o; uniform sampler2D uAlbedo, uRelief, uMask; uniform float uChild, uSize, uStream, uClock, uBorn, uNear, uPath; uniform vec3 cameraPosition, uTint; uniform vec2 uBlock; uniform vec4 uHole, uWin; uniform sampler2D uRoad;
void main(){
  if(uChild>0.){ ivec2 c=ivec2(floor((vW.xz+uOrigin)/uChild)); if(texelFetch(uMask,c&${MASK - 1},0).r>.5) discard; }
  if(uChild<=0.&&uNear<.5&&vW.x>uHole.x&&vW.z>uHole.y&&vW.x<uHole.z&&vW.z<uHole.w) discard;
  float d=distance(vW,cameraPosition); vec4 a, r;
  if(uNear>.5){ vec2 px=vUv*1000., dx=dFdx(px), dy=dFdy(px); float lod=max(.5*log2(max(dot(dx,dx),dot(dy,dy))),1.7*(1.-smoothstep(25.,120.,d)));      // close up, the 1 m picture is blurred and detail drawn over it
    a=textureLod(uAlbedo,vUv,lod); r=textureLod(uRelief,vUv,lod); } else { a=texture(uAlbedo,vUv); r=texture(uRelief,vUv); } vec2 xz=r.rg*2.-1.; vec3 n=normalize(vec3(xz.x,sqrt(max(.04,1.-dot(xz,xz))),xz.y));
  if(uNear>.5) n=normalize(mix(n,normalize(vNor),.85));
  vec3 base=a.rgb; // The grid origin is hundreds of km away. Keep centimetre detail in local coordinates.
  vec2 g=vW.xz;
  float close=1.-smoothstep(60.,420.,d);
  if(close>0.) base*=1.+close*mix(1.,.5,uNear)*((texture(uNoise,g/23.).g-.5)*.34+(texture(uNoise,g/5.3).g-.5)*.3);
  float road=0.;
  if(uNear>.5){
    // blades and tussocks: the 1 m picture has no detail this close
    float fine=1.-smoothstep(12.,95.,d), t1=texture(uNoise,g/4.3).g, t2=texture(uNoise,g/1.3).g, t3=clamp((textureLod(uNoise,g/37.,4.6).r-.5)*3.+.5,0.,1.);
    if(r.a<.35){
      float meadow=smoothstep(.006,.044,base.g-base.b)*fine;
      base=mix(base,base*vec3(.76,.85,.52),meadow);
      base*=1.+meadow*(texture(uNoise,g/7.1).a-.5)*.66;
      base*=1.+fine*((t1-.5)*.36+(t2-.5)*.34*(1.-smoothstep(3.,34.,d))); base=mix(base,base*vec3(1.1,1.06,.8),fine*smoothstep(.55,.9,t3)*.4); base=mix(base,base*vec3(.8,1.02,.72),fine*.35); }
    vec2 ruv=(vW.xz-uWin.xy)/uWin.z; float rd=texture(uRoad,ruv).r*7.97, hw=uWin.w;
    float wob=(texture(uNoise,g/10.).g-.5)*.18+(t1-.5)*.12+(t2-.5)*.09;
    float edge=rd+wob-hw;
    road=1.-smoothstep(-.07,.11,edge);
    if(road>0.){
      vec3 grain=texture(uNoise,g/1.7).rgb;
      float grit=grain.g, chip=texture(uNoise,g/.54).g, patchy=texture(uNoise,g/26.).g;
      float coarse=texture(uNoise,g/65.).r, aggregate=texture(uNoise,g/8.).a;
      float wear=abs(rd-(hw>2.55 ? hw*.5 : 0.));
      float track=1.-smoothstep(.04,.41,abs(wear-.76+wob*.3));
      float repairs=smoothstep(.72,.78,patchy*.68+coarse*.32);
      vec3 tar=mix(vec3(.079,.078,.077),vec3(.045,.047,.050),repairs);
      tar*=.89+.13*coarse+.12*track+.1*patchy;
      tar*=1.+(grit-.5)*.14+(chip-.5)*.17+(aggregate-.5)*.72;
      float dust=smoothstep(-.49,.05,edge+(grit-.5)*.24);
      tar=mix(tar,vec3(.135,.115,.084)*(.48+1.04*aggregate),dust*.85);
      if(hw<2.1) tar=mix(tar,vec3(.066,.08,.038),smoothstep(.74,.96,coarse)*(1.-smoothstep(.03,.29,rd))*.45);
      if(uPath>.5){ vec3 st=mix(vec3(.25,.215,.17),vec3(.4,.385,.35),smoothstep(.45,.62,chip))*(.62+.76*grit)*(.84+.32*patchy);            // a walked path: trodden earth and set stones
        tar=mix(st,vec3(.2,.19,.14)*(.6+.8*t2),smoothstep(hw-.35,hw+.05,rd+wob)*.7); }
      base=mix(base,tar,road);
    }
  }
  if(uSnow>0.&&r.a<.35){ float lum=dot(base,vec3(.3,.6,.1)), s=smoothstep(1.05-uSnow*1.3,1.3-uSnow*1.1,texture(uNoise,g/310.).g*.6+texture(uNoise,g/47.).g*.4)*smoothstep(.45,.8,n.y)*mix(.42,1.,smoothstep(.03,.1,lum)); base=mix(base,vec3(.74,.79,.88)*(.82+.9*min(lum,.2)),s*.9); }
  float rain=rainAt(vW.xz), wet=smoothstep(.1,6.,rain); base*=1.-.28*wet;
  float vis=a.a, ao=min(1.,r.b*1.275);
  if(uNear>.5){
    vis=min(vis,localSun(vW));
    vec2 off=vW.xz-uContact.xy;
    float along=dot(off,uContact.zw), across=dot(off,vec2(-uContact.w,uContact.z));
    float contact=exp(-across*across*12.-along*along*2.5);
    float wheel=abs(along)-.5;
    contact+=exp(-across*across*310.-wheel*wheel*80.);
    base*=1.-.44*contact;
  }
  if(road>0.) n=normalize(mix(n,normalize(vNor)+vec3(texture(uNoise,g/1.7).g-.5,0.,texture(uNoise,g/1.7+.5).g-.5)*.13,road));
  float through=sunThrough(vW); vec3 c=light(base,n,vis,ao,through);
  if(road>0.&&wet>0.){ vec3 v=normalize(cameraPosition-vW); float f=.02+.98*pow(1.-max(dot(v,n),0.),5.); c=mix(c,uAmb*.9,f*wet*road*.7);
    vec3 h=normalize(v+uSun);
    c+=uSunCol*(wet*road*through*vis)*pow(max(dot(n,h),0.),180.)*.55; }
  if(r.a>.35){ vec3 v=normalize(cameraPosition-vW), m=normalize(vec3((texture(uNoise,g/61.+uTime*.012).g-.5)*.09,1.,(texture(uNoise,g/47.-uTime*.01).g-.5)*.09));
    float f=.03+.97*pow(1.-max(dot(v,m),0.),5.); vec3 h=normalize(v+uSun); float s=pow(max(dot(m,h),0.),260.)*9.*through;
    c=mix(c*.7,uAmb*.95,f*.85)+uSunCol*s; }
  if(uStream>0.){                                                 // stream view: tile edges, Névé blocks, and tiles as they land
    vec2 m=vUv*uSize, e=min(m,uSize-m); m.y=uSize-m.y; float w=max(1.2,d*.0024), age=uClock-uBorn, y=m.y/uSize;
    float edge=1.-smoothstep(w*.6,w*1.8,min(e.x,e.y)), block=0.;
    if(uChild<=0.){ vec2 q=fract((uBlock+m)/256.)*256.; q=min(q,256.-q); block=(1.-smoothstep(w*.25,w*.9,min(q.x,q.y)))*(1.-smoothstep(1100.,2600.,d)); }
    float sweep=age<2.2?exp(-abs(y-age/1.5)*26.)*1.6+(1.-smoothstep(.3,2.2,age))*.35:0.;
    c=mix(c,c*.62+uTint*.05,uStream)+uTint*uStream*(edge*1.1+block*.42+sweep); }
  o=vec4(c,1.);
}`;
const HOUSE_VS = LIT + /* glsl */ `
in vec2 aFacade; out vec2 vFacade; in vec3 position; in vec4 aN, aC; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; out vec3 vW, vN, vC; out float vT;
void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vT=sunThrough(vW); vFacade=aFacade; vN=aN.xyz; vC=pow(aC.rgb,vec3(2.2)); gl_Position=projectionMatrix*viewMatrix*w; }`;
const HOUSE_FS = LIT + SHADOW + /* glsl */ `
in vec2 vFacade;
in vec3 vW, vN, vC; in float vT; out vec4 o; void main(){ vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n; vec3 c=vC;
  float glow=0.; vec3 warm=vec3(0.); if(n.y>.2) c=mix(c,vec3(.78,.83,.92),uSnow*.92);
  if(abs(n.y)<.2){
    vec2 q=vec2(dot(vW.xz,vec2(-n.z,n.x)),vW.y);
    vec2 f=abs(fract(vFacade)-vec2(.5,.54));
    float detail=1.-smoothstep(.06,.23,max(fwidth(q.x),fwidth(q.y)));
    float w=step(f.x,.17)*step(f.y,.225)*step(0.,vFacade.y);
    float sash=max(step(f.x,.009),step(f.y,.009))*detail;
    float trim=step(f.x,.192)*step(f.y,.25)*step(0.,vFacade.y)-w;
    float row=floor(q.y/.085);
    vec2 brick=fract(q/vec2(.24,.085)+vec2(.5*row,0.));
    float joint=step(min(brick.x,brick.y),.075);
    c*=.76+.34*texture(uNoise,q/5.).g;
    c=mix(c,vec3(.32,.28,.22),joint*.32*detail);
    c*=mix(.58,1.,smoothstep(0.,.31,vFacade.y));
    // Recess below the lintel and a sky reflection in the upper pane.
    c*=1.-.4*step(f.x,.21)*step(.23,f.y)*step(f.y,.28)*detail;
    c=mix(c,vec3(.49,.46,.39),trim*detail);
    c=mix(c,mix(vec3(.024,.042,.061)*(1.+1.3*fract(vFacade.y)),vec3(.35,.33,.31),sash),w);
    w*=1.-sash;
    vec2 id=floor(vFacade)+floor(vW.xz/40.); float h=fract(sin(dot(id,vec2(41.3,289.1)))*45758.5), far=smoothstep(.3,.9,max(fwidth(q.x)/3.1,fwidth(q.y)/2.7)); glow=uNight*mix(w*step(.56,h),.075,far); warm=mix(vec3(1.05,.46,.13),vec3(.95,.62,.3),fract(h*17.)); }
  else {
    vec2 tile=vW.xz/vec2(.36,.21);
    c*=.67+.39*texture(uNoise,vW.xz/3.).g+.15*smoothstep(.0,.18,fract(tile.y));
  }
  o=vec4(light(c,n,localSun(vW+n*.035),1.,vT)+warm*glow,1.); }`;
const TREE_VS = LIT + CROWN + /* glsl */ `
in vec3 position; in float aLeaf; in vec4 aTree; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec3 uLeaf; uniform float uGale; uniform vec4 uHole; out vec3 vW, vN, vC; out float vA, vT;
void main(){ float h=aTree.w, id=fract(sin(dot(aTree.xz,vec2(12.98,78.23)))*43758.5), s=min(1.,h/3.), r=(h<3.5?h*.62+.35:h*(.2+.13*id)+1.);
  float yaw=id*6.28; vec3 p=position; p.xz=mat2(cos(yaw),-sin(yaw),sin(yaw),cos(yaw))*p.xz; vN=vec3(p.x,p.y*.7+.25,p.z);
  float low=h<3.5?0.:h*.24; if(aLeaf>.5) crown(p,low,h); vec3 q=aLeaf>.5?vec3(p.x*r,low+(h-low)*(.5+.5*p.y),p.z*r):vec3(p.x*h*.022,mix(-.6,h*.5,p.y),p.z*h*.022);
  float sway=uGale*q.y*q.y/max(h,1.)*.012*(1.+sin(uTime*(2.1+id)+aTree.x*.13)); q.x+=sway; vA=aLeaf>.5?.55+.45*smoothstep(-.7,.9,p.y):.6;
  vC=aLeaf>.5?foliage(uLeaf)*(.72+.6*id)*mix(vec3(1.),vec3(1.12,1.,.82),fract(id*7.)):vec3(.08,.06,.045);
  vec4 w=modelMatrix*vec4(q+aTree.xyz,1.); vW=w.xyz; vT=sunThrough(modelMatrix[3].xyz+aTree.xyz); gl_Position=projectionMatrix*viewMatrix*w;
  vec2 b=modelMatrix[3].xz+aTree.xz; if(b.x>uHole.x&&b.y>uHole.y&&b.x<uHole.z&&b.y<uHole.w) gl_Position=vec4(2.,2.,2.,1.); }`;
const TREE_FS = LIT + /* glsl */ `
in vec3 vW, vN, vC; in float vA, vT; out vec4 o; void main(){ vec3 grain=texture(uNoise,vW.xz/10.+vW.y*vec2(.08,-.09)).rgb;
  vec3 n=normalize(vN+(grain-.5)*1.24);
  o=vec4(light(mix(vC*(.74+.52*grain.g),vec3(.74,.8,.9),uSnow*.85*smoothstep(.15,.85,n.y)),n,.35+.65*vA,vA,vT),1.); }`;

const LAMP_VS = /* glsl */ `
in vec4 aLamp; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform float uPx, uNight, uFestive, uChild, uBig; uniform vec2 uOrigin; uniform sampler2D uMask; out vec3 vC;
void main(){ vec4 w=modelMatrix*vec4(aLamp.xyz,1.), v=viewMatrix*w; gl_Position=projectionMatrix*v; float d=max(1.,-v.z), s=uPx*uBig/d, m=2.6; gl_PointSize=clamp(s,m,90.);
  float k=uNight*min(1.,max(s/m,.16)); if(uChild>0.){ ivec2 c=ivec2(floor((w.xz+uOrigin)/uChild)); if(texelFetch(uMask,c&${MASK - 1},0).r>.5) k=0.; } if(k<=0.) gl_Position=vec4(2.,2.,2.,1.);
  float f=fract(aLamp.w*37.); vec3 c=aLamp.w<.7?vec3(1.,.56,.2):vec3(.95,.84,.68); if(uFestive>.5&&f<.42) c=f<.13?vec3(1.,.12,.1):f<.25?vec3(.12,.9,.25):f<.33?vec3(.25,.5,1.):vec3(1.,.8,.25); vC=c*k; }`;
const LAMP_FS = /* glsl */ `precision highp float; in vec3 vC; out vec4 o; void main(){ float r=length(gl_PointCoord-.5)*2.; if(r>1.) discard; float g=(1.-r)*(1.-r); o=vec4(vC*(g*g*g*4.+g*.16),0.); }`;

function crown(detail) {
  const g = new T.IcosahedronGeometry(1, detail), p = g.attributes.position.array, pos = [], leaf = [];
  for (let i = 0; i < p.length; i += 3) {
    const k = 1 + 0.13 * Math.sin(p[i] * 5.1 + p[i + 1] * 3.3) + 0.1 * Math.sin(p[i + 2] * 6.7 - p[i + 1] * 4.1); pos.push(p[i] * k, p[i + 1] * k, p[i + 2] * k); leaf.push(1);
  }
  if (detail) for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2, b = ((i + 1) * Math.PI) / 2, A = [Math.cos(a), Math.sin(a)], B = [Math.cos(b), Math.sin(b)]; pos.push(A[0], 0, A[1], B[0], 1, B[1], B[0], 0, B[1], A[0], 0, A[1], A[0], 1, A[1], B[0], 1, B[1]); leaf.push(0, 0, 0, 0, 0, 0); }
  return { position: new T.BufferAttribute(new Float32Array(pos), 3), leaf: new T.BufferAttribute(new Float32Array(leaf), 1) };
}

export class Terrain {
  constructor(scene, { workers, radius }) {
    this.scene = scene; this.radius = radius; this.tiles = new Map(); this.grids = CELLS.map(mesh); this.stats = {}; this.id = 0; this.charts = new Map(); this.errors = [];
    this.masks = [0, 1].map(() => { const t = new T.DataTexture(new Uint8Array(MASK * MASK), MASK, MASK, T.RedFormat); t.needsUpdate = true; return t; });
    this.workers = Array.from({ length: workers }, () => {
      const w = new Worker(new URL("./tile-worker.js", import.meta.url), { type: "module" });
      w.busy = 0; w.onmessage = ({ data }) => { if (data.stats) this.stats[this.workers.indexOf(w)] = data.stats; return data.chart ? this.charts.get(data.key)?.(data.chart) : data.profile ? this.lines.get(data.profile.key)?.(data.profile) : this.done(w, data); }; w.onerror = (e) => this.errors.push(e.message); return w;
    });
    this.crowns = [crown(1), crown(0)]; this.leaf = { value: srgb(70, 105, 48) }; this.gale = { value: 0 };
    const raw = (vs, fs, extra, side = T.FrontSide) => new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: "precision highp float;\n" + vs, fragmentShader: fs, uniforms: { ...U, ...extra }, side });
    this.raw = raw; this.stream = { value: 0 }; this.clock = { value: 0 }; this.far = [radius, 9500, 42000]; this.version = 0; this.lines = new Map();
    this.hole = { value: new T.Vector4(1, 1, 0, 0) }; this.win = { value: new T.Vector4(0, 0, 1, 1.8) }; this.road = { value: null }; this.path = { value: 0 };
    const glowing = { transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor };
    this.lamp = [0, 1, 2].map((l) => Object.assign(raw(LAMP_VS, LAMP_FS, { uChild: { value: l ? SIZE[l - 1] : 0 }, uMask: { value: this.masks[Math.max(0, l - 1)] }, uBig: { value: [17, 24, 40][l] } }), glowing));
    this.house = raw(HOUSE_VS, HOUSE_FS, {}, T.DoubleSide); this.tree = raw(TREE_VS, TREE_FS, { uLeaf: this.leaf, uGale: this.gale, uHole: this.hole });
  }
  /** Start again at another place, date or hour. */
  reset(E0, N0, month, sun, region = null) {
    if (this.region !== region) {
      this.region = region;
      for (const w of this.workers) w.postMessage({ region });
    }
    for (const t of this.tiles.values()) this.drop(t);
    this.tiles.clear(); this.E0 = E0; this.N0 = N0; this.month = month; this.sun = sun; this.epoch = (this.epoch ?? 0) + 1;
    U.uOrigin.value.set(E0 % (MASK * 16000), (((-N0) % (MASK * 16000)) + MASK * 16000));
    this.shift = [E0 - U.uOrigin.value.x, -N0 - U.uOrigin.value.y];
    this.leaf.value.copy(srgb(...palette(month)[12]));
    for (const m of this.masks) { m.image.data.fill(0); m.needsUpdate = true; }
  }
  /** Ground heights along a line of [E, N, E, N...]; `part` is called as each stretch arrives. */
  profile(pts, part) { const key = ++this.id; this.lines.set(key, (p) => { if (p.done) this.lines.delete(key); part(p); }); this.workers[this.workers.length - 1].postMessage({ profile: { key, pts } }); }
  chart(job) { const key = ++this.id; return new Promise((ok) => { this.charts.set(key, (image) => { this.charts.delete(key); ok(image); }); [...this.workers].sort((a, b) => a.busy - b.busy)[0].postMessage({ chart: { ...job, key } }); }); }
  cell(level, e, n) {                                             // same cell numbers as the shader's
    const s = SIZE[level], x = Math.round((e - this.shift[0]) / s), y = Math.round((-(n + s) - this.shift[1]) / s);
    return (y & (MASK - 1)) * MASK + (x & (MASK - 1));
  }
  update(E, N, vE, vN) {
    const want = [], aheadE = E + vE * 9, aheadN = N + vN * 9;
    for (let level = 2; level >= 0; level--) {
      const s = SIZE[level], R = this.far[level], k = Math.ceil(R / s) + 1, ci = Math.floor(E / s), cj = Math.floor(N / s);
      for (let j = cj - k; j <= cj + k; j++) for (let i = ci - k; i <= ci + k; i++) {
        const e = i * s, n = j * s, near = (x, y) => Math.hypot(Math.max(e - x, 0, x - e - s), Math.max(n - y, 0, y - n - s));
        const d = Math.min(near(E, N), near(aheadE, aheadN) + 150);
        const p = this.region?.spec;
        if (p && (e+s<=p.west || n>=p.north || e>=p.west+(p.width-1)*p.step || n+s<=p.north-(p.height-1)*p.step)) continue;
        if (d < R && e >= 0 && n >= 0 && e < 700000 && n < 1230000) want.push({ key: level + ":" + i + ":" + j, level, e, n, rank: d / R + [0.35, 0.1, 0][level] });
      }
    }
    const keep = new Set(want.map((w) => w.key));
    for (const [k, t] of this.tiles) if (!keep.has(k) && !t.pending) {
      const s = SIZE[t.level], d = Math.hypot(Math.max(t.e - E, 0, E - t.e - s), Math.max(t.n - N, 0, N - t.n - s));
      if (d > this.far[t.level] + s * 0.6) { this.drop(t); this.tiles.delete(k); }
    }
    want.sort((a, b) => a.rank - b.rank);
    this.missing = want.filter((w) => { const t = this.tiles.get(w.key); return !t || t.pending; }).length; this.wanted = want.length;
    for (const w of want) {
      const old = this.tiles.get(w.key);
      if (old && !(old.failed && performance.now() - old.failed > 15000)) continue;
      const free = this.workers.filter((x) => x.busy < 2);
      if (!free.length) break;
      const home = this.workers[(Math.floor(w.e / 3000) + 2 * Math.floor(w.n / 3000)) % this.workers.length];
      const worker = home.busy < 2 && w.level === 0 ? home : free.sort((a, b) => a.busy - b.busy)[0];
      worker.busy++; const t = { ...w, pending: true, id: ++this.id, epoch: this.epoch, t: performance.now() };
      this.tiles.set(w.key, t); worker.postMessage({ id: t.id, level: w.level, e: w.e, n: w.n, month: this.month, sun: this.sun });
      (this.jobs ??= new Map()).set(t.id, t);
    }
    for (const t of this.tiles.values()) if (t.trees) {
      const d = Math.hypot(Math.max(t.e - E, 0, E - t.e - 1000), Math.max(t.n - N, 0, N - t.n - 1000)); t.trees[0].visible = d < 650; t.trees[1].visible = d >= 650;
      t.trees[1].geometry.instanceCount = d < 1500 ? t.nTrees : Math.floor(t.nTrees * 0.6);
    }
  }
  done(w, { id, out, stats, error }) {
    w.busy--; const t = this.jobs.get(id); this.jobs.delete(id);
        if (!t || t.epoch !== this.epoch) return;
    if (error) { t.pending = false; t.failed = performance.now(); this.errors.push(error); console.warn(t.key, error); return; }
    const { rim, V, index } = this.grids[t.level], s = SIZE[t.level], pos = new Float32Array((V * V + rim.length) * 3);
    let lo = 1e9, hi = -1e9;
    for (let j = 0, k = 0; j < V; j++) for (let i = 0; i < V; i++, k++) { const h = out.mesh[k]; pos[k * 3] = i * out.step; pos[k * 3 + 1] = h; pos[k * 3 + 2] = j * out.step; if (h < lo) lo = h; if (h > hi) hi = h; }
    rim.forEach(([i, j], q) => { const k = (V * V + q) * 3; pos[k] = i * out.step; pos[k + 1] = out.mesh[j * V + i] - [30, 60, 200][t.level]; pos[k + 2] = j * out.step; });
    const g = new T.BufferGeometry(); g.setIndex(index); g.setAttribute("position", new T.BufferAttribute(pos, 3));
    g.boundingSphere = new T.Sphere(new T.Vector3(s / 2, (lo + hi) / 2, s / 2), Math.hypot(s * 0.71, hi - lo + 40));
    const tex = (a, sr) => { const x = new T.DataTexture(a, 1000, 1000, T.RGBAFormat); if (sr) x.colorSpace = T.SRGBColorSpace; x.magFilter = T.LinearFilter; x.minFilter = T.LinearMipmapLinearFilter; x.generateMipmaps = true; x.anisotropy = 8; x.needsUpdate = true; x.onUpdate = () => { x.image = { width: 1000, height: 1000, data: null }; x.onUpdate = null; }; return x; };
    const un = { uAlbedo: { value: tex(out.albedo, true) }, uRelief: { value: tex(out.relief) }, uSize: { value: s }, uChild: { value: t.level ? SIZE[t.level - 1] : 0 }, uMask: { value: this.masks[Math.max(0, t.level - 1)] },
      uStream: this.stream, uClock: this.clock, uBorn: { value: this.clock.value }, uTint: { value: TINT[t.level] }, uBlock: { value: new T.Vector2(t.e % 10000, 9000 - (t.n % 10000)) }, uHole: this.hole, uWin: this.win, uRoad: this.road, uPath: this.path };
    const mat = this.raw(LAND_VS, LAND_FS, { ...un, uNear: { value: 0 } });
    if (out.fine) { t.crops = out.crops; t.grazing = out.grazing; t.fine = out.fine; t.fineLo = out.fineLo; t.nearMat = this.raw(LAND_VS, LAND_FS, { ...un, uNear: { value: 1 } }); t.x = t.e - this.E0; t.z = -(t.n + s - this.N0); this.version++; }
    t.born = this.clock.value;
    const x = t.e - this.E0, z = -(t.n + s - this.N0), add = (o) => { o.position.set(x, 0, z); o.updateMatrixWorld(); this.scene.add(o); return o; };
    Object.assign(t, { pending: false, failed: 0, ground: out.bare, cover: out.cover, V, step: out.step, roof: out.roof, surveyed: out.surveyed, ms: out.ms, took: performance.now() - t.t });
    t.mesh = add(new T.Mesh(g, mat));
    if (out.built?.count) {
      const b = new T.BufferGeometry(); b.setAttribute("position", new T.BufferAttribute(out.built.pos, 3)); b.setAttribute("aN", new T.BufferAttribute(out.built.nor, 4, true)); b.setAttribute("aC", new T.BufferAttribute(out.built.col, 4, true));
      b.setAttribute("aFacade", new T.BufferAttribute(out.built.facade, 2));
      b.boundingSphere = g.boundingSphere; t.houses = add(new T.Mesh(b, this.house)); t.houses.castShadow = true; t.nHouses = out.built.count;
    }
    if (out.lamps.length) {
      const b = new T.BufferGeometry(); b.setAttribute("aLamp", new T.BufferAttribute(out.lamps, 4)); b.setAttribute("position", new T.BufferAttribute(new Float32Array((out.lamps.length / 4) * 3), 3)); b.boundingSphere = g.boundingSphere; t.lamps = add(new T.Points(b, this.lamp[t.level]));
    }
    if (out.trees.length) {
      const inst = new T.InstancedBufferAttribute(out.trees, 4); t.nTrees = out.trees.length / 4;
      // shuffle once, so drawing the first part thins evenly
      for (let i = t.nTrees - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out.forms[i],out.forms[j]] = [out.forms[j],out.forms[i]]; for (let c = 0; c < 4; c++) { const a = out.trees[i * 4 + c]; out.trees[i * 4 + c] = out.trees[j * 4 + c]; out.trees[j * 4 + c] = a; } }
      t.treeData = out.trees;
      t.forms = out.forms;
      const forms = new T.InstancedBufferAttribute(out.forms,1);
      t.trees = this.crowns.map((c) => { const b = new T.InstancedBufferGeometry(); b.setAttribute("position", c.position); b.setAttribute("aLeaf", c.leaf); b.setAttribute("aTree", inst); b.setAttribute("aForm",forms); b.instanceCount = t.nTrees; b.boundingSphere = g.boundingSphere; const m = add(new T.Mesh(b, this.tree)); m.visible = false; return m; });
    }
    if (t.level < 2) { const m = this.masks[t.level]; m.image.data[this.cell(t.level, t.e, t.n)] = 255; m.needsUpdate = true; }
    if (t.fine) this.onTile?.(t);
  }
  drop(t) {
    if (!t.mesh) return;
    // Near owns and frees the patch and its grass on the next update.
    if (t.fine) { this.version++; t.nearMat.dispose();
      for (const o of t.extra ?? []) { this.scene.remove(o); o.geometry.dispose(); } }
    const u = t.mesh.material.uniforms; u.uAlbedo.value.dispose(); u.uRelief.value.dispose(); t.mesh.material.dispose();
    for (const m of [t.mesh, t.houses, t.lamps, ...(t.trees ?? [])]) if (m) { this.scene.remove(m); m.geometry.dispose(); }
    if (t.level < 2) { const m = this.masks[t.level]; m.image.data[this.cell(t.level, t.e, t.n)] = 0; m.needsUpdate = true; }
  }
  sample(level, E, N, what = "ground") {
    const s = SIZE[level], t = this.tiles.get(level + ":" + Math.floor(E / s) + ":" + Math.floor(N / s));
    if (!t?.ground) return null;
    const x = (E - t.e) / t.step, y = (t.n + s - N) / t.step, i = Math.min(t.V - 2, Math.floor(x)), j = Math.min(t.V - 2, Math.floor(y)), a = x - i, b = y - j, k = j * t.V + i, g = t[what];
    return (g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + t.V] * (1 - a) + g[k + t.V + 1] * a) * b;
  }
  /** Ground height to the centimetre from the 1 m survey, or null where that tile is not here yet. */
  fine(E, N) {
    const t = this.tiles.get("0:" + Math.floor(E / 1000) + ":" + Math.floor(N / 1000)); if (!t?.fine) return null;
    const x = E - t.e, y = t.n + 1000 - N, i = Math.min(999, Math.floor(x)), j = Math.min(999, Math.floor(y)), a = x - i, b = y - j, k = j * 1001 + i, g = t.fine;
    return t.fineLo + ((g[k] * (1 - a) + g[k + 1] * a) * (1 - b) + (g[k + 1001] * (1 - a) + g[k + 1002] * a) * b) / 100;
  }
  /** Ground height, from the finest tile that has arrived. */
  height(E, N) { return this.fine(E, N) ?? this.sample(0, E, N) ?? this.sample(1, E, N) ?? this.sample(2, E, N); }
  top(E, N) { return (this.sample(0, E, N, "cover") ?? 0) / 2; }
  roof(E, N) { const t = this.tiles.get("0:" + Math.floor(E / 1000) + ":" + Math.floor(N / 1000)); return t?.roof ? t.roof[Math.round((t.n + 1000 - N) / t.step) * t.V + Math.round((E - t.e) / t.step)] : 0; }
  /** Broad slope (east, north) of the 50 m ground: what the wind feels. */
  slope(E, N, d = 110) {
    const h = (e, n) => this.sample(1, e, n) ?? this.sample(2, e, n) ?? 0; return [(h(E + d, N) - h(E - d, N)) / (2 * d), (h(E, N + d) - h(E, N - d)) / (2 * d)];
  }
  /** What the workers have fetched and decoded so far, by kind of data. */
  totals() {
    const o = { bytes: 0, requests: 0, hub: 0, kinds: {}, decoded: {}, bound: null };
    for (const s of Object.values(this.stats)) add(o, s);
    return o;
  }
}
export function add(o, s) {
  o.bytes += s.bytes; o.requests += s.requests; o.hub += s.hub; o.bound = s.bound ?? o.bound;
  for (const k in s.kinds) o.kinds[k] = (o.kinds[k] ?? 0) + s.kinds[k];
  for (const k in s.decoded) { const d = (o.decoded[k] ??= { values: 0, blocks: 0, ms: 0 }); for (const f in d) d[f] += s.decoded[k][f]; }
  return o;
}
