import { rivalModes } from "./tactics.js";
import { bikes, gears, profile, roles } from "./presets.js";
export const $ = id=>document.getElementById(id);
export const esc = s=>String(s).replace(/[<>&"]/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;"})[c]);
export const options = (values,selected)=>values.map((s,i)=>'<option '+(s===selected||i===selected?'selected':'')+'>'+esc(s)+'</option>').join("");
const fields = {
  "Physiology":[["cp","Critical power (W)",50,700],["w","W′ (J)",500,80000],["sprint","Max sprint (W)",100,3000],
    ["recovery","W′ recovery τ (s)",30,1800],["fade","CP loss (% per MJ)",0,20],["heat","Loss (%/°C above 22)",0,5],
    ["low","Min cadence (rpm)",30,150],["high","Max cadence (rpm)",40,200],["penalty","Loss (%/rpm)",0,5]],
  "Aerodynamics":[["measured","Total CdA (m², 0 = auto)",0,1.5],...["upright","hoods","drops","tuck","tt"].map(k=>[k,k.toUpperCase()+" Cd",.1,1.6])],
  "Bike and wheels":[["bike","Ready mass (kg)",4,30],["drag","Bike CdA (m²)",.005,.2],["yaw","Yaw coefficient",0,2],
    ["depth","Rim depth (mm)",10,120],["width","Tyre width (mm)",18,75],["crr","Rolling resistance",.001,.05],["crank","Crank (mm)",130,210]],
  "Drivetrain":[["rings","Chainrings (largest first)"],["cassette","Cassette (12 or 13 sprockets)"],["wheel","Circumference (m)",1,3],
    ["efficiency","Peak efficiency",.8,1],["chainLoss","Chain line penalty",0,.1],["saveKg","1× saving (kg)",0,.6],["saveDrag","1× saving (m²)",0,.01]],
};
function field(obj,[key,label,min,max]) {
  const list=Array.isArray(obj[key]);
  const tag=min!=null ? 'type="number" step="any" min="'+min+'" max="'+max+'"' : 'maxlength="'+(list?80:48)+'"';
  return '<label class="'+(list?'wide':'')+'">'+label+'<input id="f-'+key+'" '+tag+' value="'+esc(obj[key])+'" required></label>';
}
const keys = [["name","Name"],["height","Height (cm)",130,230],["mass","Weight (kg)",35,155],...Object.values(fields).flat()];
const tactics = [["attack","Attack (km to go)",0,500],["chase","Chase intensity (0–1)",0,1],["protect","Protect (km to go)",0,500],
  ["lead","Lead-out (km to go)",0,500],["cooperate","Stop turns (km to go)",0,500]];
const selector = (key,label,values,selected)=>'<label>'+label+'<select id="'+key+'">'+options(values,selected)+'</select></label>';

