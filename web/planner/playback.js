export function interpolate(trace,t) {
  let i=0,j=trace.length-1;
  while (j-i>1) {
    const k=(i+j)>>1;
    if (trace[k].t<t) i=k; else j=k;
  }
  const a=trace[i],b=trace[j],u=Math.min(1,(t-a.t)/(b.t-a.t));
  const get=k=>a[k]+u*(b[k]-a[k]);
  return { ...a, power:get("power"), w:get("w"), rpm:get("rpm"), s:get("s"), lane:get("lane"), v:get("v"), crank:get("crank") };
}

// Top view of a moving stretch of tarmac, with the complete race above it.
// The narrow road is deliberately exaggerated in the transverse direction.
export function peloton(canvas,course,teams,race,focus,t,ghost) {
  const width=canvas.clientWidth, height=canvas.clientHeight;
  if (canvas.width!==width*2 || canvas.height!==height*2) {
    canvas.width=width*2; canvas.height=height*2;
  }
  const g=canvas.getContext("2d");
  g.setTransform(2,0,0,2,0,0);
  g.fillStyle="#112c30";g.fillRect(0,0,width,height);
  g.fillStyle="#a3bdbc";g.font="11px system-ui";g.textAlign="left";
  g.fillText("START",16,22);g.textAlign="right";g.fillText("FINISH",width-16,22);
  g.fillStyle="#416365";g.fillRect(22,42,width-44,3);
  const origin=interpolate(focus.trace,t).s;
  const split=ghost && race.length===1;
  const separation=split ? interpolate(ghost.trace,t).s-origin : 0;
  const span=Math.max(width<520?28:55,Math.abs(separation)*1.45);
  const mid=height/2+23;
  const x=s=>width*(split ? .5 : .4)+(s-origin-separation/2)*width/span;
  g.fillStyle="#365055";g.fillRect(0,80,width,height-121);
  g.fillStyle="#91a5a6";g.fillRect(0,83,width,1);g.fillRect(0,height-45,width,1);
  if (split) {
    g.fillStyle="#243f45";g.fillRect(0,mid,width,height-mid-45);
    g.fillStyle="#c9dbde";g.textAlign="center";
    g.fillText(Math.abs(separation).toFixed(1)+" m apart",width/2,22);
  }
  const tick=Math.max(5,Math.ceil(span/30)*5);
  for(let offset=-span+span%tick;offset<span;offset+=tick) {
    const m=origin+offset;
    g.fillStyle="#597073";g.fillRect(x(m),86,1,height-132);
    g.fillStyle="#b9cecf";g.textAlign="center";g.fillText(Math.round(offset)+" m",x(m),height-17);
  }
  for (const s of [course.length,0]) {
    g.fillStyle="#ecefde";g.fillRect(x(s),81,3,height-125);
  }
  const pack=ghost ? [...race,ghost] : race;
  for (const r of pack) {
    const p=interpolate(r.trace,t), color=r===ghost?"#85efff":teams[r.team].color;
    g.fillStyle=color;
    g.beginPath();g.arc(22+Math.max(0,p.s)/course.length*(width-44),split?(r===ghost?53:33):43,r===focus||r===ghost?7:5,0,7);g.fill();
    if (r===focus||r===ghost) {g.strokeStyle="white";g.lineWidth=1.5;g.stroke();}
    if (t>r.time && r!==focus && r!==ghost) continue;
    const u=x(p.s), v=split?mid+(r===ghost?32:-32):mid-p.lane*(height-138)/(2*course.half);
    if (u<0 || u>width) continue;
    g.globalAlpha=r===ghost ? .74 : 1;
    g.lineWidth=3;g.strokeStyle="#07171b";g.lineCap="round";
    g.beginPath();g.moveTo(u-12,v);g.lineTo(u+12,v);g.stroke();
    g.beginPath();g.ellipse(u,v,8,5,0,0,Math.PI*2);g.fill();
    if (r===focus || r===ghost) {g.strokeStyle=r===ghost?color:"#d8ff65";g.lineWidth=2;g.stroke();}
    g.beginPath();g.arc(u+5,v,3.3,0,7);g.fillStyle="white";g.fill();
    g.textAlign="center";
    if (split || r===focus || r===ghost || race.length<=5) g.fillText(r===ghost?"Ghost":r.name.split(" ").at(-1),u,v-10);
    g.globalAlpha=1;
  }
}
