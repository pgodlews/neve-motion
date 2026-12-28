import { peloton, interpolate } from "./playback.js";
import { team, field, profile } from "./presets.js";
import { showCourse, highlight, mark, closest } from "./charts.js";
import { edit, $, esc, options } from "./editor.js";

const paths = {
  sliders:"M3 6h4m4 0h10M3 18h10m4 0h4M7 4h4v4H7zM13 16h4v4h-4z",
  pin:"M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  upload:"M12 16V3m-5 5 5-5 5 5M3 15v5h18v-5",
  download:"M12 3v13m-5-5 5 5 5-5M3 15v5h18v-5",
  down:"m6 9 6 6 6-6",play:"M6 4v16l14-8z",
  users:"M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2m11-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0m4-4a4 4 0 0 1 0 8m1 3a5 5 0 0 1 4 5v2",
  edit:"m4 16 13-13 4 4-13 13-5 1zM14 6l4 4",
  wind:"M3 8h10a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M4 16h10a3 3 0 1 1-3 3",
  temp:"M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0M12 18v-7",
  rain:"M8 15H6A4 4 0 1 1 6 7a6 6 0 0 1 11 1 4 4 0 1 1 1 7M10 14l-2 5m7-5-2 5",
  groups:"M2 6h20M2 18h20M4 12h4m4 0h4m4 0h2",
  flag:"M5 22V3c5-4 9 4 15 0v11c-6 4-10-4-15 0",
  pulse:"M2 12h5l3-8 4 16 3-8h5", video:"M3 5h13v14H3zM16 10l6-4v12l-6-4",
};
const icon=k=>'<svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="'+paths[k]+'"/></svg>';
document.querySelectorAll("[data-icon]").forEach(el=>el.innerHTML=icon(el.dataset.icon));
const jersey=c=>'<svg class="jersey" width="26" height="26" viewBox="0 0 32 32"><path fill="'+c+'" stroke="#0002" d="M11 3q5 5 10 0l7 4 3 8-6 2-2-3v15H9V14l-2 3-6-2 3-8z"/><path stroke="#fff9" stroke-width="3" d="M9 19h14M3 12l5 2m21-2-5 2"/><path stroke="#0002" d="M16 7v22"/></svg>';
const colors=["#088769","#e36342","#5775df","#a168c1","#d9a121","#4f96bb"];
const teams=field();
let elapsed=0, pinned, ghostIndex=0;
let focus=0, file, worker, course, report, selected=0;
const val=k=>$(k).value;
const number=k=>+val(k);
const km=s=>(s/1000).toFixed(1);
const pct=x=>(x*100).toFixed(1)+"%";
const clock=t=>[Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t)%60].map(x=>String(x).padStart(2,"0")).join(":");
const weatherInput=()=>({ mode:val("weather"), date:val("day")+"T"+val("time"), temp:number("temp"),speed:number("speed"),bearing:number("bearing"),rain:number("rain") });
function status(text) { $("status").textContent=text; }
function renderTeams() {
  $("teams").innerHTML=teams.map((t,i)=>'<div class="'+(i===focus?"selected":"")+'"><button type="button" aria-pressed="'+(i===focus)+'">'+jersey(t.color)+'<span>'+esc(t.name)+'<small>'+t.riders.length+' rider'+(t.riders.length===1?"":"s")+' · '+(i===focus?t.objective:t.rivalMode||'Custom')+'</small></span></button><button type="button" aria-label="Edit '+esc(t.name)+'">'+icon("edit")+'</button></div>').join("");
  [...$("teams").children].forEach((el,i)=>{
    el.firstChild.onclick=()=>{ focus=i; renderTeams(); invalidate(); };
    el.lastChild.onclick=()=>editTeam(i);
  });
  $("solo").innerHTML=options(teams[focus].riders.map(r=>r.name),0);
}
function editTeam(i) {
  const initial=teams[i]??team("Team "+(i+1),["Rider 1","Rider 2"],colors[i%colors.length]);
  edit(initial,teams.length>1 && !!teams[i],value=>{
    if (value) teams[i]=value;
    else teams.splice(i,1);
    if (!value && i<focus) focus--;
    focus=Math.min(focus,teams.length-1);
    renderTeams(); invalidate();
  },weatherInput(),report?.scenario.weather);
}
$("add").onclick=()=>editTeam(teams.length);
$("rivals").onclick=()=>{
  const n=teams.length+1;
  const t=team("Rival squad "+n,["Leader "+n,"Support "+n,"Finisher "+n],colors[(n-1)%colors.length]);
  t.rivalMode="Random";
  t.riders[2]=profile("Finisher "+n,["Sprinter","Climber","Breakaway","Lead-out"][n%4]);
  teams.push(t);renderTeams();invalidate();
};
function renderCourse(c) {
  course=c;
  $("name").textContent=c.name;
  $("location").textContent=c.where || (c.id.startsWith("my-")?"Local track":"Course overview");
  $("stats").innerHTML=[[km(c.length),"km","Distance"],[Math.round(c.climb),"m","Elevation gain"],[Math.round(c.high),"m","Highest point"]].map(([v,u,title])=>'<div><b>'+v+'</b> '+u+'<small>'+title+'</small></div>').join("");
  $("sources").textContent=(c.credit??"")+" "+(c.shelter?"Directional roadside wind shelter.":"Open-road estimate, 60% of 10 m wind.")+" Steepest 50 m "+pct(c.steepest)+".";
  showCourse(c);
}

