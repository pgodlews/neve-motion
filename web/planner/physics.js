import { Rider } from "../js/rider-physics.js";
import { resetPack } from "../js/peloton.js";
import { model as cfg } from "./config.js";
const phys = cfg.physiology;

export function transmission(p) {
  const { rings, cassette } = p;
  if (![1,2].includes(rings.length) || ![12,13].includes(cassette.length) ||
      [...rings,...cassette].some(n => !Number.isInteger(n) || n < 6 || n > 100) ||
      cassette.some((n,i) => i && n <= cassette[i-1]) || rings[1] >= rings[0])
    throw Error("Use one or two rings (largest first) and 12 or 13 increasing sprockets, 6–100 teeth.");
  return rings.flatMap((ring,i) => cassette.map((cog,j) => {
    const offset = j/(cassette.length-1) - (rings.length === 1 ? .5 : i ? .78 : .22);
    const efficiency = p.efficiency - p.chainLoss * offset ** 2 - cfg.chainLossSmall * Math.max(0, 14-cog);
    return { label: ring+"×"+cog, rpm: 60*cog/(ring*p.wheel), efficiency };
  })).sort((a,b) => b.rpm-a.rpm);
}

export function shift(p, gears, v) {
  const target = (p.low+p.high)/2;
  let best = gears[0], score = Infinity;
  for (const g of gears) {
    const cost = Math.abs(g.rpm*v-target);
    if (cost < score || (cost === score && g.efficiency > best.efficiency)) { score = cost; best = g; }
  }
  const rpm = v*best.rpm, outside = Math.max(0,p.low-rpm,rpm-p.high);
  // Low cadence still permits a standing start. At extreme spin-out freewheel.
  const factor = Math.max(rpm < p.low ? cfg.minCadencePower : 0, 1-outside*p.penalty*.01*172.5/p.crank);
  const limit = rpm < p.low && best === gears[0] ? "Low" : rpm > p.high && best === gears.at(-1) ? "High" : "";
  return { ...best, factor, limit, rpmActual: rpm };
}

export function aero(p, pose, yaw) {
  if (p.measured) return p.measured;
  const area = cfg.area * (p.height/cfg.referenceHeight) * Math.sqrt(p.mass/cfg.referenceMass);
  const bike = p.drag + (p.width-28)*cfg.widthDrag - (p.depth-45)*cfg.depthDrag - (p.rings.length === 1 ? p.saveDrag : 0);
  return area*p[pose] + Math.max(0,bike)*(1+p.yaw*Math.sin(yaw)**2);
}

export function limits(p, work, T) {
  const loss = (work/phys.workUnit*p.fade + Math.max(0,T-phys.hot)*p.heat)/100;
  return { cp: p.cp*Math.max(phys.minCP,1-loss), capacity: p.w*Math.max(phys.minW,1-phys.reserveFade*loss) };
}

// All energy is charged at the crank, before drivetrain losses. A recovery step
// can never buy back more work than was forgone by riding below critical power.
export function effort(r, request, factor, dt) {
  const { p, cp, capacity } = r;
  const w = Math.min(r.reserve, capacity);
  const ceiling = cp + (p.sprint-cp)*(w/capacity)**phys.sprintExponent;
  const watts = Math.max(0, Math.min(request, ceiling*factor, cp+w/dt));
  const delta = (cp-watts)*dt;
  r.reserve = delta <= 0 ? Math.max(0,w+delta) : w + Math.min(delta*phys.refillCost,
    (capacity-w)*-Math.expm1(-delta/(cp*p.recovery)));
  r.joules += watts*dt;
  return watts;
}

export function create(p, route) {
  if (p.low >= p.high || p.cp > p.sprint) throw Error("Check cadence bounds and sprint power for "+p.name);
  const r = new Rider();
  resetPack(r,route);
  return Object.assign(r, { p, mass:p.mass, bike:p.bike-(p.rings.length===1 ? p.saveKg : 0), crr:p.crr,
    reserve:p.w, joules:0, gears:transmission(p), road:{}, ahead:Array.from({length:15},(_,i)=>[4*(i+1),0]) });
}

export function prepare(r, route, wx, wet) {
  const { s, v, p, road } = r;
  route.at(s,road);
  const [e,n] = wx.w10, reach = route.exposed(s,wx.bearing);
  r.wind = (e*road.hx+n*road.hy)*reach;
  r.cross = (n*road.hx-e*road.hy)*reach;
  r.rho = (wx.surfacePa || wx.msl*100*Math.exp(-road.z/8400))/(287*(wx.T+273.15));
  r.pose = road.grade > .075 || v < 4 ? "upright" : p.type === "Time trial" ? "tt" :
    road.grade < -.035 && v > 13 ? "tuck" : v > 11 || r.attacking ? "drops" : "hoods";
  r.cda = aero(p,r.pose,Math.atan2(r.cross,v-r.wind));
  r.ratio = shift(p,r.gears,v);
  Object.assign(r,limits(p,r.joules,wx.T));
  const grip = wet && wx.rain > 0 ? cfg.wetGrip : 1;
  for (const point of r.ahead) point[1] = route.bend[Math.round(route.index(s+point[0]))]/grip;
}

export function move(r, watts, dt, brake=0) {
  // Rider.step expects a 97.5% drivetrain. Feed it equivalent wheel power and
  // supply cadence directly. Its display gear never controls planner effort.
  r.watts = effort(r,watts,r.ratio.factor,dt);
  r.target = r.watts*r.ratio.efficiency/cfg.liveEfficiency;
  r.step(dt,r.road,r.ahead,{ wind:r.wind, cross:r.cross, rho:r.rho, direct:true,
    brake, draft:r.draft, cadence:r.watts ? r.ratio.rpmActual : 0 });
}
