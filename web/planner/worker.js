import { load } from "../js/route.js";
import { fingerprint, samples, track } from "./recordings.js";
import { analyse } from "./analysis.js";
import { manual, weather } from "./weather.js";

self.onmessage = async ({ data }) => {
  try {
    const { job, file, id, input, scenario, rider } = data;
    if (job==="profile") {
      postMessage(fingerprint(await samples(file),rider,data.wx ?? manual(input)));
      return;
    }
    const route = file ? await track(file) : await load(id);
    if (route.ready!==route.n || route.foot && !file) throw Error("Select a cycling course with complete elevation.");
    const points = Array.from({length:Math.min(1601,route.n)},(_,i)=>i);
    for (let i=0;i<points.length;i++) {
      const s = route.length*i/(points.length-1), { E,N,z,grade } = route.at(s);
      points[i] = { s,E,N,z,grade };
    }
    const course = { passes:route.marks.filter(m=>m.kind==="saddle" && m.name).map(({name,s})=>({name,s})), id:route.id, name:route.name, where:route.where, length:route.length, half:route.half, climb:route.climb,
      high:route.high, steepest:route.steepest, shelter:!!route.shelter, points, elapsed:route.elapsed,
      flat:route.flatEstimate, credit:route.doc.terrain?.credit };
    postMessage({ course });
    scenario.weather = await weather(route,input);
    if (input.mode!=="Manual") postMessage({ simulating:true });
    let last=-1;
    const progress = v=>{
      const percent = Math.floor(v*100);
      if (percent!==last) postMessage({ percent:last=percent });
    };
    const result=analyse(route,scenario,job,progress);
    postMessage({ job, scenario, result });
  } catch (error) { postMessage({ error:error.message }); }
};
