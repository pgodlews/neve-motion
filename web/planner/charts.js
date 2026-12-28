const map = document.querySelector("#map"), profile = document.querySelector("#profile");
const actionColor = { Steady:"#177a68", Push:"#e47539", Shelter:"#547acf", Recover:"#8fb959" };
const km = s=>(s/1000).toFixed(1);
let course, projection, base, relief, trace, marker;
function setup(canvas) {
  const w=canvas.clientWidth, h=canvas.clientHeight;
  canvas.width=w*2; canvas.height=h*2;
  const g=canvas.getContext("2d");
  g.scale(2,2);
  g.lineJoin=g.lineCap="round";
  g.font="500 11px system-ui";
  return { g,w,h };
}

const mode=document.querySelector("#mapMode");
mode.onclick=()=>{
  const active=mode.getAttribute("aria-pressed")!=="true";
  mode.setAttribute("aria-pressed",active);
  mode.textContent=active?"Show course":"Show efforts";
  drawMap();
};
function drawMap() {
  if (!course) return;
  const { g,w,h }=setup(map);
  const { west,north,scale }=projection;
  if (base) g.putImageData(base,0,0);
  const x=p=>(p.E-west)*scale, y=p=>(north-p.N)*scale;
  const pts=course.points;
  g.beginPath();
  for (const p of pts) g.lineTo(x(p),y(p));
  g.strokeStyle="#061e21ba"; g.lineWidth=7; g.stroke();
  g.strokeStyle="#c7ff61"; g.lineWidth=3.6; g.stroke();
  if (trace && mode.getAttribute("aria-pressed")==="true") {
    g.lineWidth=4;
    for (let i=1;i<pts.length;i++) {
      const a=pts[i-1], b=pts[i];
      g.beginPath();g.moveTo(x(a),y(a));g.lineTo(x(b),y(b));
      g.strokeStyle=actionColor[closest(trace,"s",b.s).action];g.stroke();
    }
  }
  const dot=(p,c,r)=>{
    g.beginPath(); g.arc(x(p),y(p),r,0,2*Math.PI); g.fillStyle=c; g.fill();
    g.strokeStyle="white";g.lineWidth=2;g.stroke();
  };
  dot(pts[0],"#137d60",5);
  const end=pts.at(-1);
  dot(end,"#13282b",5);
  g.fillStyle="white";
  g.fillRect(x(end)-1,y(end)-23,2,18);
  for (let i=0;i<4;i++) for (let j=0;j<3;j++) {
    g.fillStyle=(i+j)%2 ? "#112529" : "white";
    g.fillRect(x(end)+1+i*3.5,y(end)-23+j*3.5,3.5,3.5);
  }
  if (marker!=null) dot(pts[Math.round(marker*(pts.length-1))],"#ff773a",6);
  g.fillStyle="#e7f2f1";g.textAlign="center";g.font="600 10px system-ui";
  g.save(); if (matchMedia("(max-width:610px)").matches) g.translate(0,h-195);
  g.fillText("N",w-25,22);
  g.beginPath();g.moveTo(w-25,27);g.lineTo(w-20,41);g.lineTo(w-25,38);g.lineTo(w-30,41);g.fill();g.restore();
  const metres = 10**Math.floor(Math.log10(90/scale)), unit = metres*([5,2,1].find(k=>metres*k*scale<=90));
  g.textAlign="right"; g.fillText(unit>=1000 ? unit/1000+" km" : unit+" m",w-20,h-24);
  g.fillRect(w-20-unit*scale,h-19,unit*scale,1);
}

function project() {
  if (!course) return;
  relief?.terminate();base=null;
  const w=map.clientWidth,h=map.clientHeight;
  const east=course.points.map(p=>p.E), norths=course.points.map(p=>p.N);
  const left=Math.min(...east), dx=Math.max(...east)-left, top=Math.max(...norths), dy=top-Math.min(...norths);
  const narrow=matchMedia("(max-width:610px)").matches;
  const l=narrow ? 28 : w*.46, t=narrow ? h-155 : 50;
  const width=w-l-53,height=h-t-44;
  const scale=Math.min(width/Math.max(1,dx),height/Math.max(1,dy));
  projection={west:left-(l+(width-dx*scale)/2)/scale,north:top+(t+(height-dy*scale)/2)/scale,scale};
  drawMap();
  if (/^(region-|my-)/.test(course.id)) return;
  const job=relief=new Worker(new URL("./relief.js",import.meta.url),{type:"module"});
  job.onmessage=({data})=>{ job.terminate(); if (job===relief && data) { base=data; drawMap(); } };
  job.postMessage({...projection,scale:scale*2,width:w*2,height:h*2});
}

