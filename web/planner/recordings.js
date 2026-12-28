import { xml, read } from "../js/import.js";
import { decode, isFIT, MSG, SEMI } from "../js/fit.js";
import { Route } from "../js/route.js";
import { aero } from "./physics.js";

export async function samples(file) {
  if (file.size > 32*1024*1024) throw Error("Use a file smaller than 32 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isFIT(bytes)) {
    const { files, warnings } = decode(bytes);
    if (warnings.length) throw Error(warnings[0]);
    return files.flat().filter(m=>m.num===MSG.record).map(({t,f})=>({
      t, lat:f[0]/SEMI, lon:f[1]/SEMI, z:(f[78]??f[2])/5-500, power:f[7], rpm:f[4],
    }));
  }
  const result = [];
  function visit(node,point,depth) {
    if (depth>60) throw Error("Invalid track structure.");
    if (["trkpt","rtept","trackpoint"].includes(node.n)) {
      point = { lat:parseFloat(node.a.lat), lon:parseFloat(node.a.lon) };
      result.push(point);
    } else if (point && node.t.trim()) {
      const field = { ele:"z", altitudemeters:"z", watts:"power", power:"power", cadence:"rpm",
        cad:"rpm", latitudedegrees:"lat", longitudedegrees:"lon" }[node.n];
      if (node.n==="time") point.t = Date.parse(node.t);
      else if (typeof field==="string") point[field] = parseFloat(node.t);
    }
    for (const c of node.c) visit(c,point,depth+1);
  }
  visit(xml(new TextDecoder().decode(bytes)),null,0);
  return result;
}

const valid = p => Math.abs(p.lat)<89 && Math.abs(p.lon)<=180;
function distance(a,b) {
  return 111195*Math.hypot(b.lat-a.lat,(b.lon-a.lon)*Math.cos((a.lat+b.lat)*Math.PI/360));
}

// Local tangent grid for tracks without a regional terrain pack. Neither coordinates
// nor activity data are sent to weather or map services.
export async function track(file) {
  const points = (await samples(file)).filter(valid);
  if (points.length < 10) throw Error("Use a track with at least ten GPS points.");
  const doc = await read(file);
  const { lat,lon } = points[0];
  doc.terrain = { lat,lon,dy:111195,dx:111195*Math.cos(lat*Math.PI/180) };
  doc.points = [];
  const route = new Route(doc);
  let d = 0;
  const profile = [];
  for (const [i,p] of points.entries()) {
    if (i) d += distance(points[i-1],p);
    if (Number.isFinite(p.z) && d > (profile.at(-1)?.[0] ?? -1)) profile.push([d,p.z]);
  }
  if (!d || Math.abs(d/route.length-1)>.15) throw Error("Track has gaps or multiple routes. Use one continuous ride.");
  const z = new Float32Array(route.n);
  if (profile.length>=2) {
    let j=0;
    for (let i=0;i<route.n;i++) {
      const s = d*i/(route.n-1);
      while (j+2<profile.length && profile[j+1][0]<s) j++;
      const [a,x] = profile[j], [b,y] = profile[j+1];
      z[i] = x+(y-x)*Math.min(1,Math.max(0,(s-a)/(b-a)));
    }
  } else route.flatEstimate = true;
  route.heights(0,z);
  const duration = (points.at(-1).t-points[0].t)/1000;
  if (duration>0) route.elapsed = duration;
  return route;
}

export function fingerprint(points,p,wx) {
  const median = xs => xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)];
  const cadences = points.map(q=>q.rpm).filter(x=>x>40 && x<160);
  const recorded = points.filter(q=>q.power>=0 && q.power<3000);
  const estimated = recorded.length<5;
  let watts = recorded.map(q=>q.power);
  if (estimated) {
    watts = [];
    let a;
    for (const b of points) {
      if (!valid(b) || !Number.isFinite(b.t) || !Number.isFinite(b.z)) continue;
      if (!a) { a=b; continue; }
      const dt = (b.t-a.t)/1000;
      if (dt<10) continue;
      const d = distance(a,b), v = d/dt;
      if (dt<60 && v>1 && v<30) {
        const angle = Math.atan2((b.lon-a.lon)*Math.cos(a.lat*Math.PI/180),b.lat-a.lat);
        const [e,n] = wx.w10, air = v-.6*(e*Math.sin(angle)+n*Math.cos(angle));
        const cross = .6*(n*Math.sin(angle)-e*Math.cos(angle));
        const rho = wx.msl*100*Math.exp(-a.z/8400)/(287*(273.15+wx.T));
        const load = (p.mass+p.bike)*9.81*((b.z-a.z)/d+p.crr)+.5*rho*aero(p,"hoods",0)*air*Math.hypot(air,cross);
        watts.push(Math.max(0,Math.min(2000,load*v/p.efficiency)));
      }
      a=b;
    }
  }
  if (watts.length<5) throw Error("Need recorded watts or a timed GPS ride with elevation and at least five 10 s intervals.");
  // Mean maximal sample windows provide starting guesses only. One unstructured
  // ride rarely contains maximal efforts at multiple durations.
  function best(n) {
    let sum=0, peak=0;
    for (let i=0;i<watts.length;i++) {
      sum += watts[i]-(watts[i-n]??0);
      peak = Math.max(sum,peak);
    }
    return peak/Math.min(n,watts.length);
  }
  const seconds = (points.at(-1).t-points[0].t)/1000;
  const step = estimated ? 10 : seconds>0 ? seconds/points.length : 1;
  const cp = Math.min(650,Math.max(80,Math.round(.95*best(Math.ceil(1200/step)))));
  const patch = { cp };
  if (!estimated) patch.sprint = Math.min(2500,Math.max(cp,Math.round(best(Math.ceil(3/step)))));
  if (cadences.length) {
    const mid = Math.round(median(cadences));
    patch.low = mid-10; patch.high = mid+10;
  }
  const note = estimated ? "High uncertainty. Inferred from GPS, elevation and "+wx.source+" wind. Braking, drafting and acceleration are unknown."
    : "Recorded watts. CP uses 95% of the best available 20 min window (or the shorter ride). Sprint uses peak 3 s power.";
  return { patch, note:note+" "+(cadences.length ? "Median cadence used. " : "")+"Review estimates before saving. W′ and recovery unchanged." };
}
