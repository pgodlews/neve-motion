// Offline experiment only. Measured inputs, sources and transfer assumptions
// are documented in docs/CONTROLLED_VALIDATION.md.
import { readFileSync } from "node:fs";
import { raceWake } from "../../web/planner/race.js";
import { mean } from "./replay.mjs";
import { policy } from "./effects.mjs";

export const measurements={
  // Bicycle Rolling Resistance, CRR speed test. Speed m/s, mean dimensionless Crr.
  rolling:[[4,.00346],[6,.00362],[8,.00378],[10,.00386]],
  // Barry et al. Table 3 positions 1, 2 and 3 (m²).
  road:{hoods:.343,drops:.332,tuck:.306},
  // Lee et al. Table 2. Approach km/h, magnitude of net deceleration (m/s²).
  brake:[[12,1.31],[17,1.56],[22,1.73]]
};

export const passes=readFileSync(new URL("./pairs.csv",import.meta.url),"utf8")
  .trim().split("\n").slice(1).map(line=>{
    const [pair,x,y,z]=line.split(",");
    return {pair,x:+x,y:+y,saving:+z};
  });

function line(data) {
  const x=mean(data.map(p=>p[0])), y=mean(data.map(p=>p[1]));
  const slope=mean(data.map(([u,v])=>(u-x)*(v-y)))/mean(data.map(([u])=>(u-x)**2));
  const intercept=y-x*slope;
  return {slope,intercept,at:value=>intercept+slope*Math.max(data[0][0],Math.min(data.at(-1)[0],value))};
}

// Least squares over gap and absolute lateral offset in the 4TU experiment.
// No extrapolation to a whole peloton or to positions outside the trial.
export function fitWake(rows) {
  const avg=k=>mean(rows.map(p=>p[k]));
  const cov=(a,b)=>mean(rows.map(p=>p[a]*p[b]))-avg(a)*avg(b);
  const xx=cov("x","x"), yy=cov("y","y"), xy=cov("x","y");
  const det=xx*yy-xy*xy;
  if (!(det>0)) throw Error("Need independent gap and lateral variation");
  const gap=(cov("x","saving")*yy-cov("y","saving")*xy)/det;
  const offset=(cov("y","saving")*xx-cov("x","saving")*xy)/det;
  const intercept=avg("saving")-gap*avg("x")-offset*avg("y");
  return {gap,offset,intercept,at:(x,y)=>Math.max(0,Math.min(1,intercept+gap*x+offset*Math.abs(y)))};
}

export const roll=line(measurements.rolling), brake=line(measurements.brake);
export const wake=fitWake(passes);
export const scenarioSaving=wake.at(.60,.06);

export function checkWake() {
  // Lead rider comes first. Solo drag areas from the authors' Table 1.
  const solo={A:.205,B:.182,C:.204};
  const folds=[...Map.groupBy(passes,p=>p.pair)].map(([pair,test])=>{
    const train=passes.filter(p=>p.pair!==pair), fit=fitWake(train);
    const mae=fn=>100*mean(test.map(p=>Math.abs(p.saving-fn(p))));
    return {pair,n:test.length, fitted:mae(p=>fit.at(p.x,p.y)),
      constant:mae(()=>mean(train.map(p=>p.saving))),
      matched:mae(p=>raceWake({s:0,lane:p.y},[{s:p.x+1.75,lane:0,cda:solo[p.pair[0]]}],12.5,0)),
      planner:mae(p=>raceWake({s:0,lane:p.y},[{s:p.x+1.75,lane:0}],12.5,0))};
  });
  const pooled=k=>folds.reduce((s,v)=>s+v.n*v[k],0)/passes.length;
  return {folds,fitted:pooled("fitted"),constant:pooled("constant"),matched:pooled("matched"),planner:pooled("planner")};
}

// Calibrate the strength of braking separately from its onset. Transfer the
// measured deceleration to a coasting approach to a known curve. No road
// geometry means no extra brake command. Retain the planner's automatic brake.
export function approach(r,watts) {
  if (watts!==0 || r.v<12/3.6) return 0;
  const a=brake.at(3.6*r.v);
  const mustSlow=r.ahead.some(([d,bend])=>r.v**2>4.6/Math.max(Math.abs(bend),1e-4)+2*a*d);
  if (!mustSlow) return 0;
  // The experiment measured total deceleration. Subtract passive losses.
  const air=r.v-r.wind, angle=Math.atan(r.road.grade);
  const drag=.5*r.rho*r.cda*(1-r.draft)*air*Math.hypot(air,r.cross);
  const passive=drag/(r.mass+r.bike)+9.81*(Math.sin(angle)+r.crr*Math.cos(angle));
  return Math.max(0,Math.min(1,(a-passive)/5.5));
}

export function controls({tire=true,pose=true,corner=false,light=0}={}) {
  return ()=>{
    // The amplitude comes only from controlled pairs. Occurrence is unknown.
    const draft=light ? policy({light,saving:scenarioSaving})() : null;
    return (r,watts,newSecond)=>{
      if (tire) r.crr=roll.at(r.v);
      if (pose) {
        const road=measurements.road;
        r.cda*= (road[r.pose]??road.hoods)/road.hoods;
      }
      if (draft) draft(r,watts,newSecond);
      return corner ? approach(r,watts) : 0;
    };
  };
}