export function edit(input,allowDelete,save,weatherInput,wx) {
  const team=structuredClone(input), dialog=$("editor"), form=$("teamForm");
  let index=0, worker;
  const read = (obj,list)=>{
    for (const [k] of list) {
      const el=$("f-"+k);
      obj[k]=Array.isArray(obj[k]) ? el.value.trim().split(/[,/\s]+/).map(Number) : el.type==="number" ? +el.value : el.value.trim();
    }
  };
  function sync() {
    if (!form.reportValidity()) return false;
    team.name=$("teamName").value.trim();
    team.objective=$("objective").value;
    team.rivalMode=$("rivalMode").value;
    read(team.plan,tactics);
    team.plan.pull=$("pull").selectedIndex;
    const p=team.riders[index];
    read(p,keys);
    p.role=$("role").value; p.type=$("type").value;
    if (!team.name || !p.name || p.low>=p.high || p.cp>p.sprint || ![1,2].includes(p.rings.length) ||
        ![12,13].includes(p.cassette.length) || [...p.rings,...p.cassette].some(n=>!Number.isInteger(n)||n<6||n>100) ||
        p.cassette.some((n,i)=>i && n<=p.cassette[i-1]) || p.rings[1]>=p.rings[0]) {
      $("note").textContent="Check names, cadence, CP ≤ sprint, 1–2 rings largest first and 12–13 increasing cogs (6–100 teeth).";
      $("note").scrollIntoView({block:"center"});
      return false;
    }
    return true;
  }
  function show() {
    worker?.terminate();
    const p=team.riders[index], names=team.riders.map(r=>r.name);
    const preset=Object.keys(gears).find(k=>String(gears[k])===String([p.rings,p.cassette]))??"Custom";
    form.innerHTML='<div class="line"><h2>Edit team</h2><button type="button" id="close" class="secondary">Cancel</button></div>'+
      '<div class="fields"><label>Team name<input required id="teamName" maxlength="40" value="'+esc(team.name)+'"></label>'+
      selector("objective","Objective",["Win","Protect time","Breakaway"],team.objective)+
      '<label>Riders<input required type="number" id="size" min="1" max="12" value="'+names.length+'"></label></div>'+
      selector("rivalMode","When racing as a rival",rivalModes,team.rivalMode??"Custom")+
      '<small id="rivalHelp"></small>'+
      '<details><summary>Custom team tactics</summary><div class="fields">'+selector("pull","Pull at the front",names,team.plan.pull)+tactics.map(f=>field(team.plan,f)).join("")+'</div><small>The first leader is protected. With no leader, the first rider takes that role.</small></details>'+
      '<div class="line"><h3>Rider profile</h3><select aria-label="Select rider" id="rider">'+options(names,index)+'</select>'+
      '<button class="link" type="button" id="import">Import FIT / TCX / GPX</button><input type="file" id="activity" accept=".fit,.gpx,.tcx" hidden></div><div id="note" role="status"></div>'+
      '<div class="fields">'+field(p,keys[0])+selector("role","Role",Object.keys(roles),p.role)+
      '<button type="button" class="link" id="reset">Use role defaults</button>'+keys.slice(1,3).map(f=>field(p,f)).join("")+'</div>'+
      Object.entries(fields).map(([title,list],i)=>'<details '+(!i?'open':'')+'><summary>'+title+'</summary><div class="fields">'+
      (i===2?selector("type","Bike type",Object.keys(bikes),p.type):i===3?selector("preset","Gear preset",[...Object.keys(gears),"Custom"],preset):"")+
      list.map(f=>field(p,f)).join("")+'</div></details>').join("")+
      '<div class="line"><button class="danger" id="remove" type="button" '+(allowDelete?"":"hidden")+'>Remove team</button><button class="primary">Save team</button></div>';
    function help() {
      const mode=$("rivalMode").value;
      $("rivalHelp").textContent=(mode==="Random" ? "Each seed draws an early break, cover attacks, sprint train, late attack or high tempo." :
        mode==="Custom" ? "Rivals use the exact parameters below, with no tactical jitter." : "This rival uses the named tactic scaled to course length.")+
        " The team selected for analysis always uses its custom plan.";
    }
    $("rivalMode").onchange=help;help();
    $("close").onclick=()=>dialog.close();
    $("remove").onclick=()=>{ dialog.close(); save(null); };
    $("size").onchange=()=>{
      if (!sync()) { $("size").value=names.length; return; }
      const n=+$("size").value;
      for (let j=names.length;j<n;j++) team.riders.push(profile("Rider "+(j+1),Object.keys(roles)[j%6]));
      team.riders.length=n; team.plan.pull=Math.min(n-1,team.plan.pull); index=Math.min(n-1,index); show();
    };
    $("rider").onchange=e=>{
      if (!sync()) { e.target.selectedIndex=index; return; }
      index=e.target.selectedIndex; show();
    };
    const patch=obj=>{for(const [k,v] of Object.entries(obj)) if ($("f-"+k)) $("f-"+k).value=v;};
    $("reset").onclick=()=>patch(Object.fromEntries(Object.entries(profile($("f-name").value,$("role").value)).filter(([k])=>keys.slice(1,12).some(([key])=>key===k))));
    $("type").onchange=e=>patch(bikes[e.target.value]);
    $("preset").onchange=e=>{const g=gears[e.target.value]; if (g) patch({rings:g[0],cassette:g[1]});};
    $("f-rings").oninput=$("f-cassette").oninput=()=>$("preset").value="Custom";
    $("import").onclick=()=>$("activity").click();
    $("activity").onchange=e=>{
      const file=e.target.files[0]; if (!file) return;
      worker?.terminate();
      worker=new Worker(new URL("./worker.js",import.meta.url),{type:"module"});
      $("note").textContent="Reading local activity…";
      read(p,keys);
      worker.onmessage=({data})=>{ worker.terminate(); if (data.patch) patch(data.patch); $("note").textContent=data.error||data.note; };
      worker.postMessage({job:"profile",file,rider:p,input:weatherInput,wx});
    };
  }
  dialog.onclose=()=>worker?.terminate();
  form.onsubmit=e=>{ e.preventDefault(); if (sync()) { dialog.close(); save(team); } };
  show();dialog.showModal();
}
