// Tufts rooted on the very same triangles as the near patch. A seed per square
// metre keeps every blade in place when the patch snaps or another tile arrives.
import * as T from "../vendor/three.module.min.js";
import { LIT, SHADOW } from "./shade.js";

const VS = LIT + /* glsl */ `
in vec3 position; in vec4 root; in vec3 crop;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
uniform sampler2D uAlbedo, uRelief, uRoad;
uniform vec4 uWin; uniform float uGale;
out vec3 vW, vC; out float vTip, vLight;
void main(){
  vec3 w=root.xyz+modelMatrix[3].xyz;
  float d=distance(w,cameraPosition);
  gl_Position=vec4(2.,2.,2.,1.);
  if(d>30.) return;
  vec2 uv=vec2(root.x,1000.-root.z)*.001;
  vec4 field=textureLod(uAlbedo,uv,0.);
  float edge=textureLod(uRoad,(w.xz-uWin.xy)/uWin.z,0.).r*7.97-uWin.w;
  float green=smoothstep(.002,.045,field.g-field.b);
  if(edge<.09 || green<.05 || textureLod(uRelief,uv,0.).a>.25) return;
  float patchiness=textureLod(uNoise,w.xz/20.,1.).g, seed=root.w;
  float size=(.09+.24*patchiness+.08*seed)*green*smoothstep(.09,.5,edge);
  if(crop.x>0.) size=mix(size,crop.x*(.72+.23*seed+.16*patchiness),smoothstep(1.6,3.,edge));
  size*=1.-smoothstep(15.+seed*7.,30.,d);
  float angle=seed*6.2832;
  vec2 blade=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*position.xz;
  bool head=position.y<0.;
  float t=abs(position.y);
  if(crop.x>0.) {
    blade*=.55;
    t=min(t,1.);
  }
  if(head && (crop.x<=0. || edge<2. || abs(crop.y)+crop.z<.1)) return;
  float breeze=sin(dot(w.xz,vec2(.9,.47))-uTime*2.6)+.45*sin(seed*61.+uTime*4.);
  w.xz+=blade*size+vec2(1.,.35)*min(uGale,15.)*.019*breeze*t*t*size;
  w.y+=size*t-.032;
  vW=w; vTip=t;
  vec3 tint=mix(vec3(.82,1.,.51),vec3(1.32,1.07,.73),smoothstep(.44,.98,seed));
  vC=mix(field.rgb,vec3(.116,.154,.042),.43)*tint;
  float tip=smoothstep(.62,1.,t)*smoothstep(1.6,3.,edge);
  if(crop.x>0.) vC=mix(vC,vec3(.083,.135,.023),.72*(1.-crop.z));
  vC=mix(vC,vec3(.74,.47,.12),crop.z*tip);
  vec3 bloom=crop.y>0. ? vec3(1.,.78,.018) : vec3(.95,.8,.86);
  vC=mix(vC,bloom,abs(crop.y)*tip*(head ? 1. : .32));
  if(head) vC*=.74+.36*seed;
  vC=mix(vC,vec3(.63,.7,.77),uSnow*.92);
  vLight=field.a*sunThrough(w);
  gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`;
const FS = LIT + SHADOW + /* glsl */ `
in vec3 vW, vC; in float vTip, vLight; out vec4 o;
void main(){
  float tip=clamp(vTip,0.,1.);
  vec3 c=light(vC,vec3(0.,1.,0.),localSun(vW),.9,vLight);
  o=vec4(c*mix(.32,1.29,tip),1.);
}`;

// Small fans of tapering blades with an occasional taller straw.
function blades() {
  const p = [];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, x = Math.cos(a), z = Math.sin(a), h = i ? .48 + (i % 5) * .12 : 1.35;
    const r = .07 + .036 * i, tip = r * 2.1, w = i ? .046 : .022;
    p.push(x*r-z*w, 0, z*r+x*w, x*r+z*w, 0, z*r-x*w, x*tip, h, z*tip);
  }
  // Small crossed seed heads. Negative y marks vertices used only by crops.
  for (let i=0; i<3; i++) {
    const angle=i*2.4, x=Math.cos(angle), z=Math.sin(angle);
    const r=.18+i*.065, w=.052, h=.94-.045*i;
    p.push(x*r-z*w,-h,z*r+x*w, x*r+z*w,-h,z*r-x*w, x*r,-h+.135,z*r);
    p.push(x*r-z*w,-h,z*r+x*w, x*r+z*w,-h,z*r-x*w, x*r,-h-.06,z*r);
  }
  return new T.Float32BufferAttribute(p, 3);
}
const fan = blades();

export function grassGeometry(pos, width, depth, startX, startZ, distances, stride, halfWidth, fields, stages) {
  const roots = [], crops = [];
  const radius = 54; // 30 m in sight, plus up to 16 m of patch movement and the chase camera
  const centre = (stride - 1) / 2;
  const x0 = Math.max(0, centre - radius - startX), x1 = Math.min(width, centre + radius - startX);
  const z0 = Math.max(0, centre - radius - startZ), z1 = Math.min(depth, centre + radius - startZ);
  let seed;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
    const edge = distances[(startZ + z) * stride + startX + x] - halfWidth;
    if (edge < -1.45) continue;
    const k = (z * (width + 1) + x) * 3, next = k + (width + 1) * 3;
    const a = pos[k+1], b = pos[k+4], c = pos[next+1], d = pos[next+4];
    if (Math.abs(b-a) + Math.abs(c-a) > 1.15) continue;
    seed = Math.imul(pos[k]+1, 2654435761) ^ Math.imul(pos[k+2]+1, 2246822519);
    const kind = fields?.[Math.floor(pos[k+2]/4)*250+Math.floor(pos[k]/4)];
    const stage = stages?.[kind];
    const count = edge < 2.8 ? 19 : stage?.height > .25 ? 8 : 3;
    for (let i = 0; i < count; i++) {
      const u = random(), v = random();
      const h = u + v <= 1 ? a + u*(b-a) + v*(c-a) : d + (1-u)*(c-d) + (1-v)*(b-d);
      roots.push(pos[k]+u, h, pos[k+2]+v, random());
      if (stage?.height) crops.push(stage.height,kind===4 ? stage.flower : -stage.flower,stage.ripe);
      else crops.push(0,0,0);
    }
  }
  const g = new T.InstancedBufferGeometry();
  g.setAttribute("position", fan);
  g.setAttribute("root", new T.InstancedBufferAttribute(new Float32Array(roots), 4));
  g.setAttribute("crop", new T.InstancedBufferAttribute(new Float32Array(crops), 3));
  g.instanceCount = roots.length / 4;
  return g;
}

export function grassMaterial(land, gale) {
  return new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: VS, fragmentShader: FS,
    side: T.DoubleSide, uniforms: { ...land.uniforms, uGale: gale } });
}
