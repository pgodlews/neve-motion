// Flat track, prescribed turns, common speed. No road steering or virtual gears.
import {Rider} from "../../web/js/rider-physics.js";
import {dutch, line, lineWake, mean} from "./groups.mjs";

export function relayTurns(csv) {
  const power = csv.trim()
    .split("\n").slice(1).map(row => row.split(",").slice(1).map(x => x ? Number(x) : null));

  return ["ABCD","BCDA","CDAB","DABC","ABCD","BCDA","DAB"].map((order,i) => ({
    order, metres:[5,4,4,4,3,6,6][i]*125,
    bins:(i === 0 ? power.slice(0,4) : [power[i+3]]).map(row =>
      [...order].map(id => row["ABCD".indexOf(id)]))
  }));
}

// Table 1 one-rider performances, seconds and body mass (kg).
const solo = {1:[258.8,82],2:[259,84],3:[266.7,74],4:[266,76],5:[272.2,77]};
export const sydney = {qualifier:"3245",final:"3124"};
const track = {grade:0,bend:0};

export function pursue(turns,mode,{mass=dutch.mass,cda=dutch.cda,dt=.05,gap=.12,
  exchange=2.7,rho=1.2,crr=.003,leaderOnly=false}={}) {
  if (!(dt>0 && dt<=.5 && gap>=0 && mass>0 && cda>0 && turns.length))
    throw Error("Invalid pursuit inputs");
  const rider = Object.assign(new Rider(),{mass,bike:0,cda,crr});
  const splits = [], wheels = [], changes = [];
  let t=0, end=0, split=1000;
  for (const [k,{order,metres,bins}] of turns.entries()) {
    if (bins.some(row => row.length!==order.length || row.some(w => !(w>0))))
      throw Error("Missing power for active rider");
    const wake = n => lineWake(line(Array(n).fill(cda),gap),mode);
    const normal = wake(order.length);
    // A returning leader is exposed outside the line until rejoining at the tail.
    const changing = k && order.length>1 ? [...wake(order.length-1),0] : normal;
    const start=t, costs=normal.map(()=>0);
    end+=metres+(k ? 2 : 0);
    while (rider.s<end) {
      if (t>600) throw Error("Pursuit did not finish");
      const elapsed=t-start;
      const current=bins[Math.min(bins.length-1,Math.floor(elapsed/10))];
      const draft = rider.s<125 ? normal.map(()=>0) : elapsed<exchange ? changing : normal;
      const airW=.5*rho*cda*rider.v**3/.975;
      const prev=rider.s, speed=rider.v;
      rider.target=leaderOnly ? current[0] : mean(current);
      const saving=leaderOnly ? draft[0] : mean(draft);
      rider.step(dt,track,[],{direct:true,auto:false,rho,draft:saving});
      const advance=rider.s-prev;
      const used=rider.s>end ? dt*(end-prev)/advance : dt;
      // Equal mass and speed imply common inertial and rolling terms.
      draft.forEach((d,i) => costs[i]+=used*(rider.target+(saving-d)*airW));
      if (rider.s>end) {
        rider.v=speed+(rider.v-speed)*used/dt;
        rider.s=end;
      }
      if (rider.s>=split+2*k) {
        splits.push(t+dt*(split+2*k-prev)/advance);
        split+=1000;
      }
      t+=used;
    }
    changes.push(t);
    if (bins.length===1) {
      order.split("").forEach((id,i) => wheels.push({turn:k+1,id,wheel:i+1,
        observed:bins[0][i],predicted:costs[i]/(t-start)}));
    }
  }
  return {seconds:t,splits,wheels,changes};
}

function individual(id,opts) {
  const [seconds,kg]=solo[id];
  const mass=kg+7;
  let low=150, high=850;
  for(let n=0;n<20;n++) {
    const watts=(low+high)/2;
    const time=pursue([{metres:4000,bins:[[watts]],order:id}],"planner",{...opts,mass}).seconds;
    if(time>seconds) low=watts;
    else high=watts;
  }
  return {mass,watts:(low+high)/2};
}

export function sydneyPlan(order,opts={}) {
  const riders=Object.fromEntries([...order].map(id=>[id,individual(id,opts)]));
  const mass=mean(Object.values(riders).map(r=>r.mass));
  // Equal one-lap pulls. Use individual pursuit power as a proxy for the
  // team budget. No team clock, split, or fitted race power enters this plan.
  const turns=Array.from({length:16},(_,k)=>{
    const ids=order.slice(k%4)+order.slice(0,k%4);
    return {order:ids,metres:250,bins:[[...ids].map(id=>riders[id].watts)]};
  });
  return {turns,mass,riders};
}

// Approximate x positions of the first and third change markers in Fig 3A.
// Fit one effective team area from the flying kilometre after the first turn.
// For a forward forecast, use only opening power and the planned relay lengths.
export function openingForecast(mode,turns,x1=236,x3=370) {
  const first=(x1-133)*250/602, third=(x3-133)*250/602;
  const opening=turns.slice(0,3);
  const flying=third-first;
  let lo=.08, hi=.35;
  for(let i=0;i<20;i++) {
    const cda=(lo+hi)/2;
    const {changes}=pursue(opening,mode,{cda});
    if(changes[2]-changes[0]>flying) hi=cda;
    else lo=cda;
  }
  const cda=(lo+hi)/2;
  const expected=opening[1].bins[0].map((w,i)=>(w+opening[2].bins[0][i])/2);
  const plan=turns.map(({order,metres},i)=>i<3 ? opening[i] :
    {order,metres,bins:[expected.slice(0,order.length)]});
  const remaining=plan.slice(3).reduce((s,r)=>s+r.metres,0);
  const result=pursue(plan,mode,{cda});
  return {cda,third,pace:third+flying*remaining/1000,
    forecast:third+(result.seconds-result.changes[2])};
}
