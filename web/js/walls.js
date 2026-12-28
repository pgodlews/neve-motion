// Dry-stone walls where the map has them, standing on the surveyed ground.
import * as T from "../vendor/three.module.min.js";
import { U, LIT, SHADOW } from "./shade.js";

const VS = LIT + /* glsl */ `
in vec3 position, aN; in vec2 aUv; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; out vec3 vW, vN; out vec2 vUv; out float vT;
void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=aN; vUv=aUv; vT=sunThrough(vW); gl_Position=projectionMatrix*viewMatrix*w; }`;
const FS = LIT + SHADOW + /* glsl */ `
in vec3 vW, vN; in vec2 vUv; in float vT; out vec4 o; uniform vec3 cameraPosition;
float rnd(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){ vec3 n=normalize(vN); float d=distance(vW,cameraPosition), top=step(vUv.y,-.5);
  vec2 uv=vec2(vUv.x, max(vUv.y,0.));
  vec4 grain=texture(uNoise,uv/2.2);
  vec2 warp=texture(uNoise,uv/6.3).rg-.5;
  // Irregular courses, a row of upright coping stones, and chipped corners.
  float y=uv.y+.055*warp.y+.018*(grain.g-.5)+.034*sin(uv.x*3.7);
  float cap=max(top,step(1.43,y)), row=mix(floor(y/.13),11.,cap);
  float len=mix(.20+.22*rnd(vec2(row,3.)),.14,cap);
  float u=uv.x+rnd(vec2(row,7.))*.7+warp.x*.085+.025*(grain.b-.5);
  vec2 f=vec2(fract(u/len),mix(fract(y/.13),clamp((y-1.43)*4.+.1,.08,.92),cap));
  f.y=mix(f.y,.5,top);
  vec2 id=vec2(floor(u/len),row);
  float h=rnd(id), h2=rnd(id.yx+11.);
  vec2 bevel=(.5-abs(f-.5))*vec2(len,.13);
  float lip=min(bevel.x,bevel.y)-.009*pow(abs(f.x-.5)*2.,3.)+.009*(grain.a-.5);
  float close=1.-smoothstep(18.,62.,d), joint=smoothstep(.001,.019,lip);
  vec3 c=mix(vec3(.052,.055,.056),vec3(.19,.174,.154),h);
  c*=.6+.47*grain.g+.36*grain.a;
  c=mix(c,vec3(.26,.264,.224),smoothstep(.77,.9,h2*.56+grain.g*.44));
  float moss=texture(uNoise,vW.xz/7.+vW.y/5.).r*.65+grain.g*.35;
  c=mix(c,vec3(.065,.085,.026),smoothstep(.62,.87,moss)*(.56+.4*top));
  c*=mix(.85,.34+.66*joint,close);
  c=mix(c,vec3(.74,.8,.9),uSnow*.9*top);
  vec3 rough=vec3(grain.g,grain.a,grain.b)-.5;
  n=normalize(n+close*(rough*.41+vec3(0.,(f.y-.5)*(1.-joint)*.83,0.)));
  float ao=top>.5?1.:mix(.55,1.,smoothstep(.2,1.1,vUv.y));
  o=vec4(light(c,n,localSun(vW+n*.04),ao,vT),1.); }`;

const HEDGE_FS = LIT + SHADOW + /* glsl */ `
in vec3 vW, vN; in vec2 vUv; in float vT; out vec4 o; uniform vec3 cameraPosition; uniform float uGap;
void main(){ vec3 n=normalize(vN); float d=distance(vW,cameraPosition), top=step(vUv.y,-.5);
  vec3 p=vW*vec3(1.,1.3,1.); float a=texture(uNoise,p.xz*.9+p.y*.6).g, b=texture(uNoise,p.xy*.9+p.z*.6).g, leaf=mix(a,b,abs(n.x)), big=textureLod(uNoise,vW.xz/13.,2.).r, fine=texture(uNoise,vW.xz*3.1+vW.y*2.3).g;
  if(top<.5&&d<45.&&leaf*.7+fine*.3<uGap*.9+.16*(1.-smoothstep(.2,1.2,vUv.y))) discard;                 // gaps low down, and a bare hedge in winter
  vec3 c=mix(vec3(.045,.085,.03),vec3(.13,.2,.06),leaf)*(.75+.5*big); c=mix(c,vec3(.16,.2,.07),smoothstep(.62,.9,fine)*.5);
  c=mix(c,vec3(.12,.09,.06),uGap*.8); c=mix(c,vec3(.74,.8,.9),uSnow*.85*top);
  float ao=top>.5?1.:mix(.35,1.,smoothstep(.0,1.5,vUv.y)); n=normalize(n+(vec3(a,fine,b)-.5)*.9);
  o=vec4(light(c,n,localSun(vW+n*.04),ao,vT),1.); }`;

