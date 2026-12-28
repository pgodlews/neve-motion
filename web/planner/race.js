import { position, slipstream } from "../js/peloton.js";
import { resolveTeams } from "./tactics.js";
import { model as cfg } from "./config.js";
import { create, prepare, move } from "./physics.js";

function random(seed) {
  return () => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0)/2147483648-1);
}

export function groups(order) {
  const result = [];
  for (const r of order) {
    const last = result.at(-1);
    if (!last || last.tail-r.s > cfg.groupGap) result.push({ front:r.s, members:[], tail:r.s });
    const g = result.at(-1);
    g.tail = r.s;
    g.members.push(r);
    r.group = g;
    r.groupIndex = result.length-1;
  }
  return result;
}

function pace(r, left, policy) {
  const { cp, road, wind, v } = r;
  if (left < policy.finish) return r.p.sprint;
  if (road.grade < -.025 && v > 10) return cp*policy.down;
  const grade = Math.min(1,Math.max(0,road.grade*10));
  return cp*(policy.base+grade*policy.climb+policy.head*Math.max(0,-wind)/5);
}

function tactics(r, order, packs, t, length) {
  const { team, cp, s, v, group, index, captain } = r;
  const { plan, objective } = team;
  const left = length-s, leader = r === captain, helper = index === plan.pull;
  const attack = objective === "Breakaway" ? (team.breaker === index) : leader;
  if (attack && left <= plan.attack*1000 && r.launch == null) r.launch = t;
  r.attacking = r.launch != null && t-r.launch < cfg.attackSeconds;
  const inBreak = left>cfg.sprintMetres && group === packs[0] && group.members.length <= order.length/2 && packs.length > 1;
  r.breakRun = inBreak ? (r.breakRun||0)+r.dt : 0;
  r.breakTime = Math.max(r.breakTime,r.breakRun);
  const rotation = inBreak && left > plan.cooperate*1000;
  // Keep the rotation stable while the pulling rider moves up the order.
  if (rotation && !group.rotation) group.rotation=group.members.slice().sort((a,b)=>a.id-b.id);
  const takeTurn = rotation && group.rotation[Math.floor(t/cfg.turnSeconds)%group.rotation.length] === r;
  const leadOut = !leader && (r.p.role === "Lead-out" || helper) && left < plan.lead*1000 && Math.abs(s-captain.s)<25;
  const protect = helper && !leader && left < plan.protect*1000 && Math.abs(s-captain.s)<25;
  let fraction = leader ? .96 : .9;
  if (takeTurn) fraction = 1.08;
  else if (rotation) fraction = .89;
  else if (helper) fraction = .99;
  if (protect) fraction = Math.min(1.17,1.01+(captain.s+2.25-s)*.025);
  if (leadOut) fraction = 1.32;
  const front = order[r.rank-1];
  const reaction = front && front.team !== team && (front.attacking || front.s-s>5 || front.v>v+.6);
  if (reaction && !inBreak && front.s-s < 100 && r.reserve > .12*r.capacity)
    fraction += plan.chase*(helper ? .22 : .12);
  if (objective === "Protect time" && leader && !reaction) fraction = .99;
  let watts = cp*fraction;
  // Sit on a wheel by matching its speed at a small gap, paying the actual
  // drag and gradient. The cap lets stronger riders open a gap.
  if (front && !takeTurn && !leadOut && !protect && !r.attacking && front.s-s < 10) {
    const air = v-r.wind;
    const drag = .5*r.rho*r.cda*(1-r.draft)*air*Math.hypot(air,r.cross);
    const load = (r.mass+r.bike)*9.81*(r.road.grade+r.crr)/Math.hypot(1,r.road.grade);
    const follow = (drag+load)*v/r.ratio.efficiency+32*(front.s-s-2.25)+155*(front.v-v);
    if (front.v > 3 && front.s-s > 0 && r.draft > .08) watts = Math.min(watts,Math.max(0,follow));
  }
  if (team.tactic==="High tempo" && helper && !rotation) watts=Math.max(watts,1.06*cp);
  if (r.attacking) watts = 1.52*cp;
  if (r.road.grade < -.035 && v>13 && !r.attacking) watts *= .28;
  if (left < cfg.sprintMetres) watts = r.p.sprint;
  return watts;
}

// Approximate high-yaw calibration for sheltered vs guttered riders.
// See docs/PLANNER.md for the proxy geometry and its limits.
export function raceWake(r,peers,air,cross) {
  const wake=slipstream(r,peers,air,cross);
  const degrees=Math.atan2(Math.abs(cross),air)*180/Math.PI;
  const weight=Math.max(0,Math.min(1,(degrees-cfg.yawStart)/(cfg.yawEnd-cfg.yawStart)));
  return Math.min(cfg.maxSaving,wake*(1+cfg.yawGain*weight));
}

// Plan lateral moves from a shared snapshot. Reserve each existing wheel's
// space until its rider moves, then check the proposed lane against that space.
function packStep(order,route,dt) {
  // Projected wake bounds are 25 m by 4.5 m. Riders outside a 26 m
  // longitudinal window cannot contribute at any yaw.
  let first=0,last=0;
  for (const r of order) {
    while (order[first].s-r.s>26) first++;
    while (last<order.length && r.s-order[last].s<=26) last++;
    r.neighbours=first===0 && last===order.length ? order : order.slice(first,last);
  }
  for (const r of order) {
    const {lane,draft}=r;
    position(r,r.neighbours,route,r.wind,r.cross,dt);
    r.nextLane=r.lane;
    r.lane=lane; r.draft=draft;
  }
  for (const r of order) {
    let target=r.nextLane;
    for (const p of r.neighbours) {
      if (p===r || Math.abs(p.s-r.s)>=cfg.bikeLength) continue;
      if (p.lane>r.lane) target=Math.min(target,p.lane-cfg.clearance);
      else target=Math.max(target,p.lane+cfg.clearance);
    }
    r.lane=target;
  }
  for (const r of order) {
    const wake=raceWake(r,r.neighbours,r.v-r.wind,r.cross);
    r.neighbours=null;
    r.draft+=(wake-r.draft)*(1-Math.exp(-dt/cfg.draftSeconds));
  }
}

