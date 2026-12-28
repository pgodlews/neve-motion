// Draws the scene to a texture, then puts the air in front of it: sky, sun, haze, clouds, rain.
import * as T from "../vendor/three.module.min.js";
import { U, LIT } from "./shade.js";

const small = (() => {                                            // tiling 3D noise for cloud edges
  const n = 32, d = new Uint8Array(n ** 3); let s = 99; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const g = [4, 8, 16].map((p) => [p, Float32Array.from({ length: p ** 3 }, rnd)]);
  for (let z = 0, k = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, k++) {
    let v = 0, amp = 0.57;
    for (const [p, a] of g) {
      const f = (t) => { const u = (t / n) * p, i = u | 0, r = u - i; return [i, (i + 1) % p, r * r * (3 - 2 * r)]; }, [x0, x1, u] = f(x), [y0, y1, v1] = f(y), [z0, z1, w] = f(z), q = (i, j, k) => a[(k * p + j) * p + i], l = (a, b, t) => a + (b - a) * t;
      v += amp * l(l(l(q(x0, y0, z0), q(x1, y0, z0), u), l(q(x0, y1, z0), q(x1, y1, z0), u), v1), l(l(q(x0, y0, z1), q(x1, y0, z1), u), l(q(x0, y1, z1), q(x1, y1, z1), u), v1), w); amp *= 0.5;
    }
    d[k] = v * 255;
  }
  const t = new T.Data3DTexture(d, n, n, n); t.format = T.RedFormat; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping; t.minFilter = t.magFilter = T.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t;
})();

