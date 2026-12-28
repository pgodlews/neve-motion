// Uniforms and GLSL shared by everything lit in the scene: sun, sky light, cloud shadow, rain.
import * as T from "../vendor/three.module.min.js";

function field(n, seed, octaves) {
  let s = seed; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296), out = new Float32Array(n * n);
  let amp = 1;
  for (const p of octaves) {
    const g = Float32Array.from({ length: p * p }, rnd);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = (x / n) * p, v = (y / n) * p, i = u | 0, j = v | 0; let a = u - i, b = v - j; a *= a * (3 - 2 * a); b *= b * (3 - 2 * b);
      const q = (i, j) => g[(j % p) * p + (i % p)];
      out[y * n + x] += amp * ((q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b);
    }
    amp *= 0.56;
  }
  const order = [...out.keys()].sort((a, b) => out[a] - out[b]), flat = new Uint8Array(n * n);
  order.forEach((k, i) => (flat[k] = (i / (n * n)) * 255.99));     // equal areas: a threshold is a fraction of sky
  return flat;
}
const n = 512, A = field(n, 7, [5, 10, 20, 40, 80, 160]), B = field(n, 91, [16, 32, 64, 128, 256]), data = new Uint8Array(n * n * 4);
let seed = 381; // Fine aggregate, independent of the low-frequency cloud fields.
for (let i = 0; i < n * n; i++) { data[i * 4] = A[i]; data[i * 4 + 1] = B[i]; data[i * 4 + 2] = A[(i * 7 + 90001) % (n * n)]; seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; data[i * 4 + 3] = seed >>> 24; }
export const noiseTex = new T.DataTexture(data, n, n, T.RGBAFormat);
noiseTex.wrapS = noiseTex.wrapT = T.RepeatWrapping; noiseTex.magFilter = T.LinearFilter; noiseTex.minFilter = T.LinearMipmapLinearFilter; noiseTex.generateMipmaps = true; noiseTex.needsUpdate = true;

export const RS = 128;
export const radarTex = new T.DataTexture(new Uint16Array(RS * RS * 2), RS, RS, T.RGFormat, T.HalfFloatType);
radarTex.magFilter = radarTex.minFilter = T.LinearFilter; radarTex.needsUpdate = true;

export const U = {
  uSun: { value: new T.Vector3(0.4, 0.7, 0.5) }, uSunCol: { value: new T.Color(3, 2.8, 2.5) },
  uAmb: { value: new T.Color(0.5, 0.6, 0.8) }, uBounce: { value: new T.Color(0.2, 0.2, 0.15) },
  uOrigin: { value: new T.Vector2() },                             // metres east, metres south of the scene's zero
  uNoise: { value: noiseTex }, uDrift: { value: new T.Vector2() }, uCover: { value: 0.3 },
  uBase: { value: 900 }, uTop: { value: 1500 },
  uRadar: { value: radarTex }, uRadarAt: { value: new T.Vector2() }, uRadarMix: { value: 0 }, uRadarMove: { value: new T.Vector2() }, uRadarOn: { value: 0 }, uFlat: { value: 0 },
  uRidge: { value: 1 }, uContact: { value: new T.Vector4() }, uSunDepth: { value: null }, uToSun: { value: new T.Matrix4() }, uTime: { value: 0 }, uFlash: { value: 0 },
  uSnow: { value: 0 }, uNight: { value: 0 }, uFestive: { value: 0 }, uPx: { value: 800 },
};
export const LIT = /* glsl */ `
precision highp float;
uniform vec3 uSun, uSunCol, uAmb, uBounce; uniform vec2 uOrigin, uDrift, uRadarAt, uRadarMove;
uniform sampler2D uNoise, uRadar; uniform float uCover, uBase, uTop, uRadarMix, uRadarOn, uFlat, uTime, uFlash; uniform vec4 uContact; uniform float uRidge; uniform float uSnow, uNight, uFestive;
// rain rate in mm/h over a point (scene metres east, south)
float rainAt(vec2 p){
  if(uRadarOn<.5) return uFlat*(.4+1.2*textureLod(uNoise,(p+uOrigin.xy-uDrift)/9000.,0.).g);
  vec2 q=p+uOrigin; q+=(vec2(textureLod(uNoise,q/5200.,0.).g,textureLod(uNoise,q/5200.+.37,0.).g)-.5)*900.;   // soften the 1 km squares
  vec2 k=(q-uRadarAt)/1000.;
  float a=textureLod(uRadar,(k-uRadarMove*uRadarMix)/${RS}.,0.).r, b=textureLod(uRadar,(k+uRadarMove*(1.-uRadarMix))/${RS}.,0.).g;
  return mix(a,b,uRadarMix);
}
// 0 clear, 1 solid cloud
float cloudAt(vec2 p){
  float n=textureLod(uNoise,(p+uOrigin-uDrift)/17000.,0.).r, edge=1.-uCover;
  float c=uCover>.985?1.:uCover<.01?0.:smoothstep(edge-.05,edge+.13,n);
  return max(c,smoothstep(.05,1.2,rainAt(p)));
}
float sunThrough(vec3 w){ float s=max(uSun.y,.05); vec2 p=w.xz+uSun.xz/s*max(uBase-w.y,0.); float ridge=mix(uRidge,1.,smoothstep(40.,350.,distance(w.xz,uContact.xy)));
  return ridge*mix(1.,mix(.1,.34,uNight),cloudAt(p)); }
vec3 light(vec3 albedo, vec3 n, float vis, float ao, float through){
  float d=max(dot(n,uSun),0.)*vis*through;
  vec3 sky=mix(uBounce,uAmb,.5+.5*n.y)*ao;
  return albedo*(uSunCol*d+sky*(1.+uFlash*3.));
}
`;
export const srgb = (r, g, b) => new T.Color().setRGB(r / 255, g / 255, b / 255, T.SRGBColorSpace);

// The same packed depth as three's directional light. Fade to the surveyed shadow
// outside the moving patch. Bilinear comparisons soften the edge without bleeding depth.
export const SHADOW = /* glsl */ `
${T.ShaderChunk.packing}
uniform sampler2D uSunDepth;
uniform mat4 uToSun;
float sunSample(ivec2 p, float z) {
  return step(z, unpackRGBAToDepth(texelFetch(uSunDepth, p, 0)));
}
float localSun(vec3 w) {
  vec3 q=(uToSun*vec4(w,1.)).xyz;
  float edge=max(abs(q.x-.5),abs(q.y-.5));
  if(edge>=.495 || q.z<=0. || q.z>=1.) return 1.;
  vec2 px=q.xy*vec2(textureSize(uSunDepth,0))-.5, f=fract(px);
  ivec2 p=ivec2(floor(px)); float z=q.z-.00017;
  float a=mix(sunSample(p,z),sunSample(p+ivec2(1,0),z),f.x);
  float b=mix(sunSample(p+ivec2(0,1),z),sunSample(p+ivec2(1),z),f.x);
  return mix(mix(a,b,f.y),1.,smoothstep(.36,.495,edge));
}
`;
