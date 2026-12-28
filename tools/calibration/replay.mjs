// Offline calibration only. Reuse the planner's motion, gear, effort and brake logic.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { decode, SEMI, MSG } from "../../web/js/fit.js";
import { track } from "../../web/planner/recordings.js";
import { create, prepare, move } from "../../web/planner/physics.js";
import { OPEN } from "../../web/js/shelter.js";
import { profile } from "../../web/planner/presets.js";

export const calm = { T:20, msl:1013, w10:[0,0], bearing:0 };

export function weather(t, T, msl, speed, from) {
  const angle = from*Math.PI/180;
  return { t, T, msl, e:-speed*Math.sin(angle), n:-speed*Math.cos(angle) };
}

export function interpolate(rows, t) {
  const i = rows.findIndex(r => r.t >= t);
  if (i<0 || t<rows[0].t) throw Error("Weather does not cover ride");
  const b = rows[i], a = b.t===t ? b : rows[i-1];
  if (b.t-a.t>2*3600000) throw Error("Weather gap exceeds two hours");
  const f = a===b ? 0 : (t-a.t)/(b.t-a.t);
  const mix = k => a[k]*(1-f)+b[k]*f;
  const e=mix("e"), n=mix("n"), T=mix("T"), msl=mix("msl");
  if (![e,n,T,msl].every(Number.isFinite)) throw Error("Missing weather");
  return { T, msl, w10:[e,n], bearing:Math.atan2(-e,-n)*180/Math.PI };
}

export function records(bytes) {
  const { files, warnings } = decode(bytes);
  if (warnings.length) throw Error(warnings[0]);
  return files.flat().filter(m=>m.num===MSG.record).map(({t,f})=>({
    t, lat:f[0]/SEMI, lon:f[1]/SEMI, z:(f[78]??f[2])/5-500,
    d:f[5]/100, v:(f[73]??f[6])/1000, rpm:f[4], watts:f[7],
  }));
}

// Match the cumulative GPS distance used by track() for its altitude profile.
// Keep FIT distance as a separate reference for scoring.
function locate(points, length) {
  let last, d=0;
  for (const q of points) {
    if (!(Math.abs(q.lat)<89 && Math.abs(q.lon)<=180)) continue;
    if (last) d+=111195*Math.hypot(q.lat-last.lat,(q.lon-last.lon)*Math.cos((q.lat+last.lat)*Math.PI/360));
    q.s=d;
    last=q;
  }
  for (const q of points) q.s*=length/d;
}

export async function loadRide(dir, id, {withStation=true}={}) {
  const bytes = await readFile(join(dir,id+".fit"));
  const points=records(bytes), route=await track(new File([bytes],id+".fit"));
  locate(points,route.length);
  const {hourly:h} = JSON.parse(await readFile(join(dir,id+".json"),"utf8"));
  const grid = h.time.map((t,i) => {
    const values = [h.temperature_2m[i],h.pressure_msl[i],h.wind_speed_10m[i],h.wind_direction_10m[i]];
    if (!values.every(Number.isFinite)) throw Error("Incomplete ERA5 data for "+id);
    return weather(Date.parse(t+"Z"),...values);
  });
  const reports = withStation ? JSON.parse(await readFile(join(dir,id+".station.json"),"utf8")) : [];
  const station = reports.map(([t,T,speed,from])=>weather(Date.parse(t),T,0,speed,from));
  for (const q of points) {
    q.calm=calm;
    q.grid=interpolate(grid,q.t);
    if (withStation) {
      q.station=interpolate(station,q.t);
      q.station.msl=q.grid.msl;
    }
    q.density={...q.grid,w10:[0,0],bearing:0};
  }
  return { id, points, route };
}

export function segments({points,route}, seconds=30) {
  const windows=[];
  for (let i=0;i+seconds<points.length;i+=seconds) {
    const p=points.slice(i,i+seconds+1), first=p[0], last=p.at(-1);
    if (!(first.s < route.length-25*seconds && last.d>first.d)) continue;
    if (!p.every((q,j)=>q.t===first.t+j*1000 && Number.isFinite(q.s+q.z+q.d+q.v) &&
        q.v>=4 && (!j || q.v-p[j-1].v>=-1.5) && q.watts>=0 && q.watts<=2500)) continue;
    if (p.filter(q=>q.rpm>=0 && q.rpm<=200).length<.8*p.length) continue;
    windows.push({i, seconds, distance:last.d-first.d, grade:(last.z-first.z)/(last.d-first.d)});
  }
  return windows;
}