export function closest(points,key,value) {
  let a=0,b=points.length-1;
  while (a<b) {
    const i=(a+b)>>1;
    if (points[i][key]<value) a=i+1; else b=i;
  }
  return a && points[a][key]-value>value-points[a-1][key] ? points[a-1] : points[a];
}

function elevation() {
  if (!course) return;
  const { g,w,h }=setup(profile), pts=course.points;
  const min=Math.floor(Math.min(...pts.map(p=>p.z))/50)*50;
  const max=Math.max(min+50,Math.ceil(course.high/50)*50);
  const x=p=>42+p.s/course.length*(w-63), y=p=>h-27-(p.z-min)/(max-min)*(h-61);
  g.textAlign="right";g.fillStyle="#64777b";g.strokeStyle="#e2eae8";
  for (let i=0;i<=2;i++) {
    const z=min+(max-min)*i/2;
    g.fillText(Math.round(z)+" m",37,y({z})+3);
    g.beginPath();g.moveTo(42,y({z}));g.lineTo(w-20,y({z}));g.stroke();
  }
  const steps=w>500 ? 6 : 3;
  g.textAlign="center";
  for (let i=0;i<=steps;i++) g.fillText(km(course.length*i/steps)+(i===steps ? " km":""),42+i/steps*(w-63),h-6);
  const fill=g.createLinearGradient(0,32,0,h-26);
  fill.addColorStop(0,"#61bb9b9c");fill.addColorStop(1,"#b6e5c741");
  g.beginPath();g.moveTo(42,h-27);
  for (const p of pts) g.lineTo(x(p),y(p));
  g.lineTo(w-21,h-27);g.fillStyle=fill;g.fill();
  g.lineWidth=2.5;
  let last;
  for (const [i,p] of pts.entries()) {
    const color=trace ? actionColor[closest(trace,"s",p.s).action] : actionColor.Steady;
    if (color!==last) {
      if (last) g.stroke();
      g.strokeStyle=last=color;
      g.beginPath();g.moveTo(x(pts[i-1]||p),y(pts[i-1]||p));
    }
    g.lineTo(x(p),y(p));
  }
  g.stroke();
  let prev=-100;
  for (const pass of course.passes) {
    const p=closest(pts,"s",pass.s);
    const label=pass.name+" · "+Math.round(p.z)+" m";
    const half=g.measureText(label).width/2, pos=Math.max(half+5,Math.min(w-half-5,x(p)));
    if (pos-half<prev) continue;
    prev=pos+half+8;
    g.fillStyle="#284644";g.fillText(label,pos,19);
    g.fillRect(x(p),23,1,y(p)-23);
    g.beginPath();g.arc(x(p),y(p),3,0,Math.PI*2);g.fill();
  }
  if (marker!=null) {
    const p=pts[Math.round(marker*(pts.length-1))];
    g.fillStyle="#132f31";g.fillRect(x(p),24,1,h-51);
    g.beginPath();g.arc(x(p),y(p),4,0,7);g.fill();
  }
}
export function showCourse(c) { course=c; trace=marker=null; project(); elevation(); }
export function highlight(rider) {
  trace=rider?.trace;
  mode.hidden=!trace;
  const key=document.querySelector("#key");
  key.replaceChildren();
  if (trace) {
    for (const [action,color] of Object.entries(actionColor)) {
      const label=document.createElement("span");
      label.innerHTML='<i style="background:'+color+'"></i>'+action;
      key.append(label);
    }
    const name=document.createElement("span");
    name.textContent=rider.name;
    key.append(name);
  }
  mark(null);
}
export function mark(f) {
  if (f!=null) f=Math.min(1,Math.max(0,f));
  marker=f;
  const p=course.points[Math.round(f*(course.points.length-1))];
  const rider=trace && closest(trace,"s",p.s);
  document.querySelector("#inspect").textContent=f==null ? "" : km(p.s)+" km · "+Math.round(p.z)+" m"+(rider ? " · "+rider.action+" · "+Math.round(rider.power)+" W" : "");
  drawMap();elevation();
}
profile.onpointermove=e=>{ if (course) mark(Math.min(1,Math.max(0,(e.offsetX-42)/(profile.clientWidth-63)))); };
profile.onpointerleave=()=>{ if (course) mark(null); };
new ResizeObserver(()=>{ project(); elevation(); }).observe(map);
