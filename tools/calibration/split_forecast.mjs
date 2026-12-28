// Training and evaluation are separated by event. Team identities may recur.
import {dutch,line,lineWake,mean} from "./groups.mjs";

export const readSplits = csv => csv.trim()
  .split("\n").slice(1).map(row=>{
    const [meet,category,round,team,heat,...times]=row.split(",");
    return {meet,category,round,team,heat,s:times.map(Number)};
  });

const median=xs=>{
  const sorted=xs.toSorted((a,b)=>a-b);
  return (sorted[Math.floor(xs.length/2)]+sorted[Math.ceil(xs.length/2)-1])/2;
};
const leg=(r,k)=>r.s[k]-r.s[k-1];
const qualifying=(rows,r)=>rows.find(q=>q.round==="Q" && q.meet===r.meet &&
  q.category===r.category && q.team===r.team);

// A flying kilometre, with four 2 m handover losses and one exposed
// returning rider for 2.7 s per change. Only aggregate means are identifiable.
function physics(mode) {
  const wake=n=>lineWake(line(Array(n).fill(dutch.cda)),mode);
  const drag=[3,4].map(n=>[1-mean(wake(n)),1-mean([...wake(n-1),0])]);
  function watts(seconds,k) {
    const [normal,changing]=drag[k===3 ? 0 : 1];
    const v=1008/seconds, fraction=4*2.7/seconds;
    const air=.6*dutch.cda*v**3*(normal+fraction*(changing-normal));
    return (air+dutch.mass*9.81*.003*v)/.975;
  }
  function duration(w,k) {
    let lo=30, hi=120;
    for(let n=0;n<32;n++) {
      const mid=(lo+hi)/2;
      if(watts(mid,k)>w) lo=mid;
      else hi=mid;
    }
    return (lo+hi)/2;
  }
  return {watts,duration};
}

export function train(rows,mode) {
  const {watts,duration}=physics(mode);
  const first=rows.filter(r=>r.round==="R1");
  const launch=median(first.map(r=>r.s[0]-qualifying(rows,r).s[0]));
  const between=[1,2,3].map(k=>median(first.map(r=>
    watts(leg(r,k),k)/watts(leg(qualifying(rows,r),k),k))));
  const later={};
  for(const round of ["Q","R1"]) {
    const same=rows.filter(r=>r.round===round);
    later[round]=[2,3].map(k=>({
      ratio:median(same.map(r=>watts(leg(r,k),k)/watts(leg(r,1),1))),
      time:median(same.map(r=>leg(r,k)/leg(r,1)))
    }));
  }
  return {
    params:{launch,between,later},
    before(q) {
      return q.s[0]+launch+between.reduce((sum,x,i)=>
        sum+duration(x*watts(leg(q,i+1),i+1),i+1),0);
    },
    halfway(round,k1,k2) {
      const w=watts(k2-k1,1);
      const end=(power)=>later[round].reduce((s,f,i)=>s+duration(w*power(f),i+2),k2);
      return {steady:k2+2*(k2-k1),timeOnly:k2+(k2-k1)*later[round].reduce((s,f)=>s+f.time,0),
        levelPower:end(()=>1),forecast:end(f=>f.ratio)};
    }
  };
}

export function forecasts(rows) {
  const training=rows.filter(r=>r.meet==="Milton");
  const planner=train(training,"planner"), fit=train(training,"track");
  const pre=[],live=[];
  for(const r of rows.filter(r=>r.meet==="Worlds")) {
    const {category,team,round,heat,s:[k1,k2,,finish]}=r;
    const meta={category,team,round,heat,finish};
    if(round==="R1") {
      const q=qualifying(rows,r);
      pre.push({...meta,repeat:q.s[3],planner:planner.before(q),forecast:fit.before(q)});
    }
    live.push({...meta,k1,k2,...fit.halfway(round,k1,k2),
      planner:planner.halfway(round,k1,k2).forecast});
  }
  return {pre,live,params:fit.params};
}