const VS = `out vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;
const COMMON = LIT + /* glsl */ `
in vec2 vUv; out vec4 o; uniform sampler2D uDepth, uColour, uAir; uniform mat4 uInv; uniform vec3 uCam, uZenith, uHorizon, uGlow; uniform float uHaze; uniform vec4 uSolar, uMoon; uniform vec2 uSize, uHalf; uniform highp sampler3D uSmall; uniform float uSteps, uFrame, uShallow;
vec3 dirOf(vec2 uv){ vec4 p=uInv*vec4(uv*2.-1.,1.,1.); return normalize(p.xyz/p.w-uCam); }
float distOf(vec2 uv, float z){ if(z>=1.) return 1e6; vec4 p=uInv*vec4(vec3(uv,z)*2.-1.,1.); return distance(p.xyz/p.w,uCam); }
vec3 skyOf(vec3 d){ float y=max(d.y,0.), g=max(dot(d,uSolar.xyz),0.); vec3 c=mix(uHorizon,uZenith,1.-pow(1.-y,4.4)); return c+uGlow*(pow(g,6.)*.22*(1.-y)+pow(g,60.)*.5); }
`;
const AIR = COMMON + /* glsl */ `
float shape(vec3 p, float full){
  vec2 q=p.xz; float h=clamp((p.y-uBase)/(uTop-uBase),0.,1.); vec3 r=vec3(q+uOrigin-uDrift,p.y*1.15);
  vec3 big=vec3(texture(uSmall,r/5200.).r,texture(uSmall,r/5200.+.41).r,0.)-.5; q+=big.xy*2200.*h;      // towers lean and bulge
  vec3 mid=r/2300.; q+=(vec2(texture(uSmall,mid).r,texture(uSmall,mid+.37).r)-.5)*1500.*smoothstep(0.,.12,h);
  // Smaller billows shear the edges of fair-weather clouds.
  vec2 curl=vec2(texture(uSmall,r/750.).r,texture(uSmall,r.zxy/380.).r)-.5;
  q+=curl*(485.-355.*full)*smoothstep(.01,.14,h);
  float c=cloudAt(q); if(c<=.01) return 0.;
  // how high this column reaches: fair-weather lumps stay low, rain cells tower
  float R=rainAt(q), reach=mix(.30+.30*texture(uNoise,(q+uOrigin-uDrift)/6100.).g,1.,smoothstep(.3,14.,R)); reach=mix(min(reach,.62),1.,max(full,uShallow))*(.45+.55*c);
  float d=smoothstep(0.,.45,c-.95*pow(h/max(reach,.05),1.6))*smoothstep(0.,.05,h);
  float e=texture(uSmall,r/1900.).r*.45+texture(uSmall,r/620.).r*.35+texture(uSmall,r/210.).r*.2;
  return clamp((d-(1.-e)*mix(1.05,.72,d)*mix(1.,.5,full))*2.2,0.,1.);
}
void main(){
  float z=texture(uDepth,vUv).r, far=min(distOf(vUv,z),60000.); vec3 d=dirOf(vUv), L=vec3(0.); float tr=1.;
  float dither=fract(52.9829189*fract(dot(gl_FragCoord.xy+uFrame*5.588,vec2(.06711056,.00583715))));
  float g=dot(d,uSun);
  // rain below the cloud base: optical attenuation 0.21 R^0.74 per km, and grey light scattered in
  float end=far; if(d.y>.0005) end=min(end,max(0.,(uBase+60.-uCam.y)/d.y)); else if(uCam.y>uBase) end=0.; end=min(end,42000.);
  vec3 veil=mix(uAmb*.62,uHorizon*.62,.5);
  if(end>1.){ float prev=0.; const int N=18; for(int i=0;i<N;i++){ float f=(float(i)+dither)/float(N), t=end*f*f, dt=(t-prev); prev=t; vec3 p=uCam+d*t;
      float R=rainAt(p.xz); if(R>.05){ float streak=.75+.5*texture(uNoise,(p.xz+uOrigin-uDrift)/1500.).g; float a=1.-exp(-.21*pow(R*streak,.74)*dt/1000.); vec3 c=veil*mix(1.,.55,smoothstep(2.,45.,R))*(1.+uFlash*2.); L+=tr*a*c; tr*=1.-a; } } }
  // cloud layer
  float a=(uBase-uCam.y)/d.y, b=(uTop-uCam.y)/d.y; if(abs(d.y)<1e-4){ a=uCam.y>uBase&&uCam.y<uTop?0.:1e6; b=1e6; }
  float t0=max(0.,min(a,b)), t1=min(max(a,b),far); t1=min(t1,t0+14000.);
  if(max(a,b)>0. && t1>t0 && t0<48000. && tr>.01){
    float n=uSteps, step=0., t=t0; float fade=exp(-t0*uHaze*.55); vec3 acc=vec3(0.); float T=1.;
    float full=smoothstep(.75,1.,uCover);
    for(float i=0.;i<n && T>.02;i++){ float f0=i/n, f1=(i+1.)/n; step=(t1-t0)*(f1*f1-f0*f0)*.6+(t1-t0)/n*.4; t=t0+(t1-t0)*(f0*f0*.6+f0*.4)+step*dither; vec3 p=uCam+d*t; float s=shape(p,full); if(s>.01){
        float h=clamp((p.y-uBase)/(uTop-uBase),0.,1.), up=shape(p+uSun*110.,full)*1.1+shape(p+uSun*300.,full)*1.9;
        float beer=exp(-up*2.1)*mix(1.,.25,full*(1.-h)); float phase=mix(.75,2.4,pow(max(g,0.),8.));
        float wet=smoothstep(.2,14.,rainAt(p.xz)); vec3 lit=uSunCol*.30*beer*phase*mix(1.,.45,wet)+mix(uAmb*.55,uAmb*1.05,h)*mix(1.,.5,wet)*mix(1.,.72,full*(1.-h));
        lit*=1.+uFlash*4.*wet;
        float e=1.-exp(-s*step*.0085); acc+=T*e*lit; T*=1.-e; } }
    vec3 hz=skyOf(vec3(d.x,abs(d.y)*.4,d.z));
    acc=mix(hz*(1.-T),acc,fade);
    // Forward scattering around the Sun. The aureole is strongest in
    // translucent cloud and fades out in a thick bank or clear air.
    float angle=length(d-uSolar.xyz);
    float scatter=pow(T,.38)*(1.-T)*(1.-.9*full);
    acc+=uGlow*scatter*(1.55*exp(-angle*12.)+5.*exp(-angle*56.));
    L+=tr*acc; tr*=T;
  }
  o=vec4(L,tr);
}`;
// Each frame's air is grainy on purpose. Average it over time, moved to where the camera now looks.
const BLEND = COMMON + /* glsl */ `
uniform sampler2D uPast; uniform mat4 uPrev; uniform float uKeep;
void main(){
  vec4 c=texture(uAir,vUv), lo=c, hi=c, m=c; vec2 px=1./uHalf;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ if(i==0&&j==0) continue; vec4 s=texture(uAir,vUv+vec2(i,j)*px); lo=min(lo,s); hi=max(hi,s); m+=s; }
  m/=9.; vec4 pad=(hi-lo)*.25+.004; float z=texture(uDepth,vUv).r; vec3 d=dirOf(vUv), w=uCam+d*min(distOf(vUv,z),9000.);
  vec4 q=uPrev*vec4(w,1.); vec2 uv=q.xy/q.w*.5+.5; bool ok=q.w>0.&&all(greaterThan(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)));
  o=ok?mix(m*.5+c*.5,clamp(texture(uPast,uv),lo-pad,hi+pad),uKeep):m;
}`;
const FINAL = COMMON + /* glsl */ `
uniform float uStars;
// Chord lengths are stable at small angles. The pixel footprint softens the
// limb even when the disc is just a few pixels wide.
vec3 bodies(vec3 d, vec3 sky, float pixel){
  float sun=length(d-uSolar.xyz), moon=length(d-uMoon.xyz);
  float lunar=1.-smoothstep(uMoon.w-pixel,uMoon.w+pixel,moon);
  float daylight=smoothstep(-uSolar.w,uSolar.w,uSolar.y);
  float disc=1.-smoothstep(uSolar.w-pixel,uSolar.w+pixel,sun);
  float halo=.86*exp(-sun*23.)+2.6*exp(-sun*98.);
  vec3 warmth=mix(vec3(1.,.34,.07),vec3(1.,.91,.76),smoothstep(.0,.29,uSolar.y));
  vec3 c=sky+(uGlow*halo*daylight+warmth*disc*90.*(1.-lunar))*smoothstep(-pixel,pixel,d.y);
  if(moon<uMoon.w+pixel && d.y>0.){
    vec3 xy=(d-uMoon.xyz)/uMoon.w;
    vec3 normal=normalize(xy-uMoon.xyz*sqrt(max(0.,1.-dot(xy,xy))));
    float phase=smoothstep(-.08,.12,dot(normal,uSolar.xyz));
    c+=vec3(.84,.89,1.)*(phase*.86+.025)*lunar*mix(.32,1.,uNight);
  }
  return c;
}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  float z=texture(uDepth,vUv).r, dist=distOf(vUv,z); vec3 d=dirOf(vUv), sky=skyOf(d), c;
  float pixel=max(length(dFdx(d)),length(dFdy(d)))*.64;
  vec4 over=vec4(0.);
  if(z>=1.){
    c=bodies(d,sky,pixel); over=texture(uColour,vUv);
    if(uStars>0.&&d.y>0.&&length(d-uMoon.xyz)>uMoon.w){ vec2 q=floor(d.xz/(d.y+.4)*260.); float r=fract(sin(dot(q,vec2(127.1,311.7)))*43758.5); c+=vec3(.6)*step(.9975,r)*uStars; } }
  else { vec4 surface=texture(uColour,vUv); c=surface.rgb+sky*(1.-surface.a); float k=uHaze*dist, h=max(uCam.y+d.y*dist,0.); float dens=exp(-(uCam.y+h)*.5/1900.); float f=1.-exp(-k*dens);
    vec3 hc=mix(skyOf(normalize(vec3(d.x,.02,d.z))),uHorizon,.4); c=mix(c,hc,f); }
  // half-size air, taking the neighbours whose depth matches this pixel
  vec2 p=vUv*uHalf-.5, b=floor(p), f=p-b; vec4 sum=vec4(0.); float w=0.; float me=min(dist,60000.);
  for(int j=0;j<2;j++) for(int i=0;i<2;i++){ vec2 q=(b+vec2(i,j)+.5)/uHalf; float dd=min(distOf(q,texture(uDepth,q).r),60000.); float k=(i==0?1.-f.x:f.x)*(j==0?1.-f.y:f.y)*(1./(.02+abs(dd-me)/me))+1e-5; sum+=k*texture(uAir,q); w+=k; }
  vec4 air=sum/w; c=c*air.a+air.rgb; c=c*(1.-min(over.a,1.))+over.rgb; c*=1.+uFlash*.35;
  // Preserve a little colour in sunlit fields and roll the highlights into the sky.
  c=aces(c*.69); c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,.91); c=pow(c,vec3(1./2.2)); float v=length(vUv-.5); c*=1.-.32*v*v; c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5)-.5)/255.; o=vec4(c,1.);
}`;

export class Sky {
  constructor(renderer, { scale = 0.5, steps = 34 }) {
    this.r = renderer; this.scale = scale;
    const u = this.u = { ...U, uDepth: { value: null }, uColour: { value: null }, uAir: { value: null }, uInv: { value: new T.Matrix4() }, uCam: { value: new T.Vector3() }, uZenith: { value: new T.Color() }, uHorizon: { value: new T.Color() }, uGlow: { value: new T.Color() }, uHaze: { value: 4e-5 }, uSize: { value: new T.Vector2() }, uHalf: { value: new T.Vector2() }, uSmall: { value: small }, uSteps: { value: steps }, uShallow: { value: 1 }, uFrame: { value: 0 }, uStars: { value: 0 }, uSolar: { value: new T.Vector4() }, uMoon: { value: new T.Vector4() }, uPast: { value: null }, uPrev: { value: new T.Matrix4() }, uKeep: { value: 0 } };
    const mk = (fs) => new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false });
    this.air = mk(AIR); this.blend = mk(BLEND); this.final = mk(FINAL); this.quad = new T.Mesh(new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), this.air); this.quad.frustumCulled = false; this.cam = new T.Camera();
    this.rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4, depthTexture: new T.DepthTexture(4, 4, T.FloatType) });
    const h = () => new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false }); this.half = h(); this.past = [h(), h()];
  }
  size(w, h) { this.rt.setSize(w, h); const a = Math.ceil(w * this.scale), b = Math.ceil(h * this.scale); this.half.setSize(a, b); for (const t of this.past) t.setSize(a, b); this.u.uKeep.value = 0; this.u.uHalf.value.set(a, b); this.u.uSize.value.set(w, h); }
  /** Colours of sun and sky for the sun's height, cloud and moisture. */
  light(lamp, wx) {
    const sun = lamp.sun, night = 1 - T.MathUtils.smoothstep(sun[1], -0.13, 0.03);
    const y = sun[1], day = T.MathUtils.smoothstep(y, -0.12, 0.22), low = 1 - T.MathUtils.smoothstep(y, 0.02, 0.42), up = T.MathUtils.smoothstep(y, -lamp.solar.radius, .085) * (1 - lamp.solar.hidden), grey = Math.pow(wx.cloud, 3), C = (r, g, b) => new T.Color(r, g, b);
    this.u.uSolar.value.set(...sun, lamp.solar.radius);
    this.u.uMoon.value.set(...lamp.moon.dir, lamp.moon.radius);
    U.uSun.value.set(...lamp.dir).normalize();
    U.uNight.value = night;
    U.uSunCol.value.copy(C(2.95, 2.72, 2.38).lerp(C(3.3, 1.75, 0.72), low * 0.9)).multiplyScalar(up);
    if (lamp.kind !== "sun") { U.uSunCol.value.copy(C(0.36, 0.46, 0.72)).multiplyScalar(lamp.lit * (1 + wx.cloud * 0.8)); }
    const z = C(0.018, 0.032, 0.085).lerp(C(0.048, 0.23, 0.62), day), h = C(0.06, 0.085, 0.16).lerp(C(0.65, 0.81, 1.03), day).lerp(C(0.98, 0.6, 0.36), low * day * 0.55);
    const gz = C(0.5, 0.55, 0.62).multiplyScalar(0.96 * day).add(C(0.035, 0.047, 0.08).multiplyScalar(1 - day)), gh = C(0.62, 0.67, 0.72).multiplyScalar(0.96 * day).add(C(0.07, 0.09, 0.145).multiplyScalar(1 - day));
    this.u.uZenith.value.copy(z.lerp(gz, grey * 0.75)); this.u.uHorizon.value.copy(h.lerp(gh, grey * 0.7));
    // Sunset afterglow stays on the solar horizon after the Moon takes over.
    this.u.uGlow.value.copy(C(1.04,.94,.77).lerp(C(1.42,.54,.17),low))
      .multiplyScalar(T.MathUtils.smoothstep(y,-.16,.02) * (1 - grey*.8) * (1 - lamp.solar.hidden));
    const dusk = low * T.MathUtils.smoothstep(y,-.18,-.02);
    this.u.uHorizon.value.lerp(C(.81,.38,.18), dusk*.4*(1-grey));
    U.uAmb.value.copy(C(0.1, 0.145, 0.26).lerp(C(0.5, 0.64, 0.92), day)).lerp(C(0.8, 0.85, 0.92).multiplyScalar(0.92 * day).add(C(0.11, 0.145, 0.235).multiplyScalar(1 - day)), wx.cloud * 0.75); U.uBounce.value.set(0.2, 0.2, 0.14).multiplyScalar(0.12 + day * 0.9).lerp(new T.Color(0.4, 0.45, 0.55).multiplyScalar(0.14 + day), U.uSnow.value * 0.6);
    const spread = Math.max(0, wx.T - wx.Td); this.visibility = 9 + 4.2 * Math.min(12, spread); this.u.uHaze.value = 4.1 / (this.visibility * 1000); this.u.uStars.value = (1 - T.MathUtils.smoothstep(y, -0.2, -0.06)) * (1 - wx.cloud);
  }
  draw(scene, camera, frame) {
    const { r, u } = this; u.uInv.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse); u.uCam.value.copy(camera.position); u.uFrame.value = frame % 64;
    u.uDepth.value = null; u.uColour.value = null; r.setRenderTarget(this.rt); r.setClearColor(0, 0); r.clear(); r.render(scene, camera);
    u.uDepth.value = this.rt.depthTexture; u.uColour.value = this.rt.texture; u.uAir.value = null; this.quad.material = this.air; r.setRenderTarget(this.half); r.render(this.quad, this.cam);
    const [to, from] = this.past; u.uAir.value = this.half.texture; u.uPast.value = from.texture; this.quad.material = this.blend; r.setRenderTarget(to); r.render(this.quad, this.cam);
    u.uPrev.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); u.uKeep.value = 0.88; this.past.reverse();
    u.uAir.value = to.texture; this.quad.material = this.final; r.setRenderTarget(null); r.render(this.quad, this.cam);
  }
}