function showCalculation(active) {
  $("run").classList.toggle("running",active);
  $("status").classList.toggle("calculating",active);
  $("status").style.removeProperty("--progress");
  $("runLabel").textContent=active?"Cancel simulation":"Run simulation";
}
function stop() {
  worker?.terminate(); worker=null;
  showCalculation(false);
}
function invalidate() {
  stop(); report=null;
  $("content").replaceChildren(); $("output").hidden=true;
  $("export").hidden=true; $("weatherBar").replaceChildren();
  if (course) highlight(null);
  status("Settings changed. Run the simulation to update the results.");
}
function simulate() {
  if (worker) { stop();status("Simulation cancelled.");return; }
  invalidate();
  const job=val("job"), input=weatherInput(), id=val("route");
  if (job==="search" && teams.length<2) {status("Add another team to compare strategies against rivals.");return;}
  const scenario={teams:structuredClone(teams),focus,seed:number("seed"),trials:number("trials"),wet:$("wet").checked,variation:$("variation").checked};
  if (job==="solo") {
    scenario.teams[focus].riders=[teams[focus].riders[$("solo").selectedIndex]];
    scenario.teams[focus].plan.pull=0;
    scenario.teams=[scenario.teams[focus]];
    scenario.focus=0;
  }
  const run=worker=new Worker(new URL("./worker.js",import.meta.url),{type:"module"});
  showCalculation(true);status("Preparing course…");
  run.onerror=e=>{ if(worker===run) { stop();status(e.message||"Could not start simulation."); } };
  run.onmessage=({data})=>{
    if (worker!==run) return;
    if (data.course) {renderCourse(data.course);status(input.mode==="Manual"?"Simulating…":"Loading weather…");return;}
    if (data.simulating) {status("Simulating…");return;}
    if (data.percent!=null) {
      status((job==="equipment"?"Comparing equipment":"Comparing plans")+" · "+data.percent+"%");
      $("status").style.setProperty("--progress",data.percent+"%");
      $("runLabel").textContent="Cancel · "+data.percent+"%";return;
    }
    stop();
    if (data.error) {status(data.error);return;}
    report={ ...data, input, course, estimate:true };
    const wx={...data.scenario.weather,...data.result.race?.[0].weather};
    const forecast=wx.source==="Open-Meteo forecast";
    if (forecast) report.attribution="Hourly forecast by https://open-meteo.com/ under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), converted to simulation inputs.";
    const weatherSource=forecast ? '<a href="https://open-meteo.com/">Open-Meteo forecast</a>' : esc(wx.source);
    const varied=scenario.variation && (job==="race" || job==="search");
    const wind=Math.hypot(...wx.w10), direction=(Math.atan2(-wx.w10[0],-wx.w10[1])*180/Math.PI+360)%360;
    $("weatherBar").innerHTML='<span>'+icon("temp")+wx.T.toFixed(1)+' °C</span><span>'+icon("wind")+wind.toFixed(1)+' m/s'+(wind?' from '+Math.round(direction)+'°':'')+'</span><span>'+icon("rain")+wx.rain.toFixed(1)+' mm/h</span><small>'+weatherSource+(varied?" · Seed "+scenario.seed:"")+' · '+val("time")+' UTC</small>';
    const alerts=[];
    if (job==="search" && !scenario.variation && !teams.some((t,i)=>i!==focus && t.rivalMode==="Random"))
      alerts.push("All settings are fixed. Trials repeat the same race for each plan.");
    if (wx.source==="Sample weather") alerts.push("Requested weather unavailable. Using sample conditions based on 14 °C and calm.");
    if (course.flat) alerts.push("Missing elevation. This track is modelled as flat.");
    if (!course.shelter) alerts.push("No shelter data. Using open-road wind.");
    status(alerts.join(" "));
    $("output").hidden=$("export").hidden=false;
    const race=data.result.race;
    elapsed=0;
    if (pinned && pinned.course!==course.id) pinned=null;
    ghostIndex=pinned && report.result.ghosts ? report.result.ghosts.length+1 : 0;
    selected=Math.max(0,race?.findIndex(r=>r.team===scenario.focus && r.leader)??0);
    highlight(race?.[selected]);
    tabs();
  };
  run.postMessage({job,input,scenario,id,file:id==="local" ? file : null});
}
$("settings").onsubmit=e=>{e.preventDefault();simulate();};
$("settings").oninput=e=>{
  if (e.target.id!=="track") invalidate();
  const manual=val("weather")==="Manual";
  $("conditions").hidden=!manual;
  for (const field of $("conditions").querySelectorAll("input")) field.disabled=!manual;
  $("trialLabel").hidden=val("job")!=="search";$("trials").disabled=$("trialLabel").hidden;
  $("soloLabel").hidden=val("job")!=="solo";$("seed").disabled=["solo","equipment"].includes(val("job"));
};
$("route").onchange=()=>{ if (val("route")==="local") $("weather").value="Manual"; $("weather").disabled=val("route")==="local";$("settings").dispatchEvent(new Event("input"));$("settings").requestSubmit(); };
$("openTrack").onclick=()=>$("track").click();
$("track").onchange=e=>{
  if (!e.target.files[0]) return;
  file=e.target.files[0];
  $("route").querySelector('[value="local"]')?.remove();
  $("route").add(new Option(file.name,"local",true,true));
  e.target.value="";$("route").onchange();
};
const table=(headers,rows)=>'<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody>'+rows.map((row,i)=>'<tr class="'+(i?"":"best")+'">'+row.map(cell=>'<td>'+cell+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
const riderLine=(r,t)=>'<div class="lineup">'+jersey(t.color)+'<div>'+esc(r.name)+'<small>'+esc(t.name)+' · '+r.role+'</small></div></div>';
const delta=s=>(s>0?"+":"")+s.toFixed(1)+" s";
const setup=p=>p.type+" · "+p.rings.join("/")+"T · "+p.cassette[0]+"–"+p.cassette.at(-1)+" ("+p.cassette.length+"s)";
const limits=row=>row.limits.map(l=>l.limit+" "+km(l.from)+"–"+km(l.to)+" km").join(", ")||"None over 25 m";
const tactic=p=>"Attack with "+p.attack.toFixed(2)+" km left · chase "+pct(p.chase)+" · protect from "+p.protect.toFixed(1)+" km · lead out from "+p.lead.toFixed(1)+" km · stop turns at "+p.cooperate.toFixed(1)+" km · pull by rider "+(p.pull+1);
const title=(text,note)=>'<div class="line"><h2>'+text+'</h2><small>'+esc(note)+'</small></div>';
function tabs() {
  const {job,result,scenario}=report;
  const {race,rows,equipment}=result;
  const t=scenario.teams[scenario.focus], box=$("content");
  const pages=[];
  if (rows) pages.push([job==="solo"?"Solo pacing":"Strategies","pulse",()=>{
    if (job==="solo") {
      box.innerHTML=title(esc(race[0].name), "Fastest of five pacing plans")+
      table(["Plan","Finish","Behind","W′ left"],rows.map(r=>[r.name,clock(r.time),delta(r.time-rows[0].time),(r.reserve/1000).toFixed(1)+" kJ"]))+
      '<p>200 ms vs 20 ms step · '+delta(rows[0].time-result.reference)+(course.elapsed?" · Versus imported elapsed time "+delta(rows[0].time-course.elapsed):"")+'</p>';
    } else {
      box.innerHTML=title(esc(t.name)+" · "+t.objective,scenario.trials+" matched seeds per plan")+
        table(["Plan","Wins","Win rate","Mean place","Leader gap","Break rate"],rows.map(r=>[r.name,r.wins,pct(r.win),r.place.toFixed(1),delta(r.gap),pct(r.breaks)]))+
        '<p>'+tactic(rows[0].plan)+'</p><small>Place uses the team’s first finisher. A break requires 30 s in a small front group. Replay shows the top plan on the first seed. Small samples can change the ranking.</small>'+
        '<button id="apply" class="secondary">Use '+rows[0].name+'</button>';
      $("apply").onclick=()=>{teams[focus].plan=rows[0].plan;invalidate();};
    }
  }]);
  if (equipment) pages.push(["Equipment","sliders",()=>{
    box.innerHTML=title(esc(t.name),"Solo times vs current setup")+'<button id="apply" class="secondary">Use best setups</button>'+
      equipment.map(e=>'<p><b>'+esc(e.name)+'</b> · '+e.pace+'</p>'+table(["Setup","Finish","Change"],e.results.map(r=>[setup(r.setup)+(r.current?" · Current":"")+'<small>'+limits(r)+'</small>',clock(r.time),delta(r.delta)]))).join("");
    $("apply").onclick=()=>{teams[focus].riders=equipment.map(e=>e.results[0].setup); invalidate();};
  }]);
  if (race && job!=="solo") pages.push(["Race results","flag",()=>{
    box.innerHTML=title("Finish order",race.length+" riders · Seed "+scenario.seed)+
      table(["Pos","Rider","Time","Gap","Avg power","W′ left"],race.map(r=>[r.place,riderLine(r,scenario.teams[r.team]),clock(r.time),r.place===1?"—":delta(r.gap),Math.round(r.work/r.time)+" W",'<meter min="0" max="'+scenario.teams[r.team].riders[r.index].w+'" value="'+r.reserve+'"></meter>'+(r.reserve/1000).toFixed(1)+" kJ"]));
  }]);
  if (race) {
    pages.push(["Timeline","pulse",()=>timeline("timeline")]);
    pages.push(["2D replay","groups",()=>timeline("2d")]);
    pages.push(["3D replay","video",()=>timeline("3d")]);
    pages.push(["Ghost comparison","users",()=>timeline("compare")]);
  }
  if (race && job!=="solo") pages.push(["Team plans","users",()=>{
    box.innerHTML=title("Tactics in this race","Seed "+scenario.seed)+scenario.teams.map((team,i)=>{
      const row=race.find(r=>r.team===i);
      const name=i===scenario.focus ? rows?.[0].name??"Custom" : row.tactic;
      return '<section class="strategy"><h3>'+esc(team.name)+' · '+name+'</h3><p>'+tactic(row.plan)+'</p><small>Pull by '+esc(team.riders[row.plan.pull]?.name??"unassigned")+'</small></section>';
    }).join("");
  }]);
  $("tabs").innerHTML=pages.map(([label,key])=>'<button>'+icon(key)+label+'</button>').join("");
  for (const [i,b] of [...$("tabs").children].entries()) b.onclick=()=>{
    for (const a of $("tabs").children) a.setAttribute("aria-pressed",a===b);
    box.replaceChildren(); highlight(race?.[selected]); pages[i][2]();
  };
  $("tabs").firstChild.click();
}
function highlights(trace) {
  const rows=[];
  for (const p of trace) {
    const name=p.grade>=.06 ? "Climb" : Math.abs(p.cross)>=3 ? "Crosswind" : "";
    if (!name) continue;
    const last=rows.at(-1);
    if (!last || last.name!==name || p.s-last.end>100) rows.push({name,from:Math.max(0,p.s),end:p.s,max:0});
    const row=rows.at(-1);
    row.end=p.s;
    row.max=Math.max(row.max,name==="Climb"?p.grade:Math.abs(p.cross));
  }
  return rows.filter(row=>row.end-row.from>100).sort((a,b)=>(b.end-b.from)-(a.end-a.from)).slice(0,5)
    .sort((a,b)=>a.from-b.from).map(row=>row.name+" "+km(row.from)+"–"+km(row.end)+" km · peak "+
      (row.name==="Climb"?pct(row.max):row.max.toFixed(1)+" m/s"));
}
function comparison(label,r,t) {
  const p=interpolate(r.trace,t);
  return '<section class="compareCard"><small>'+esc(label)+'</small><h3>'+esc(r.name)+'</h3><b>'+km(Math.max(0,p.s))+' km</b>'+
    '<progress value="'+Math.max(0,p.s)+'" max="'+course.length+'"></progress><div>'+Math.round(p.power)+' W · '+Math.round(p.rpm)+' rpm · '+(p.w/1000).toFixed(1)+' kJ W′</div>'+
    '<small>Finish '+clock(r.time)+' · '+(r.place===1?"First":"Place "+r.place)+'</small></section>';
}
function timeline(mode,primary=0) {
  const {result:{race},scenario}=report;
  const box=$("content");
  const compare=mode==="compare", three=mode==="3d", two=mode==="2d";
  const current={label:report.result.rows?.[0].name??"Current plan",rider:race[selected]};
  const choices=[current,...report.result.ghosts,...(pinned?[pinned]:[])];
  const {label,rider:r}=choices[primary];
  const alternatives=choices.slice(1);
  if (compare && ghostIndex===primary) ghostIndex=primary===0?1:0;
  const ghost=(compare || ghostIndex) ? choices[ghostIndex] : null;
  const end=Math.max(r.time,ghost?.rider.time??0);
  const ghostNames=alternatives.map(a=>a.label+" · "+a.rider.name);
  const ghostChoices=compare?[current.label+" · "+current.rider.name,...ghostNames]:["Off",...ghostNames];
  const sideA=compare?'<label>Reference<select id="sideA">'+options(ghostChoices,primary)+'</select></label>':"";
  const index=ghostIndex;
  const scene=three?'<iframe title="3D race replay" id="scene"></iframe>':
    two||compare?'<canvas aria-label="Overhead race positions and gaps" id="road"></canvas>':"";
  box.innerHTML='<div class="line"><h2 id="clock"></h2><select aria-label="Follow rider" id="follow">'+options(race.map(r=>r.name),selected)+'</select></div>'+
    '<div class="line">'+sideA+'<label>Ghost<select aria-label="Compare strategy" id="ghost">'+options(ghostChoices,index)+'</select></label>'+
    '<button id="pin" class="link">Pin this rider as ghost</button>'+(pinned?'<button id="clearGhost" class="link">Unpin</button>':"")+'</div>'+
    scene+'<div class="line"><button class="secondary" id="play">Play</button>'+
    (three?'<button class="link" id="camera">Change view · V</button>':"")+
    '<select aria-label="Playback speed" id="speedControl">'+options(["1×","4×","16×","64×"],1)+'</select></div>'+
    '<input type="range" id="scrub" min="0" step="0.1" max="'+Math.ceil(end*10)/10+'" aria-label="Elapsed seconds" value="'+elapsed+'">'+
    '<div id="comparison"></div><div id="samples"></div><p id="keyStretches"></p>';
  const slider=$("scrub"), frame=$("scene"), road=$("road");
  elapsed=Math.min(end,elapsed);
  function draw(t) {
    frame?.contentWindow?.seek?.(t);
    if (road) peloton(road,course,scenario.teams,compare?[r]:race,r,t,ghost?.rider);
  }
  const update=()=>{
    const t=+slider.value, here=interpolate(r.trace,t);
    $("clock").textContent=clock(t)+" · "+km(Math.max(0,here.s))+" km";
    mark(here.s/course.length);
    if (ghost) {
      const d=here.s-interpolate(ghost.rider.trace,t).s;
      $("comparison").innerHTML='<div class="pair">'+comparison(label,r,t)+comparison(ghost.label,ghost.rider,t)+'</div>'+
        '<p>Reference rider '+Math.abs(d).toFixed(1)+' m '+(d<0?"behind":"ahead")+' · Finish difference '+delta(r.time-ghost.rider.time)+
        (ghost===pinned || choices[primary]===pinned?' · Pinned run, settings may differ.':' · Matched conditions and start order.')+'</p>';
    }
    $("samples").innerHTML=compare?"":table(["Rider","Group","Gap","Power","Cadence","Gear","W′"],race.map(a=>{
      const p=closest(a.trace,"t",t);
      return [esc(a.name),a.time<=t?"Finished":"G"+p.group,a.time<=t?delta(a.gap):Math.round(p.gap)+" m",Math.round(p.power)+" W",Math.round(p.rpm)+" rpm",p.gear,(p.w/1000).toFixed(1)+" kJ"];
    }));
    draw(t);
  };
  $("follow").onchange=e=>{selected=e.target.selectedIndex;highlight(race[selected]);timeline(mode);};
  if (compare) {
    $("sideA").onchange=e=>{
      const pick=e.target.selectedIndex;
      if (pick===index) ghostIndex=primary;
      timeline(mode,pick);
    };
    $("ghost").options[primary].disabled=true;
    highlight(r);
  }
  $("ghost").onchange=e=>{
    const pick=e.target.selectedIndex;
    ghostIndex=pick;
    timeline(mode,primary);
  };
  $("pin").onclick=()=>{
    pinned={label:"Pinned · "+label+" · Seed "+scenario.seed,rider:r,course:course.id};
    ghostIndex=report.result.ghosts.length+1;timeline(mode);
  };
  if (pinned) $("clearGhost").onclick=()=>{pinned=null;ghostIndex=0;timeline(mode);};
  update();
  if (road) {
    const observer=new ResizeObserver(()=>{if (!road.isConnected) observer.disconnect(); else draw(+slider.value);});
    observer.observe(road);
  }
  const peak=r.trace.reduce((a,b)=>Math.abs(b.cross)>Math.abs(a.cross)?b:a);
  const steep=r.trace.reduce((a,b)=>a.grade>b.grade?a:b);
  $("keyStretches").textContent="Steepest sampled point at "+km(steep.s)+" km ("+pct(steep.grade)+"). Strongest crosswind at "+km(peak.s)+" km ("+Math.abs(peak.cross).toFixed(1)+" m/s). Gaps use metres to the front of the active field.";
  for (const stretch of highlights(r.trace)) {
    const line=document.createElement("small");
    line.textContent=stretch;$("keyStretches").append(line);
  }
  if (frame) {
    frame.onload=()=>frame.contentWindow.start?.(report,selected,file && val("route")==="local" ? file : null,+slider.value,ghost?.rider);
    frame.src="planner/replay.html";
  }
  let playing=false,last,paint=0,animation;
  slider.oninput=()=>{elapsed=+slider.value;update();};
  function step(now) {
    if (!playing || !slider.isConnected) return;
    elapsed=Math.min(end,elapsed+(now-last)*parseFloat(val("speedControl"))/1000);
    slider.value=elapsed;
    last=now;
    if (+slider.value>=end-.05) { playing=false;$("play").textContent="Play"; }
    if (now-paint>150 || !playing) { update();paint=now; }
    else draw(elapsed);
    if (playing) animation=requestAnimationFrame(step);
  }
  $("play").onclick=()=>{
    playing=!playing; $("play").textContent=playing?"Pause":"Play";
    cancelAnimationFrame(animation);
    if (playing) { elapsed=+slider.value>=end-.05?0:+slider.value; last=performance.now();animation=requestAnimationFrame(step); }
  };
  if (frame) $("camera").onclick=()=>frame.contentWindow.view?.();
}
document.addEventListener("keydown",e=>{if(e.code==="KeyV" && !$("editor").open && !e.target.matches("input,select")) $("camera")?.click();});

function markdown({scenario,course,input,job,result,attribution}) {
  const lines=["# "+course.name,"Model estimates · "+input.date+" UTC · "+scenario.weather.source+" · seed "+scenario.seed,
    km(course.length)+" km · "+Math.round(course.climb)+" m ascent · "+scenario.weather.T.toFixed(1)+" °C · "+Math.hypot(...scenario.weather.w10).toFixed(1)+" m/s wind"];
  for (const [i,t] of scenario.teams.entries()) {
    const ridden=result.race?.find(r=>r.team===i);
    lines.push("## "+t.name+" · "+t.objective,(i===scenario.focus?result.rows?.[0].name??"Custom":ridden?.tactic??t.rivalMode)+" · "+tactic(ridden?.plan??t.plan),
      ...t.riders.map(p=>p.name+" · "+p.role+" · "+p.cp+" W CP · "+setup(p)));
  }
  if (result.rows) lines.push("## Comparison",...result.rows.map(r=>job==="solo"?r.name+" · "+clock(r.time):r.name+" · "+r.wins+"/"+scenario.trials+" wins · mean place "+r.place.toFixed(1)+" · leader gap "+delta(r.gap)+" · "+tactic(r.plan)));
  for (const e of result.equipment??[]) lines.push("## "+e.name+" · "+e.pace,...e.results.map(r=>setup(r.setup)+" · "+delta(r.delta)+" · "+limits(r)));
  if (result.race) lines.push("## Finish order",...result.race.map(r=>r.place+". "+r.name+" · "+clock(r.time)+" · "+Math.round(r.work/r.time)+" W"));
  if (result.race) {
    const rider=result.race.find(r=>r.team===scenario.focus)??result.race[0];
    lines.push("## Key stretches for "+rider.name,...highlights(rider.trace));
  }
  if (attribution) lines.push(attribution);
  return lines.join("\n\n");
}
for (const kind of ["json","md"]) $(kind).onclick=()=>{
  if (!report) return;
  const a=document.createElement("a");
  const data=kind==="json"?JSON.stringify(report):markdown(report);
  a.href=URL.createObjectURL(new Blob([data],{type:kind==="json"?"application/json":"text/markdown"}));
  a.download="neve-motion-"+course.id+"."+kind;a.click();$("export").open=false;
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};

renderTeams();
$("job").oninput=()=>$("settings").dispatchEvent(new Event("input"));
$("settings").dispatchEvent(new Event("input"));
try {
  const routes=await (await fetch("routes/index.json")).json();
  const regions=await fetch("regions/index.json").then(r=>r.json()).catch(()=>[]);
  for (const c of [...routes,...regions]) if (!["run","hike"].includes(c.kind)) $("route").add(new Option(c.name,c.id));
  const requested=new URLSearchParams(location.search).get("route");
  if ([...$("route").options].some(o=>o.value===requested)) $("route").value=requested;
  simulate();
} catch (e) {status("Could not load routes. "+e.message);}
