// Offline formation fits. Source figures, assumptions and units in GROUP_VALIDATION.md.
import {raceWake} from "../../web/planner/race.js";
import {model} from "../../web/planner/config.js";

export const mean = xs => xs.reduce((a,b) => a+b,0)/xs.length;
const fraction = x => Math.max(0,Math.min(.95,x));
const fitScale = pairs => mean(pairs.map(([x,y]) => x*y))/mean(pairs.map(([x]) => x*x));
const trackGap = .12;

// Barry et al. Fig 3. Approximate % saved, indexed by rider then wheel.
const areas = [.251,.224,.225,.214];
const savings = [[6.3,43.3,54,54.8],[6,46.3,55,58.6],[3,44.2,52,55],[5.5,47,57.6,60.6]];
export function line(areas,gap=trackGap) {
  const group = areas.map((cda,i) => ({s:-i*(model.bikeLength+gap),lane:0,cda}));
  return group.map(r => raceWake(r,group,18,0));
}

export function fitLine() {
  const byWheel = areas.map(() => []);
  for (let first=0;first<4;first++) {
    const ids = areas.map((_,i) => (first+i)%4);
    const wake = line(ids.map(i => areas[i]));
    ids.forEach((id,i) => byWheel[i].push([wake[i],savings[id][i]/100]));
  }
  return byWheel.map(fitScale);
}

export const dutch = {mass:87.4, cda:.21, speed:15.75, watts:[507,334,289,286]};
const us = {mass:87.4, cda:.21, speed:60/3.6, watts:[607,430,389,389]};
const gains = fitLine();
const tunnel = raw => raw.map((x,i) => fraction(x*gains[i]));

// The field trials measure relative drag vs the front rider. Preserve the
// leader's fitted push and estimate one factor on the extra shelter behind.
const relative = wake => wake.slice(1).map(d => (d-wake[0])/(1-wake[0]));
const dutchRaw = line(Array(4).fill(dutch.cda));
export const fieldScale = fitScale(relative(tunnel(dutchRaw)).map((x,i) => [x,[.36,.45,.46][i]]));
export function lineWake(raw,mode) {
  if (mode === "planner") return raw;
  if (mode === "tunnel") return tunnel(raw);
  if (mode !== "track") throw Error("Unknown line fit");
  const w = tunnel(raw);
  return w.map(x => fraction(w[0]+(x-w[0])*fieldScale));
}

// Predict required power conditional on the measured lead demand.
// The common absolute aero term cancels when forming the ratio.
export function required(test,mode,gap=trackGap) {
  const roll = test.mass*9.81*.003*test.speed/.975;
  const wake = lineWake(line(Array(4).fill(test.cda),gap),mode);
  return relative(wake).map(d => roll+(test.watts[0]-roll)*(1-d));
}

// Kraemer et al. Fig 9a. Drag as % of solo at the same apparent yaw.
// Reserve the interleaved angles and inner gap settings for scoring.
const knots = [[10,57.5,41.5],[20,47.5,38],[30,43.5,48.5],[40,29.5,85],[50,29.6,100]];
const unseen = [[5,65,49],[15,55.5,42],[25,46.5,40.5],[35,39.5,81],[45,31,90]];
export function echelon(yaw,gap=.10,step=1.12) {
  // Approximate Fig 8 with positive wind to the left and 51 mm x 32 bikes.
  const wind = Math.abs(yaw)*Math.PI/180;
  const group = [0,1,2,3].map(i => ({
    s:-Math.min(i,2)*step-(i===3 ? 1.632+gap : 0),
    lane:Math.sign(yaw)*Math.min(i,2)*step, cda:.30
  }));
  const baseline = group.slice(2).map(r => 100*(1-raceWake(r,group,
    25*Math.cos(wind),Math.sign(yaw)*25*Math.sin(wind))));
  if (Math.abs(yaw)<5 || Math.abs(yaw)>50 || gap!==.10 || step!==1.12)
    return {baseline};
  const hi = knots.findIndex(k => k[0]>=Math.abs(yaw));
  const lo = Math.max(0,hi-1);
  const t = hi===lo ? 0 : (Math.abs(yaw)-knots[lo][0])/(knots[hi][0]-knots[lo][0]);
  const fit = [1,2].map(i => knots[lo][i]+t*(knots[hi][i]-knots[lo][i]));
  return {baseline,fit};
}

export function comparisons() {
  const rows = [];
  function add(study,condition,unit,actual,base,fit,first=1) {
    actual.forEach((observed,i) => rows.push({study,condition,wheel:first+i,unit,observed,
      planner:base[i],calibrated:fit[i]}));
  }
  // Blocken et al. Fig 7 and Blocken et al. preprint Fig 13, tunnel bars only.
  for (const [name,solo,three,four] of [
    ["TTT2018",33.43,[32.8,19.8,18.9],[32.3,18.6,17.2,17.1]],
    ["TTTpreprint",40.36,[40.4,24,22.4],[40.6,22.3,20.3,20.7]]
  ]) {
    for (const [gap,loads] of [[.50,three],[.15,four]]) {
      const wake = line(loads.map(() => solo/(.5*1.225*15**2)),gap);
      const drag = w => w.map(d => 100*(1-d));
      add(name,gap,"drag_pct_solo",loads.map(n => 100*n/solo),drag(wake),drag(tunnel(wake)));
    }
  }
  for (const [angle,...obs] of unseen) {
    const {baseline,fit} = echelon(angle);
    add("Echelon",angle,"drag_pct_solo",obs,baseline,fit,3);
  }
  // Table 1 is a separate sweep. Its minimum-gap value differs from Fig 9.
  for (const [gap,obs] of [[.42,52.1],[.74,70.3]]) {
    const {baseline} = echelon(30,gap);
    add("Gutter",gap,"drag_pct_solo",[obs],[baseline[1]],[40.4+(gap-.10)/.96*(89.5-40.4)],4);
  }
  for (const [study,test] of [["NL_fit",dutch],["US",us]]) {
    add(study,test.speed,"watts",test.watts.slice(1),required(test,"planner"),required(test,"track"),2);
  }
  return rows;
}