export class Walls {
  constructor(terrain, scene, doc, route, gap = { value: 0.1 }) {
    this.t = terrain; this.scene = scene; this.route = route;
    const lines = (kinds) => (doc.barriers ?? []).filter((b) => kinds.includes(b.kind)).map((b) => { const p = b.pts.map(([lon, lat]) => route.project(lat, lon)); return { p, box: [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))] }; });
    const mat = (fs, more) => new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: "precision highp float;\n" + VS, fragmentShader: fs, uniforms: { ...U, ...more }, side: T.DoubleSide });
    // dry-stone walls, and hedges: the same ribbon of six points, taller, wider and leafy
    this.sets = [{ lines: lines(["wall", "retaining_wall"]), mat: mat(FS), H: 1.28, B: 0.34, Tp: 0.22, wave: 0.05 }, { lines: lines(["hedge"]), mat: mat(HEDGE_FS, { uGap: gap }), H: 1.75, B: 0.72, Tp: 0.5, wave: 0.22 }];
    this.lines = this.sets[0].lines;
  }
  /** Build the walls of one kilometre tile, once its ground has arrived. */
  build(tile) { if (tile.fine) for (const set of this.sets) if (set.lines.length) this.raise(tile, set); }
  raise(tile, { lines, mat, H, B, Tp, wave }) {
    const pos = [], nor = [], uv = [], idx = [], f = tile.fine, lo = tile.fineLo, clear = this.route.half + 0.9;
    const ground = (x, z) => { const i = Math.min(999, Math.max(0, Math.floor(x))), j = Math.min(999, Math.max(0, Math.floor(z))), a = x - i, b = z - j, k = j * 1001 + i; return lo + ((f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + 1001] * (1 - a) + f[k + 1002] * a) * b) / 100; };
    // Close exposed ends at gates and breaks. Give the end face its own normal and UVs.
    const cap = (ring, sign) => {
      const base = pos.length / 3, k = ring * 3;
      const dx = pos[k+15] - pos[k], dz = pos[k+17] - pos[k+2];
      for (const j of [0, 1, 4, 5]) {
        const i = k + j * 3;
        pos.push(pos[i], pos[i+1], pos[i+2]);
        nor.push(-dz * sign, 0, dx * sign);
        uv.push(j < 2 ? 0 : 2 * B, j === 0 || j === 5 ? 0 : H + .35);
      }
      idx.push(base, base+1, base+2, base, base+2, base+3);
    };
    for (const { p, box } of lines) {
      if (box[2] < tile.e || box[0] > tile.e + 1000 || box[3] < tile.n || box[1] > tile.n + 1000) continue;
      let along = 0, prev = -1;                                    // index of the previous ring's first vertex
      for (let s = 1; s < p.length; s++) {
        const [e0, n0] = p[s - 1], [e1, n1] = p[s], len = Math.hypot(e1 - e0, n1 - n0); if (len < 0.2) continue;
        const dx = (e1 - e0) / len, dy = (n1 - n0) / len, steps = Math.max(1, Math.ceil(len / 1.6));
        for (let q = s === 1 ? 0 : 1; q <= steps; q++) {
          const tt = q / steps, E = e0 + (e1 - e0) * tt, N = n0 + (n1 - n0) * tt, x = E - tile.e, z = tile.n + 1000 - N; along += q ? len / steps : 0;
          if (x < 0 || z < 0 || x >= 1000 || z >= 1000 || this.route.dist(E, N) < clear) { if (prev >= 0) cap(prev, 1); prev = -1; continue; }
          const g = ground(x, z), wob = Math.sin(E * 1.7 + N * 2.3) * wave + Math.sin(E * 0.31 - N * 0.47) * wave, top = g + H + wob, nx = -dy, nz = -dx, base = pos.length / 3;
          // six points across: foot and shoulder of each face, and the two edges of the top
          const ring = [[-B, g - 0.35, -1, 0], [-Tp, top, -1, H + 0.35], [-Tp, top, 0, -1], [Tp, top, 0, -1], [Tp, top, 1, H + 0.35], [B, g - 0.35, 1, 0]];
          for (const [o, y, side, v] of ring) { pos.push(x + nx * o, y, z + nz * o); side ? nor.push(nx * side * 0.94, 0.34, nz * side * 0.94) : nor.push(0, 1, 0); uv.push(along + (side > 0 ? 3.7 : 0), v); }
          if (prev >= 0) for (const k of [0, 2, 4]) idx.push(prev + k, base + k, prev + k + 1, prev + k + 1, base + k, base + k + 1);
          else cap(base, -1);
          prev = base;
        }
      }
      if (prev >= 0) cap(prev, 1);
    }
    if (!idx.length) return;
    const g = new T.BufferGeometry(); g.setIndex(idx); g.setAttribute("position", new T.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute("aN", new T.BufferAttribute(new Float32Array(nor), 3)); g.setAttribute("aUv", new T.BufferAttribute(new Float32Array(uv), 2));
    g.boundingSphere = tile.mesh.geometry.boundingSphere;
    const m = new T.Mesh(g, mat); m.castShadow = true; m.position.set(tile.x, 0, tile.z); m.updateMatrixWorld(); this.scene.add(m); (tile.extra ??= []).push(m); this.metres = (this.metres ?? 0) + idx.length / 18 * 1.6;
  }
}