function sample(r,time,front) {
  const gap = Math.max(0,front.s-r.s);
  return { t:time, s:r.s, v:r.v, lane:r.lane, crank:r.crank, w:r.reserve, power:r.watts||0,
    rpm:r.watts ? r.ratio.rpmActual : 0, gear:r.ratio.label, limit:r.ratio.limit,
    draft:r.draft, pose:r.pose, cross:r.cross, grade:r.road.grade, group:r.groupIndex+1, gap,
    action: r.watts > r.cp*1.02 ? "Push" : r.draft>.14 ? "Shelter" : r.watts < r.cp*.86 ? "Recover" : "Steady" };
}

export function simulate(route, scenario, { dt=cfg.step, seed, policy, record=false, powerAt }={}) {
  if (!(dt>0 && dt<=cfg.step)) throw Error("Invalid simulation time step");
  const { teams, weather, wet } = scenario, rand = random(seed);
  const perturb = seed!=null && scenario.variation!==false;
  const vary = amount => perturb ? 1+rand()*amount : 1;
  const windScale = vary(cfg.windVariation);
  const wx = { ...weather, T:weather.T+(perturb ? rand()*1.5 : 0), w10:weather.w10.map(x=>x*windScale),
    bearing:Math.atan2(-weather.w10[0],-weather.w10[1])*180/Math.PI };
  const resolved=resolveTeams(teams,scenario.focus,route.length/1000,seed);
  const riders = resolved.flatMap((input,id) => {
    const team = { ...input, id, breaker:Math.max(0,input.riders.findIndex(x=>x.role==="Breakaway")) };
    const row = team.riders.map((p,index) => {
      const form = vary(cfg.variation);
      const r = create({ ...p, cp:p.cp*form, w:p.w*form, sprint:p.sprint*form },route);
      return Object.assign(r,{ team, index, dt, breakTime:0, trace:[], attacking:false, stalls:0 });
    });
    const captain = row.find(r=>r.p.role==="Leader") ?? row[0];
    for (const r of row) r.captain = captain;
    return row;
  });
  const grid = riders.map((r,id)=>{ r.id=id; return {r,key:perturb ? rand() : r.index}; }).sort((a,b)=>a.key-b.key);
  const columns = Math.max(1,Math.floor((route.half*2-.8)/.9)+1);
  grid.forEach(({r},i)=>{
    r.s = -Math.floor(i/columns)*2.25;
    r.lane = r.aimLane = (i%columns-(Math.min(columns,riders.length)-1)/2)*.9;

  });
  let active = riders.slice(), next = 0;
  const interval = Math.max(1,Math.ceil(route.length*riders.length/550000));
  for (let step=0; active.length; step++) {
    const t = step*dt;
    if (t >= cfg.maxTime) throw Error("Ride exceeds the model’s time limit. Check power and course.");
    active.sort((a,b)=>b.s-a.s || a.id-b.id);
    const packs = groups(active);
    for (const [i,r] of active.entries()) {
      r.rank = i;
      prepare(r,route,wx,wet);
    }
    // Keep longitudinal positions fixed until all riders have chosen their effort.
    if (active.length>1) packStep(active,route,dt);
    else active[0].draft=0;
    for (const r of active) {
      r.request = powerAt ? powerAt(t) : policy ? pace(r,route.length-r.s,policy) : tactics(r,active,packs,t,route.length);
    }
    const capture = record && t >= next;
    if (capture) {
      next += interval;
      for (const r of active) r.trace.push(sample(r,t,active[0]));
    }
    let finished = false;
    for (const r of active) {
      const start = r.s;
      move(r,r.request,dt);
      // Riders move front to back. When boxed in, brake at the rear wheel.
      // Never add speed, power, distance or reserve to resolve a conflict.
      for (let j=r.rank-1;j>=0;j--) {
        const p=active[j];
        if (p.s-r.s>cfg.bikeLength+8) break;
        if (p.time!=null || Math.abs(p.lane-r.lane)>=cfg.clearance-1e-6) continue;
        if (r.s>p.s-cfg.bikeLength) {
          r.s=Math.max(start,p.s-cfg.bikeLength);
          r.v=Math.min(r.v,p.v);
        }
      }
      r.stalls = r.v < .01 && !powerAt ? r.stalls+dt : 0;
      if (r.stalls > 30 || !Number.isFinite(r.s)) throw Error(r.p.name+" stalled. Check power and gearing.");
      if (r.s >= route.length) {
        r.time = t+dt*(route.length-start)/(r.s-start);
        r.s = route.length;
        if (record) r.trace.push(sample(r,r.time,r));
        finished = true;
      }
    }
    if (finished) active = active.filter(r=>r.time==null);
  }
  const order = riders.sort((a,b)=>a.time-b.time);
  return order.map((r,i)=>({ id:r.id, team:r.team.id, index:r.index, name:r.p.name, role:r.p.role, leader:r===r.captain,
    time:r.time, place:i+1, gap:r.time-order[0].time, work:r.joules, reserve:r.reserve,
    tactic:r.team.tactic, plan:r.team.plan, form:r.p.cp/r.team.riders[r.index].cp,
    weather:{T:wx.T,w10:wx.w10}, breakTime:r.breakTime, trace:r.trace }));
}
