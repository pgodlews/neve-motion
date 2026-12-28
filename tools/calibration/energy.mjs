// Retrospective energy audit only. This module has no path into fitting or
// forward prediction. During the audit the actual speeds and heights are known.
import { create, prepare } from "../../web/planner/physics.js";
import { profile } from "../../web/planner/presets.js";

export function balance({kg,work,kinetic,climb,air,ground,distance},area,crr) {
  const rolling=kg*9.81*crr*ground;
  const drag=area*air;
  const residual=work-kinetic-climb-rolling-drag;
  return {rolling,drag,residual,excessN:residual/distance,
    saving:drag>0 ? -residual/drag : null};
}

// Integrate work over the recorded path. Use the measured change in energy
// at the endpoints so acceleration is not counted as extra drag.
export function energyBlock(ride,r,i,seconds=10) {
  const {points,route}=ride;
  const a=points[i], b=points[i+seconds], kg=r.mass+r.bike;
  if (!b || b.d<=a.d) return null;
  let work=0, air=0, ground=0, coast=0, active=0;
  for (let k=i;k<=i+seconds;k++) {
    const p=points[k];
    if (!Number.isFinite(p.d+p.s+p.z+p.v+p.watts) || p.v<3 || p.v>25 ||
        p.t!==a.t+1000*(k-i)) return null;
    if (k===i+seconds) break;
    const q=points[k+1], ds=q.d-p.d;
    if (ds<0 || ds>30) return null;
    r.v=(p.v+q.v)/2;
    r.s=(p.s+q.s)/2;
    prepare(r,route,p.grid,false);
    const forward=r.v-r.wind;
    air+=.5*r.rho*forward*Math.hypot(forward,r.cross)*ds;
    ground+=ds*Math.cos(Math.atan(r.road.grade));
    work+=p.watts*r.ratio.efficiency;
    if (p.watts<=15) coast++;
    if (p.watts>15 && p.rpm>0) active++;
  }
  return {kg,work,air,ground,distance:b.d-a.d,kinetic:.5*kg*(b.v*b.v-a.v*a.v),
    climb:kg*9.81*(b.z-a.z),coast,active,slowdown:a.v-b.v};
}

export function audit(ride,fit) {
  const r=create({...profile("Audit"),mass:fit.mass},ride.route);
  const out={blocks:0,coasting:0,excess:0,pedalling:0,relief:0,impossible:0};
  for (let i=0;i+10<ride.points.length;i+=10) {
    const bin=energyBlock(ride,r,i);
    if (!bin) continue;
    out.blocks++;
    const {excessN,saving}=balance(bin,fit.best.measured,fit.best.crr);
    if (bin.coast>=8) {
      out.coasting++;
      if (bin.slowdown>=1 && excessN>=10) out.excess++;
    }
    if (bin.active>=8 && bin.distance>=80 && saving!==null) {
      out.pedalling++;
      if (saving>=.20 && saving<=.50) out.relief++;
      if (saving>1) out.impossible++;
    }
  }
  return out;
}