export function replay({points,route}, {wx="grid",mass=68,bike=8,measured=0,crr=.004,
  exposure=OPEN,hz=5,raw=false,controls=null}={}, window) {
  const r=create({...profile("Reference"),mass,bike,measured,crr},route);
  if (!window && points.some((q,i)=>q.t!==points[0].t+i*1000 || !Number.isFinite(q.watts))) {
    throw Error("Power gap");
  }
  const start=window?.i??0, n=window?.seconds??points.length-1;
  r.draft=0;
  if (window) { r.s=points[start].s; r.v=points[start].v; }
  const origin=r.s, dt=1/hz;
  let lost=0, brakes=0, at95, at75;
  const action=controls?.(); // Independent state for each replay or reset window.
  for (let j=0;j<n;j++) {
    const q=points[start+j];
    const source=q[wx];
    const weather=exposure===OPEN ? source : {...source,w10:source.w10.map(v=>v*exposure/OPEN)};
    for (let k=0;k<hz;k++) {
      const before=r.s;
      prepare(r,route,weather,false);
      if (raw) {
        r.target=q.watts*r.ratio.efficiency/.975;
        r.step(dt,r.road,r.ahead,{wind:r.wind,cross:r.cross,rho:r.rho,direct:true,cadence:q.rpm});
      } else {
        // Only the requested power, simulated motion and route reach the policy.
        const brake=action ? action(r,q.watts,k===0) : 0;
        move(r,q.watts,dt,brake);
        lost+=(q.watts-r.watts)*dt;
      }
      if (r.brake) brakes+=dt;
      if (!window && at75===undefined && r.s>=route.length*.75) {
        at75=j+(k+(.75*route.length-before)/(r.s-before))*dt;
      }
      if (!window && at95===undefined && r.s>=route.length*.95) {
        at95=j+(k+(.95*route.length-before)/(r.s-before))*dt;
      }
      if (r.s>=route.length) {
        if (window) throw Error("Window overshot route");
        const finish=j+(k+(route.length-before)/(r.s-before))*dt;
        return {finish,at75,at95,lost,brakes};
      }
    }
  }
  return {at75,at95,distance:r.s-origin,remaining:route.length-r.s,lost,brakes};
}

export function score(ride, options, windows=ride.windows) {
  let total=0, signed=0, absolute=0;
  for (const w of windows) {
    const delta=replay(ride,options,w).distance-w.distance;
    total+=w.distance;
    signed+=delta;
    absolute+=Math.abs(delta);
  }
  if (!total) throw Error("No usable segments for "+ride.id);
  return { bias:100*signed/total, error:100*absolute/total };
}

export function pedalling(ride, window) {
  const {i,seconds}=window;
  const active=ride.points.slice(i,i+seconds).filter(q=>q.rpm>0 && q.rpm<=200 && q.watts>0);
  return active.length>=.8*seconds;
}

export const mean = values => values.reduce((a,b)=>a+b,0)/values.length;

// Equal ride weights so a long day does not dominate. Search a bounded grid,
// then refine locally. "measured" overrides the pose model with a constant CdA.
export function fit(training, options={}) {
  const rows=training.map(r=>[r,r.windows.filter(w=>pedalling(r,w))]);
  let best;
  const seen=new Set();
  function search(lo,hi,dm,left,right,da) {
    for (let mass=lo;mass<=hi;mass+=dm) for (let area=left;area<=right;area+=da) {
      if (mass<55 || mass>100 || area<220 || area>520 || seen.has(mass*1000+area)) continue;
      seen.add(mass*1000+area);
      const params={...options,mass,measured:area/1000};
      const loss=mean(rows.map(([r,w])=>score(r,params,w).error));
      if (!best || best.loss>loss) best={params,loss};
    }
  }
  search(55,100,5,220,520,30);
  const {mass,measured}=best.params;
  search(mass-5,mass+5,1,Math.round(measured*1000)-30,Math.round(measured*1000)+30,5);
  return best;
}
