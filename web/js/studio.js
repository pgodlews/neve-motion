// Built-in kit editor. A draft is independent of the ride until Save look.
import * as T from "../vendor/three.module.min.js";
import { model } from "./rider.js";
import { appearance, importLook, exportLook, photoPrompt, kitPrompt, riderPrompt, proportions, scales, maxBytes } from "./appearance.js";

const icons = {
  close:"M6 6l12 12M6 18 18 6",
  rotate:"M5 6a9 9 0 1 1-1.3 10M5 2v5h5",
  plus:"M5 12h14M12 5v14", minus:"M5 12h14",
  play:"M7 4v16l13-8z", pause:"M8 5v14m8-14v14",
  check:"m4 13 5 5L20 6", reset:"M3 4v6h6M3 10a9 9 0 1 1 2 8",
  download:"M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  upload:"M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4",
  copy:"M8 8h12v13H8zM16 5V3H4v13h1",
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
const paints=[["Carbon","#17191c"],["Chalk","#f1efe8"],["Racing red","#c2321f"],["Marigold","#e8b021"],
  ["Pine","#207863"],["Ocean","#286ab5"],["Heather","#ac659a"]];
const hair=[["Black","#17191c"],["Dark brown","#302521"],["Chestnut","#724833"],["Copper","#ad5233"],
  ["Blond","#c9a068"],["Grey","#898484"],["White","#e8e3dc"]];
const tones=[["Porcelain","#f3d0b4"],["Sand","#e0b596"],["Honey","#c99a78"],["Copper","#a87555"],
  ["Umber","#8d5f45"],["Walnut","#6e4a36"],["Espresso","#493229"]];

function colour(key,name) {
  const palette=key==="skin" ? tones : key==="hair" ? hair : paints;
  return `<div class="paint-row" role="group" aria-label="${name}"><span>${name}</span>
    ${palette.map(([title,hex])=>`<button data-setting="${key}" data-value="${hex}" title="${name} · ${title}" aria-label="${name} · ${title}" style="--paint:${hex}"></button>`).join("")}
    <label class="custom-paint" title="Custom ${name.toLowerCase()} colour"><input type="color" aria-label="Custom ${name.toLowerCase()} colour" data-picker="${key}"></label></div>`;
}

function choice(key,name,items) {
  return `<div class="fit-row" role="group" aria-label="${name}"><span>${name}</span><div>
    ${items.map(([id,title])=>`<button data-setting="${key}" data-value="${id}">${title}</button>`).join("")}</div></div>`;
}

function content(presets) {
  return `<div class="studio-layout">
    <section class="showroom">
      <div class="studio-brand"><svg viewBox="0 0 48 30" aria-hidden="true"><path fill="currentColor" d="M0 27 20 2l9 12 6-7 13 20H37l-4-7-5 7-9-13L9 27Z"/></svg>Névé Motion</div>
      <button id="kit-close" aria-label="Close without saving">${icon("close")}</button>
      <canvas id="kit-canvas" tabindex="0" aria-label="3D preview. Drag or use the left and right arrows to rotate. Use plus or minus to zoom."></canvas>
      <div class="preview-actions">
        <button id="kit-spin" title="Rotate 45 degrees" aria-label="Rotate 45 degrees">${icon("rotate")}</button>
        <button id="kit-minus" title="Zoom out" aria-label="Zoom out">${icon("minus")}</button>
        <button id="kit-plus" title="Zoom in" aria-label="Zoom in">${icon("plus")}</button>
        <button id="kit-pedal" aria-label="Pedal" title="Pedal" aria-pressed="false">${icon("play")}</button>
        <button id="kit-isolate" aria-pressed="false">Bike only</button>
      </div>
      <div class="looks-bar"><span>Presets</span>${presets.map((look,i)=>`<button title="${look.name}" aria-label="${look.name}" data-preset="${i}" style="--a:${look.jersey};--b:${look.frame}"></button>`).join("")}</div>
    </section>
    <section class="studio-panel">
      <h2 id="studio-heading">Kit studio</h2>
      <div class="studio-tabs" role="group" aria-label="Edit">
        <button data-page="rider">Rider</button><button data-page="kit">Kit</button><button data-page="bike">Bike</button><button data-page="files">Photos & files</button>
      </div>
      <div class="studio-body">
        <section data-sheet="rider">
          ${choice("body","Model",[["male","Male"],["female","Female"],["custom","Custom"]])}
          <div id="body-scales">
            ${scales.map(key=>`<label class="scale-row"><span>${key[0].toUpperCase()+key.slice(1)}</span>
              <input type="range" data-scale="${key}" min="80" max="120"><output></output></label>`).join("")}
          </div>
          <hr>
          ${choice("style","Style",[["shaved","Shaved"],["short","Short"],["tied","Tied"]])}
          ${colour("hair","Hair")}${colour("skin","Skin")}
          <hr>
          <button id="match-rider" class="file-action">${icon("upload")} Custom rider from a photo</button>
          <p id="model-note">Choose Custom to adjust proportions. Your weight and power stay the same.</p>
        </section>
        <section data-sheet="kit" hidden>
          ${colour("jersey","Jersey")}${colour("trim","Trim")}
          ${choice("design","Design",[["plain","Plain"],["band","Band"],["hoops","Hoops"]])}
          ${choice("sleeves","Sleeves",[["short","Short"],["long","Long"]])}
          <hr>
          ${colour("shorts","Bibs")}
          ${choice("legs","Legs",[["short","Shorts"],["long","Tights"]])}
          <hr>
          ${colour("helmet","Helmet")}
          ${choice("shell","Shell",[["vented","Vented"],["aero","Aero"]])}
        </section>
        <section data-sheet="bike" hidden>
          <h3>Paint</h3>
          ${colour("frame","Frame")}${colour("rim","Rims")}
          <hr><h3>Rim depth</h3>
          <div class="rim-sizes">${[24,42,60].map(depth=>`<button data-setting="depth" data-value="${depth}"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="36" stroke="#80919c" stroke-width="4"/><circle cx="40" cy="40" r="${34-depth*.09}" stroke="currentColor" stroke-width="${depth*.18}"/><path d="M40 9v62M9 40h62M18 18l44 44M18 62l44-44" stroke-width=".7"/><circle cx="40" cy="40" r="6"/></svg>${depth} mm</button>`).join("")}</div>
          <hr><div class="disc-spec"><b>Disc brakes</b><span>160 mm front · 140 mm rear</span></div>
          <p>Paint and equipment change appearance only. Set bike weight under You.</p>
        </section>
        <section data-sheet="files" hidden>
          <h3>Match a photo</h3>
          ${choice("subject","Photo",[["bike","Bike"],["kit","Kit"],["rider","Rider"]])}
          <p id="photo-help"></p>
          <button class="file-action" id="kit-copy">${icon("copy")} Copy photo prompt</button>
          <textarea id="kit-prompt" aria-label="Photo prompt" readonly hidden></textarea>
          <hr><h3>Look files</h3>
          <p>Import a complete look or just a few colours. Preview the changes before saving.</p>
          <input type="file" id="look-file" accept=".json,application/json" hidden>
          <div class="file-actions"><button id="look-import" class="file-action">${icon("upload")} Import</button>
          <button id="look-export" class="file-action">${icon("download")} Export</button></div>
          <p id="kit-status" role="status"></p>
          <p>The game only reads appearance settings. Photos stay with your assistant.</p>
        </section>
      </div>
      <label id="kit-override" hidden><input type="checkbox" id="kit-stock"> Use the built-in models shown here. Untick to keep your fitted 3D models.</label>
      <div class="studio-footer"><button id="look-reset">${icon("reset")} Reset</button><button class="go" id="look-save">${icon("check")} Save look</button></div>
    </section>
  </div>`;
}

function preview(canvas) {
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(30,1,.05,25);
  const light=new T.DirectionalLight(0xfff5dd,2.35);
  light.position.set(3,6,-3);
  light.castShadow=true;
  light.shadow.mapSize.set(1024,1024);
  Object.assign(light.shadow.camera,{left:-2,right:2,bottom:-2,top:2,near:.1,far:15});
  light.shadow.normalBias=.006;
  const rim=new T.DirectionalLight(0xd8edff,1.9);
  rim.position.set(-3,2,2);
  const floor=new T.Mesh(new T.PlaneGeometry(18,18),new T.ShadowMaterial({opacity:.2,color:0x1a2b36}));
  floor.rotation.x=-Math.PI/2;
  floor.receiveShadow=true;
  scene.add(floor,light,rim,new T.HemisphereLight(0xf7fbff,0xded2bd,1.76));
  let rider, angle, pitch, zoom, solo, moving, last, frame, crank;
  let drag;
  function draw(ms) {
    frame=0;
    if (!rider) return;
    if (moving) crank+=Math.min(.05,(ms-last)/1000)*4;
    last=ms;
    rider.userData.body.visible=!solo;
    rider.userData.pose(crank,crank*2.6);
    const focus=solo ? .50 : .82;
    const distance=Math.max((solo ? 1.32 : 2.04),2.09/camera.aspect)/(2*Math.tan(Math.PI/12)*zoom);
    camera.position.set(distance*Math.cos(angle)*Math.cos(pitch),focus+distance*Math.sin(pitch),distance*Math.sin(angle)*Math.cos(pitch));
    camera.lookAt(0,focus,0);
    renderer.render(scene,camera);
    if (moving) schedule();
  }
  function schedule() { if (!frame && rider) frame=requestAnimationFrame(draw); }
  function resize() {
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if (!w || !h || !rider) return;
    renderer.setSize(w,h,false);
    camera.aspect=w/h; camera.updateProjectionMatrix(); schedule();
  }
  new ResizeObserver(resize).observe(canvas);
  function clear() {
    if (!rider) return;
    scene.remove(rider);
    const resources=new Set();
    rider.traverse(o=>{ if (o.isMesh) { resources.add(o.geometry); resources.add(o.material); } });
    for (const item of resources) item.dispose();
    rider=null;
  }
  function update(look) {
    clear();
    rider=model(look,{batch:true});
    rider.traverse(o=>{ if (o.isMesh) o.castShadow=o.receiveShadow=true; });
    scene.add(rider); schedule();
  }
  function rotate(delta) { angle+=delta; schedule(); }
  function scale(delta) { zoom=T.MathUtils.clamp(zoom*delta,.72,1.92); schedule(); }
  canvas.onpointerdown=e=>{
    drag={x:e.clientX,y:e.clientY,angle,pitch};
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onlostpointercapture=()=>{drag=null;};
  canvas.onpointermove=e=>{
    if (!drag) return;
    angle=drag.angle+(e.clientX-drag.x)*Math.PI*2/canvas.clientWidth;
    pitch=T.MathUtils.clamp(drag.pitch+(e.clientY-drag.y)*.006,.025,.85);
    schedule();
  };
  canvas.onwheel=e=>{e.preventDefault();scale(e.deltaY>0 ? .94 : 1.06);};
  canvas.onkeydown=e=>{
    if (e.key==="ArrowLeft" || e.key==="ArrowRight") rotate(e.key==="ArrowLeft" ? -.25 : .25);
    else if (["-","+","="].includes(e.key)) scale(e.key==="-" ? .9 : 1.1);
    else return;
    e.preventDefault();
  };
  return {
    start(look) { angle=-.33; pitch=.15; zoom=1; solo=moving=false; crank=1.1; update(look); resize(); },
    update,rotate,scale,
    play(on) { moving=on; last=performance.now(); schedule(); },
    isolate(on) { solo=on; zoom=1; schedule(); },
    stop() { cancelAnimationFrame(frame); frame=0; drag=null; clear(); renderer.renderLists.dispose(); }
  };
}

export function studio(dialog,presets,save) {
  dialog.innerHTML=content(presets);
  const find=selector=>dialog.querySelector(selector), all=selector=>dialog.querySelectorAll(selector);
  const stage=preview(find("canvas"));
  const prompts={rider:riderPrompt,bike:photoPrompt,kit:kitPrompt};
  const tips={
    rider:"Use a full-length photo in cycling kit. A front or back view helps with proportions. You can crop out your face.",
    bike:"Use a side view with both wheels visible. This changes only the frame and rims.",
    kit:"Show your jersey, bibs and helmet in daylight. Your bike and rider proportions stay the same."
  };
  let draft,initial,customFit,revision=0,redraw=0,subject="bike";
  function selectPhoto(key) {
    subject=key;
    find("#kit-prompt").hidden=true;
    find("#photo-help").textContent=tips[key]+" Send the photo and prompt to your AI assistant, then import its JSON file below.";
    find("#kit-status").textContent="";
  }
  function refresh() {
    for (const b of all("[data-setting]"))
      b.setAttribute("aria-pressed",String(b.dataset.setting==="subject" ? subject : draft[b.dataset.setting])===b.dataset.value);
    const custom=draft.body==="custom";
    find("#body-scales").hidden=!custom;
    find("#model-note").hidden=custom;
    for (const input of all("[data-scale]")) {
      input.value=draft[input.dataset.scale] ?? 100;
      input.nextElementSibling.value=input.value+"%";
    }
    for (const input of all("[data-picker]")) {
      const hex=draft[input.dataset.picker];
      input.value=hex;
      const selected=!find(`[data-setting="${input.dataset.picker}"][data-value="${hex}"]`);
      input.parentElement.classList.toggle("chosen",selected);
      input.parentElement.style.setProperty("--paint",hex);
    }
    for (const b of all("[data-preset]")) {
      const p=appearance(presets[b.dataset.preset]);
      b.setAttribute("aria-pressed",["jersey","frame","helmet","shorts"].every(key=>draft[key]===p[key]));
    }
  }
  function change(patch) {
    draft=appearance({...draft,...patch});
    if (draft.body==="custom") customFit=proportions(draft);
    refresh();
    if (!redraw) redraw=requestAnimationFrame(()=>{redraw=0; stage.update(draft);});
  }
  const isolate=find("#kit-isolate"),pedal=find("#kit-pedal"),status=find("#kit-status");
  function toggleBike(on) {
    isolate.setAttribute("aria-pressed",on);
    isolate.textContent=on ? "Show rider" : "Bike only";
    stage.isolate(on);
  }
  function play(on) {
    pedal.setAttribute("aria-pressed",on);
    pedal.innerHTML=icon(on ? "pause" : "play");
    pedal.title=on ? "Pause" : "Pedal";
  }
  function page(name) {
    for (const b of all("[data-page]")) b.setAttribute("aria-pressed",b.dataset.page===name);
    for (const sheet of all("[data-sheet]")) sheet.hidden=sheet.dataset.sheet!==name;
    if ((name==="rider" || name==="kit") && isolate.getAttribute("aria-pressed")==="true") toggleBike(false);
    find(".studio-body").scrollTop=0;
  }
  dialog.onclick=e=>{
    const b=e.target.closest("button");
    if (!b) return;
    const {setting,value,page:target,preset}=b.dataset;
    if (setting==="subject") { selectPhoto(value); refresh(); }
    else if (setting==="body" && value==="custom") change({body:value,...(customFit ?? proportions(draft))});
    else if (setting) change({[setting]:setting==="depth" ? Number(value) : value});
    if (target) page(target);
    if (preset!==undefined) {
      const {jersey,frame,helmet,shorts}=presets[preset];
      change({jersey,frame,helmet,shorts,trim:helmet});
    }
  };
  for (const input of all("[data-picker]")) input.oninput=()=>change({[input.dataset.picker]:input.value});
  for (const input of all("[data-scale]")) input.oninput=()=>change({[input.dataset.scale]:input.valueAsNumber});
  find("#match-rider").onclick=()=>{selectPhoto("rider");refresh();page("files");find("#kit-copy").focus();};
  isolate.onclick=()=>toggleBike(isolate.getAttribute("aria-pressed")!=="true");
  pedal.onclick=()=>{const on=pedal.getAttribute("aria-pressed")!=="true";play(on);stage.play(on);};
  find("#kit-spin").onclick=()=>stage.rotate(Math.PI/4);
  find("#kit-minus").onclick=()=>stage.scale(1/1.18);
  find("#kit-plus").onclick=()=>stage.scale(1.18);
  find("#kit-close").onclick=()=>dialog.close();
  find("#look-reset").onclick=()=>{customFit=null; change(initial);status.textContent="Restored your saved look.";};
  find("#look-save").onclick=()=>{save(draft,find("#kit-stock").checked);dialog.close();};
  find("#kit-copy").onclick=async()=>{
    const text=find("#kit-prompt");
    text.value=prompts[subject];
    try {
      await navigator.clipboard.writeText(text.value);
      status.textContent="Prompt copied. Attach your photos in your AI chat.";
    } catch {
      text.hidden=false; text.focus(); text.select();
      status.textContent="Copy the selected prompt and attach your photos in your AI chat.";
    }
  };
  find("#look-export").onclick=()=>{
    const a=document.createElement("a");
    a.download="my-ride.json";
    a.href=URL.createObjectURL(new Blob([exportLook(draft)],{type:"application/json"}));
    a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    status.textContent="Exported the current preview.";
  };
  const file=find("#look-file");
  find("#look-import").onclick=()=>file.click();
  file.onchange=async()=>{
    const f=file.files[0],ticket=++revision;
    file.value="";
    if (!f) return;
    try {
      if (f.size>maxBytes) throw Error("Choose a look file of 8 KB or less.");
      const text=await f.text();
      if (ticket!==revision) return;
      change(importLook(text,draft)); toggleBike(false);
      status.textContent="Imported into the preview. Save look to use it.";
    } catch (err) { if (ticket===revision) status.textContent=err.message; }
  };
  dialog.onclose=()=>{revision++; cancelAnimationFrame(redraw); redraw=0; stage.stop();};
  return (look,custom)=>{
    initial=appearance(look); draft={...initial}; revision++;
    customFit=initial.body==="custom" ? proportions(initial) : null;
    selectPhoto("bike");
    find("#kit-override").hidden=!custom; find("#kit-stock").checked=custom;
    dialog.showModal();
    page("rider"); play(false); toggleBike(false); refresh(); stage.start(draft);
    find('[data-page="rider"]').focus({preventScroll:true});
  };
}
