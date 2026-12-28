import { interpolate } from "./playback.js";
// A separate frame gives the streamed terrain, WebGL context and workers the
// lifetime of this replay. Never start Game, history, devices or the relay here.
import * as T from "../vendor/three.module.min.js";
import { model } from "../js/rider.js";
import { load } from "../js/route.js";
import { track } from "./recordings.js";
import { Terrain } from "../js/terrain.js";
import { Near } from "../js/near.js";
import { Sky } from "../js/sky.js";
import { U } from "../js/shade.js";
import { lamp } from "../js/moon.js";

let time=0, view=0, stopped=false, terrain, renderer;
const note=document.querySelector("span");
window.seek=t=>{time=t;};
window.view=()=>{view=(view+1)%3;};
onkeydown=e=>{if(e.code==="KeyV") window.view();};
addEventListener("pagehide",()=>{
  stopped=true;
  for (const w of terrain?.workers??[]) w.terminate();
  renderer?.dispose();
});

// A narrow ribbon under the wheels keeps the course visible before remote
// ground arrives, and provides an offline surface for private tracks.
function roadMesh(route,E,N) {
  const positions=[], indices=[];
  for (let i=0;i<=Math.ceil(route.length/2);i++) {
    const p=route.at(i*2);
    for (const side of [-route.half,route.half]) positions.push(p.E-E-p.hy*side,p.z-.025,N-p.N-p.hx*side);
    const k=2*i;
    if (i) indices.push(k-2,k-1,k,k,k-1,k+1);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute("position",new T.Float32BufferAttribute(positions,3));
  geo.setIndex(indices);
  return new T.Mesh(geo,new T.MeshBasicMaterial({color:0x53595b,side:T.DoubleSide}));
}

async function start({course,scenario,input,result},selected,file,ghost) {
  const route=file ? await track(file) : await load(course.id);
  if (stopped) return;
  renderer=new T.WebGLRenderer({canvas:document.querySelector("canvas")});
  renderer.autoClear=false;
  renderer.outputColorSpace=T.LinearSRGBColorSpace;
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(62,1,.15,70000);
  const sky=new Sky(renderer,{scale:.5,steps:16});
  const start=Date.parse(input.date+"Z"), wx=scenario.weather;
  const E=route.E[0],N=route.N[0];
  const [lat,lon]=route.toWGS(E,N), light=lamp(start,lat,lon,!!route.grid);
  const sun=new T.DirectionalLight(0xffffff,2), fill=new T.HemisphereLight(0xffffff,0x697055,1.5);
  const road=roadMesh(route,E,N);
  scene.add(sun,fill,road);
  sun.position.set(...light.dir);
  sky.light(light,wx);
  U.uCover.value=wx.cloud;U.uBase.value=route.high+900;U.uTop.value=route.high+1600;
  U.uRidge.value=1;U.uFlat.value=wx.rain;
  let near;
  if (!file) {
    terrain=new Terrain(scene,{workers:2,radius:800});
    near=new Near(terrain,scene);
    terrain.reset(E,N,new Date(start).getUTCMonth()+1,light.dir,route.terrain);
  }
  const riders=result.race.map(r=>{
    const color=scenario.teams[r.team].color;
    const bike=model({jersey:color,helmet:color},{batch:true});
    scene.add(bike);
    return { ...r,bike };
  });
  if (ghost) {
    const bike=model({jersey:"#84eaff",helmet:"#84eaff"},{batch:true});
    bike.traverse(m=>{
      if (!m.material) return;
      m.material.transparent=true;
      m.material.opacity=.46;
      m.material.depthWrite=false;
      m.material.color.lerp(new T.Color("#69eaff"),.55);
    });
    scene.add(bike);
    riders.push({...ghost,bike,ghost:true});
  }
  function size() {
    camera.aspect=innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight,false); sky.size(innerWidth,innerHeight);
    U.uPx.value=innerHeight/(2*Math.tan(camera.fov*Math.PI/360));
  }
  size(); onresize=size;
  let frame=0;
  function draw() {
    if (stopped) return;
    const focus=riders[selected], follow=interpolate(focus.trace,time), here=route.at(follow.s);
    terrain?.update(here.E,here.N,here.hx*follow.v,here.hy*follow.v);
    near?.update(here.E,here.N,route);
    if (terrain) terrain.clock.value=performance.now()/1000;
    road.visible=!terrain || terrain.fine(here.E,here.N)===null;
    note.textContent=focus.name+" · "+["Chase","Saddle","High"][view]+(file?" · Track only":terrain.fine(here.E,here.N)===null?" · Waiting for terrain":"");
    for (const r of riders) {
      const { s,lane:recorded,crank,v }=interpolate(r.trace,time), g=r.bike;
      // Shift only the visual ghost when their paths coincide.
      const lane=r.ghost && Math.abs(recorded-follow.lane)<.7 ?
        T.MathUtils.clamp(follow.lane+(follow.lane>0?-.9:.9),.4-route.half,route.half-.4) : recorded;
      g.visible=(r!==focus||view!==1)&&time<=r.time&&Math.abs(s-follow.s)<300;
      const p=route.at(s);
      g.position.set(p.E-E-p.hy*lane+p.hx*Math.min(0,s),p.z+.01,N-p.N-p.hx*lane-p.hy*Math.min(0,s));
      g.rotation.set(0,0,0);
      g.rotateY(Math.atan2(-p.hx,p.hy));g.rotateX(Math.atan(p.grade));
      g.rotateZ(T.MathUtils.clamp(Math.atan(v*v*p.bend/9.81),-.6,.6));
      g.userData.pose(crank,s/.335);
    }
    const back=[6,0,15][view], up=[2.3,1.62,6][view];
    const look=route.at(follow.s+4), pos=focus.bike.position;
    camera.position.set(pos.x-look.hx*back,pos.y+up-here.grade*back*.65,pos.z+look.hy*back);
    camera.lookAt(pos.x+look.hx*8,pos.y+1+here.grade*8,pos.z-look.hy*8);
    U.uTime.value=time;
    U.uContact.value.set(pos.x,pos.z,here.hx,-here.hy);
    sky.draw(scene,camera,frame++);
    requestAnimationFrame(draw);
  }
  draw();
}
window.start=(report,selected,file,t,ghost)=>{
  time=t;
  start(report,selected,file,ghost).catch(e=>{note.textContent="Replay unavailable. "+e.message;});
};
