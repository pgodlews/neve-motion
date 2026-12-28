import { mean, replay, score } from "./replay.mjs";
import { continuousBlocks, timeAt } from "./individual.mjs";

// These rules are conditional hypotheses. No rider position, measured speed
// after initialization or observed deceleration is available to this policy.
export function policy({decel=0,saving=0,light}) {
  return ()=>{
    let coast=0, history=[], sum=0;
    return (r,watts,newSecond)=>{
      if (newSecond) {
        coast=watts<=15 ? coast+1 : 0;
        history.push(watts);
        sum+=watts;
        if (history.length>5) sum-=history.shift();
      }
      const soft=history.length===5 && watts>15 && sum/5<=light;
      r.draft=soft && r.v>=7 && Math.abs(r.road.grade)<.025 ? saving : 0;
      // Rider.step applies the stronger of manual and automatic brake demand.
      return coast>=2 && r.v>=3 ? decel/5.5 : 0;
    };
  };
}

function tune(training,base) {
  const positive=training.flatMap(r=>r.points.map(q=>q.watts).filter(w=>w>15)).sort((a,b)=>a-b);
  const light=.75*positive[Math.floor(positive.length/2)];
  const trials=[];
  for (const decel of [0,.05,.15,.30,.60]) for (const saving of [0,.10,.20,.30,.40]) {
    const controls=policy({decel,saving,light});
    const error=mean(training.map(r=>score(r,{...base,controls}).error));
    trials.push({decel,saving,error});
  }
  const best=rows=>rows.reduce((a,b)=>b.error<a.error ? b : a);
  return {light,none:trials[0],brake:best(trials.filter(t=>!t.saving)),
    shelter:best(trials.filter(t=>!t.decel)),both:best(trials)};
}

export async function compare(training,fit,read,source) {
  const {mass,baseline,best}=fit;
  const base={mass,...best}, tuned=tune(training,base);
  const fixed=best.crr===baseline.crr ? tuned : tune(training,{mass,...baseline});
  // Use the closest-to-default Crr within 0.10 percentage points of the minimum
  // as a sensitivity test for a flat training curve.
  const stable=fit.curve.filter(r=>r.error<=best.error+.10)
    .sort((a,b)=>Math.abs(a.crr-.004)-Math.abs(b.crr-.004))[0];
  const models={previous:{mass,...baseline},rolling:base,stable:{mass,...stable}};
  for (const name of ["brake","shelter","both"]) {
    models[name]={...base,controls:policy({...tuned[name],light:tuned.light})};
    models["fixed_"+name]={mass,...baseline,controls:policy({...fixed[name],light:fixed.light})};
  }
  const tests=[];
  for (let j=5;j<10;j++) {
    const r=await read(j), blocks=source==="zenodo" ? continuousBlocks(r) : [];
    const result={seq:j+1,windows:r.windows.length,blocks:blocks.length,models:{}};
    for (const [name,params] of Object.entries(models)) {
      const row=score(r,params);
      if (source==="gc") {
        const run=replay(r,params);
        row.time75=run.at75==null ? null : 100*(run.at75/timeAt(r.points,.75)-1);
        row.finish=run.finish==null ? null : 100*(run.finish/(r.points.length-1)-1);
        row.remaining=run.remaining??0;
      } else row.error300=score(r,params,blocks).error;
      result.models[name]=row;
    }
    tests.push(result);
  }
  return {...fit,stable,tuned,fixed,tests};
}
