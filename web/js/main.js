// A ride along a real road: 1 m LiDAR ground, the mapped road cut into it, the weather of a real day.
import * as T from "../vendor/three.module.min.js";
import init, * as wasm from "../neve/wasm/neve_wasm.js";
import { beside } from "./crops.js";
import { Terrain } from "./terrain.js";
import { Near } from "./near.js";
import { Sky } from "./sky.js";
import { Weather, sampleWeather } from "./weather.js";
import { U } from "./shade.js";
import { lamp as bodyAt, skyAt, ridgeLight } from "./moon.js";
import { load, Route, STEP } from "./route.js";
import { DEFAULT_CDA } from "./rider-physics.js";
import { Rider, model, walker, GEARS } from "./rider.js";
import { OPEN } from "./shelter.js";
import { homeLane, resetPack } from "./peloton.js";
import { trainerSetup } from "./trainer-setup.js";
import { roadLoad } from "./sensors/road.js";
import * as exporter from "./export.js";
import { Replay } from "./replay.js";
import { player } from "./player.js";
import { photo } from "./capture.js";
import { Hud, elevation } from "./hud.js";
import { Walls } from "./walls.js";
import { Props } from "./props.js";
import { Game, store, LOOKS, profile, saveProfile, badges, totals, segmentsOf, clock } from "./game.js";

const $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)], clamp = T.MathUtils.clamp, q = new URLSearchParams(location.search);
const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const phone = matchMedia("(pointer:coarse)").matches || innerWidth < 700;
const renderer = new T.WebGLRenderer({ canvas: $("#view"), antialias: false, powerPreference: "high-performance" });
renderer.autoClear = false; renderer.outputColorSpace = T.LinearSRGBColorSpace; renderer.info.autoReset = false;
const scene = new T.Scene(), camera = new T.PerspectiveCamera(62, 1, 0.35, 70000), sky = new Sky(renderer, { scale: 0.5, steps: phone ? 18 : 30 });
const cores = navigator.hardwareConcurrency || 4, terrain = new Terrain(scene, { workers: phone ? 2 : clamp(cores - 2, 2, 6), radius: phone ? 900 : 1500 });
const near = new Near(terrain, scene), rider = new Rider(), hud = new Hud(), game = new Game(), me = profile();
let bike = model(me.look, { batch: true }); scene.add(bike);
const shape = (look) => (route?.foot ? walker(look, { run: route.kind === "run" }) : model(look, { batch: true }));          // on a hill path everyone is on foot
const sunLamp = new T.DirectionalLight(0xffffff, 1), fill = new T.HemisphereLight(0xffffff, 0x445533, 1); scene.add(sunLamp, sunLamp.target, fill);

// A small moving shadow map captures the rider and roadside details. The land
// shader reuses this map for receivers, including the custom LiDAR ground.
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
sunLamp.castShadow = true;
const shadow = sunLamp.shadow, extent = phone ? 10 : 15;
shadow.mapSize.setScalar(phone ? 1024 : 2048);
Object.assign(shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 0.1, far: 90 });
shadow.camera.updateProjectionMatrix();
shadow.bias = -0.0001;
shadow.normalBias = 0.012;
U.uToSun.value = shadow.matrix;
function cast(g) {
  g.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
}
cast(bike);

const today = () => new Date().toISOString().slice(0,10);
const DAYS = [
  { name: "Clear summer afternoon", when: "2025-07-11T15:00" }, { name: "Fair-weather cloud", when: "2025-07-02T13:00" }, { name: "Spring morning", when: "2025-05-16T07:30" },
  { name: "Autumn, low sun", when: "2024-10-18T16:10" }, { name: "Winter noon", when: "2025-01-10T12:00" }, { name: "A grey day in June", when: "2025-06-20T15:00" },
];
let route = null, walls = null, props = null, day = DAYS[0], E0 = 0, N0 = 0, now = 0, weather = null, wx = null, session = 0, mode = "menu", view = 0, frame = 0, spin = 0, quality = 1, body = null, wheel = 0, camDir = null;
let routeId = q.get("route") ?? store.get("last", "hardknott"), s0 = clamp(+(q.get("s") ?? 0) * 1000, 0, 1e7), hold = 0, auto = q.has("ride"), index = [];
let hadLegs = false, rock = 0, sensors = null, sound = null, SoundKind = null, room = null, files = null, past = null, rival = null, rec = null, recNext = 0, keptAt = 0, lock = null, gridAt = -1;
const keys = new Set(), here = {}, look = {}, tmp = {}, eye = new T.Vector3(), aim = new T.Vector3(), ahead = [], crowd = new Map(), others = [], friends = [];
let ridge = 1, reach = OPEN;                                                 /* the share of the wind at 10 m that gets to the road here */
let playback = null, takePhoto = false, captureTimer;
const playing = () => mode === "ride";

// --- the menu ----------------------------------------------------------------------------
function browse(open) {
  $("#roads").hidden = !open; $("#route").hidden = open;
  $("#browse").setAttribute("aria-expanded", open);
  $('[data-pane="road"]').scrollTop = 0;
  if (open) {
    $("#back").focus();
    $("#roadlist [aria-current=true]")?.scrollIntoView({ block: "nearest" });
  }
}
$("#browse").onclick = () => browse(true);
$("#back").onclick = () => { browse(false); $("#browse").focus(); };
$("#forecast").onclick = () => $('.tabs [data-tab="day"]').click();

for (const b of $$(".tabs button")) b.onclick = () => { for (const o of $$(".tabs button")) o.setAttribute("aria-selected", o === b); for (const p of $$(".pane")) p.hidden = p.dataset.pane !== b.dataset.tab; };
{ const box = $("#days");
  for (const d of DAYS) { const l = document.createElement("label"), i = Object.assign(document.createElement("input"), { type: "radio", name: "day", checked: d === day }); l.append(i, d.name); i.onchange = () => { day = d; begin(); }; box.append(l); }
  const own = document.createElement("div"); own.className = "own"; own.innerHTML = '<input type="date" min="1979-01-01" max="2099-12-31" aria-label="Day, UTC"><input type="time" value="13:00" aria-label="Time, UTC">'; box.append(own);
  const [d, t] = own.children; d.onchange = t.onchange = () => { if (!d.value || !t.value || d.value < d.min || d.value > d.max) return; $$("[name=day]").forEach((r) => (r.checked = false)); day = { when: d.value + "T" + t.value, name: d.value }; begin(); };
}
if (q.get("day")) {
  const value = q.get("day"), when = value.length > 10 ? value : value + "T13:00";
  if (Number.isFinite(Date.parse(when + ":00Z"))) {
    $$("[name=day]").forEach((o) => (o.checked = false));
    day = { when, name: value };
  }
}

// The globe's daily track seen from the starting point. Move the marker
// immediately while dragging, reload the weather only on release.
const hour = $("#sun-hour"), dateInput = $(".own input[type=date]"), timeInput = $(".own input[type=time]");
let previewTime;
function sunTrack(ms, lat, lon) {
  const start = Math.floor(ms / 86400000) * 86400000;
  const times = Array.from({ length: 145 }, (_, i) => skyAt(start + i*600000, lat, lon).solar.elevation);
  const canvas = $("#sun-track"), ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
  const x = (minutes) => 9 + (w-18) * minutes / 1440, y = (angle) => (h-28)/2 - angle * (h-56)/130;
  const line = new Path2D();
  times.forEach((v,i) => line.lineTo(x(i*10),y(v)));
  const iso = new Date(ms).toISOString();
  dateInput.value = iso.slice(0,10); timeInput.value = iso.slice(11,16);
  hour.value = Math.floor((ms-start)/60000);
  previewTime = () => {
    const minute = +hour.value, at = start + minute*60000, sun = skyAt(at,lat,lon).solar;
    const time = new Date(at).toISOString().slice(11,16);
    $("#sun-time").textContent = time + " UTC";
    hour.setAttribute("aria-valuetext", time + " UTC");
    $("#sun-angle").textContent = `${sun.elevation.toFixed(1)}° elevation · ${Math.round(sun.azimuth)%360}° azimuth`;
    ctx.clearRect(0,0,w,h);
    const paint = ctx.createLinearGradient(0,0,0,h);
    paint.addColorStop(0,"#ffca4660"); paint.addColorStop(y(0)/h,"#ffca4605");
    ctx.save(); ctx.beginPath(); ctx.rect(0,0,w,y(0)); ctx.clip();
    ctx.fillStyle = paint; const area = new Path2D(line); area.lineTo(w,h); area.lineTo(0,h); ctx.fill(area);
    ctx.restore();
    ctx.strokeStyle = "#ffffff40"; ctx.lineWidth=2;
    ctx.beginPath(); ctx.moveTo(8,y(0)); ctx.lineTo(w-8,y(0)); ctx.stroke();
    ctx.strokeStyle = "#7894aa"; ctx.lineWidth=4; ctx.stroke(line);
    ctx.save(); ctx.beginPath(); ctx.rect(0,0,w,y(0)); ctx.clip(); ctx.strokeStyle="#ffca46"; ctx.stroke(line); ctx.restore();
    ctx.fillStyle="#bdc8ce"; ctx.font="500 22px system-ui";
    for (let i=0; i<=24; i+=6) {
      ctx.textAlign=i===0 ? "left" : i===24 ? "right" : "center";
      ctx.fillText(String(i).padStart(2,"0"),x(i*60),h-3);
    }
    ctx.beginPath(); ctx.arc(x(minute),y(sun.elevation),9,0,Math.PI*2);
    ctx.fillStyle=sun.elevation>0 ? "#ffca46" : "#a9c9e2"; ctx.fill();
    ctx.strokeStyle="#10212a"; ctx.lineWidth=3; ctx.stroke();
  };
  previewTime();
}
hour.oninput = () => previewTime?.();
hour.onchange = () => {
  timeInput.value = String(Math.floor(hour.value / 60)).padStart(2,"0") + ":" + String(hour.value % 60).padStart(2,"0");
  timeInput.onchange();
};

const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
const SHELVES = ["Bike races", "Annual bike races", "Hill climbs", "Road running races", "Fell and trail races"];
let shelf = "roads", shelfSet = false;
// the roads to choose from: the ones that come with the app, then your own
async function roads() {
  try { index = await (await fetch(new URL("../routes/index.json", import.meta.url), { cache: "no-cache" })).json(); } catch { index = []; }
  try {
    const r = await fetch(new URL("../regions/index.json",import.meta.url), { cache:"no-cache" });
    if (r.ok) index.push(...await r.json());
  } catch (e) { console.warn("Regional route catalogue unavailable",e); }
  let own = []; try { files ??= await import("./import.js"); own = (await files.list()).map((d) => ({ id: d.id, name: d.name, region: "Your own roads", km: d.source?.km, kind: d.kind, own: true, editable: !!d.pins })); } catch { /* no import module, or no storage */ }
  region();
  const box = $("#roadlist"), groups = new Map(); box.textContent = "";
  const all = [...index, ...own], mine = all.find((r) => r.id === routeId); if (mine && !shelfSet) shelf = mine.collection ? "races" : "roads";
  $("#race-notice").hidden = shelf !== "races";
  $("#shelf").hidden = !all.some((r) => r.collection); $$("#shelf button").forEach((o) => o.setAttribute("aria-selected", o.dataset.shelf === shelf));
  for (const c of SHELVES) if (shelf === "races") groups.set(c, []);
  for (const r of all) { if (!!r.collection !== (shelf === "races")) continue; const k = r.collection ?? r.region ?? "England"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  for (const [region, list] of groups) {
    if (!list.length) continue;
    const h = document.createElement("h3"); h.textContent = region; box.append(h);
    for (const r of list) {
      const b = document.createElement("button"), d = r.difficulty ? `<span class="dots">${"●".repeat(r.difficulty)}<s>${"●".repeat(5 - r.difficulty)}</s></span>` : "";
      const tag = r.kind === "hike" ? "<em>on foot</em>" : r.kind === "run" ? "<em>run</em>" : "", up = r.collection && r.climb ? `${Math.round(r.climb)} m up ` : "";
      b.innerHTML = `<span>${esc(r.name)}${tag}</span><small>${r.km ? (+r.km).toFixed(1) + " km " : ""}${up}${d}</small>`; b.setAttribute("aria-current", r.id === routeId);
      b.onclick = () => { browse(false); if (r.id === routeId) return; routeId = r.id; s0 = 0; rival = null; $$("#roadlist button").forEach((o) => o.setAttribute("aria-current", o === b)); begin(); }; box.append(b);
      if (r.editable) {
        const edit = el("button", "Edit track", "quiet rm");
        edit.onclick = () => createTrack(r.id);
        box.append(edit);
      }
      if (r.own) { const x = document.createElement("button"); x.className = "quiet rm"; x.textContent = "Remove"; x.onclick = async () => { await files.remove(r.id); if (routeId === r.id) { routeId = "hardknott"; begin(); } roads(); }; box.append(x); }
    }
  }
}
// roads and climbs on one shelf, the courses of real races on the other
for (const o of $$("#shelf button")) o.onclick = () => { shelf = o.dataset.shelf; shelfSet = true; roads(); };

/** A clock time in Britain on a date, as UTC: summer time runs from the last Sunday of March to the last of October. */
function britain(date, time = "12:00") {
  const [y, m, d] = date.split("-").map(Number), [h, mi] = time.split(":").map(Number), last = (mo) => { const e = new Date(Date.UTC(y, mo + 1, 0)); return Date.UTC(y, mo + 1, -e.getUTCDay(), 1); };
  let ms = Date.UTC(y, m - 1, d, h, mi || 0); if (ms - 3600e3 >= last(2) && ms - 3600e3 < last(9)) ms -= 3600e3;
  return new Date(ms).toISOString().slice(0, 16);
}
/** What is known of the real race, and its own weather. */
function raced() {
  const box = $("#race"), r = route?.doc.race; box.hidden = !r; if (!r) return; box.textContent = "";
  const long = (d) => new Date(d + "T12:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }), ok = /^\d{4}-\d\d-\d\d$/.test(r.date ?? ""), timed = /^\d\d?:\d\d$/.test(r.start ?? "");
  const facts = [ok ? `Raced on ${long(r.date)}${timed ? `, from ${r.start}` : ""}` : r.year ? `The ${r.year} race` : "", r.km ? `${r.km} km` : ""].filter(Boolean).join(" · ");
  if (facts) box.append(el("span", facts + "."));
  for (const w of [].concat(r.results ?? []).slice(0, 4)) if (w?.who) box.append(el("span", ` ${w.who}${w.what ? `, ${w.what}` : ""}${w.time ? `, ${w.time}` : ""}.`));
  if (r.note) box.append(el("small", r.note));
  const notice = el("small");
  notice.append(...Array.from($("#race-notice").childNodes, node => node.cloneNode(true)));
  box.append(notice);
  if (!ok) return;
  if (r.date < "1979-01-01") box.append(el("small", "The weather records begin in 1979, so the weather of that day cannot be replayed."));
  else if (r.date <= today()) {
    const when = britain(r.date, timed ? r.start : "12:00"), b = el("button", day.when === when ? "This is the weather of race day" : "Ride it in the weather of race day"); b.className = "quiet"; b.disabled = day.when === when;
    b.onclick = () => { $$("[name=day]").forEach((o) => (o.checked = false)); day = { when, name: "Race day, " + long(r.date) }; begin(); }; box.append(b);
  }
}
$("#file").onchange = async (e) => {
  const f = e.target.files[0], msg = $("#filemsg"); if (!f) return; msg.textContent = "Reading the file";
  try { files ??= await import("./import.js"); const doc = await files.read(f); await files.save(doc); msg.textContent = doc.warnings?.length ? doc.warnings.join(" ") : ""; routeId = doc.id; s0 = 0; rival = null; roads(); if (!doc.warnings?.length) browse(false); begin(); }
  catch (err) { msg.textContent = err.message || "That file could not be read."; } e.target.value = "";
};

async function createTrack(editId) {
  const msg = $("#filemsg");
  msg.textContent = "";
  try {
    if (room?.code) throw Error("Leave the room to create a local track.");
    const { editor } = await import("./track-editor.js");
    files ??= await import("./import.js");
    const doc = editId ? await files.get(editId) : null;
    if (mode !== "menu" || trackDialog.open || room?.code) return;
    editor(trackDialog, doc, route?.grid || route?.doc.own ? null : route?.doc.line[0], async track => {
      await files.save(track);
      shelf = "roads"; s0 = 0; rival = null;
      if (route?.id === track.id) {
        route.doc = track;
        $("#route h2").textContent = route.name = track.name;
        $("#route .blurb").textContent = route.blurb = track.blurb;
      }
      routeId = track.id;
      browse(false); roads(); begin();
      $("#browse").focus();
    });
  } catch (error) { msg.textContent = error.message; }
}
$("#create-track").onclick = () => createTrack();

// you: the numbers the physics uses, your colours, your badges
function you() {
  $("#me-feel").value = Math.round(me.feel * 100); $("#feel-out").textContent = $("#me-feel").value + "%"; $("#me-grade").checked = me.viaGrade;
  $("#me-name").value = me.name; $("#me-mass").value = me.mass; $("#me-bike").value = me.bike; $("#me-ftp").value = me.ftp; $("#me-pacers").checked = me.pacers; $("#me-ghost").checked = me.ghost; $("#me-sound").checked = me.sound !== false; $("#me-diff").value = Math.round(me.difficulty * 100); $("#diff-out").textContent = Math.round(me.difficulty * 100) + "%";
  $("#customise").style.setProperty("--jersey",me.look.jersey);
  $("#customise").style.setProperty("--frame",me.look.frame);
  $("#badges").innerHTML = badges().map((b) => `<span class="${b.when ? "got" : ""}" title="${esc(b.how)}">${esc(b.name)}</span>`).join("");
  const t = totals(); $("#totals").textContent = t.rides ? `${t.rides} ${t.rides === 1 ? "ride" : "rides"} · ${t.km.toFixed(0)} km · ${Math.round(t.climb).toLocaleString("en-GB")} m climbed · ${clock(t.time)} in the saddle` : "No rides yet.";
  rider.mass = me.mass; rider.bike = me.bike; hud.ftp = me.ftp; sensors?.setRider?.({ mass: me.mass, bike: me.bike });
}
const fitting = $("#studio"), trackDialog = $("#track");
let openStudio;
fitting.addEventListener("close",()=>{if (mode==="menu") $("#customise").focus();});
$("#customise").onclick = async () => {
  const button = $("#customise");
  button.disabled = true;
  try {
    openStudio ??= (await import("./studio.js")).studio(fitting,LOOKS,(look,useStock)=>{
      me.look = look;
      if (useStock) me.kit = { bike:null, rider:null };
      saveProfile(me); dress(); you(); kits();
    });
    if (mode==="menu") openStudio(me.look,!!(me.kit?.bike || me.kit?.rider));
  } catch (err) {
    console.warn(err); $("#kitmsg").textContent="Could not start the 3D preview. Try reloading the page.";
  } finally { button.disabled=false; }
};
let dressing = 0;
/** Take a figure off the road and free what it was made of. An imported model frees its own copy; its shapes are shared. */
function scrap(g) {
  scene.remove(g); if (g.userData.dispose) return g.userData.dispose();
  g.traverse((m) => { if (m.isSprite) m.material.map?.dispose(); m.geometry?.dispose(); for (const k of [].concat(m.material ?? [])) k.dispose(); });
}
function wear(g) { scrap(bike); bike = g; cast(bike); scene.add(bike); }
/** Put the rider on the road: the tube figure at once, then an imported bike or rider when it has loaded. */
async function dress() {
  const turn = ++dressing; wear(shape(me.look));
  if (route?.foot || !(me.kit?.bike || me.kit?.rider)) return;
  try { const { build } = await import("./kit.js"), g = await build({ bike: me.kit.bike, rider: me.kit.rider, look: me.look }); if (turn !== dressing) return g.userData.dispose?.(); wear(g); }
  catch (e) { console.warn(e); $("#kitmsg").textContent = e.message ?? "That model could not be shown."; }
}
async function kits() {
  let list = []; try { list = await (await import("./kit.js")).listKits(); } catch { /* no storage */ }
  const box = $("#kits"); box.textContent = "";
  for (const k of list) {
    const li = document.createElement("li"), name = document.createElement("span"); name.textContent = k.name || "Unnamed"; const kind = document.createElement("small"); kind.textContent = k.kind === "both" ? "bike and rider" : k.kind; li.append(name, kind);
    for (const slot of k.kind === "both" ? ["bike", "rider"] : [k.kind]) {
      const b = document.createElement("button"), on = me.kit?.[slot] === k.id; b.textContent = on ? `Your ${slot}` : `Use as ${slot}`; b.setAttribute("aria-pressed", on);
      b.onclick = () => { me.kit = { bike: null, rider: null, ...me.kit, [slot]: on ? null : k.id }; saveProfile(me); dress(); kits(); }; li.append(b);
    }
    const x = document.createElement("button"); x.className = "quiet"; x.textContent = "Remove"; x.onclick = async () => { await (await import("./kit.js")).removeKit(k.id); for (const slot of ["bike", "rider"]) if (me.kit?.[slot] === k.id) me.kit[slot] = null; saveProfile(me); dress(); kits(); }; li.append(x); box.append(li);
  }
}
$("#kitfile").onchange = async (e) => {
  const msg = $("#kitmsg"); if (!e.target.files.length) return; msg.textContent = "Reading the model";
  try {
    const { loadKit, saveKit } = await import("./kit.js"), kit = await saveKit(await loadKit([...e.target.files]));
    me.kit = { bike: null, rider: null, ...me.kit, ...(kit.kind !== "rider" && { bike: kit.id }), ...(kit.kind !== "bike" && { rider: kit.id }) }; saveProfile(me); msg.textContent = (kit.warnings ?? []).join(" "); dress(); kits();
  } catch (err) { msg.textContent = err.message || "That file could not be read."; } e.target.value = "";
};
for (const [id, key, lo, hi] of [["me-mass", "mass", 35, 160], ["me-bike", "bike", 5, 30], ["me-ftp", "ftp", 60, 500]]) $("#" + id).onchange = (e) => { const v = +e.target.value; if (v >= lo && v <= hi) { me[key] = v; saveProfile(me); } you(); };
$("#me-name").onchange = (e) => { me.name = e.target.value.trim().slice(0, 20); saveProfile(me); };
$("#me-pacers").onchange = (e) => { me.pacers = e.target.checked; saveProfile(me); }; $("#me-ghost").onchange = (e) => { me.ghost = e.target.checked; saveProfile(me); };
$("#me-sound").onchange = (e) => { me.sound = e.target.checked; saveProfile(me); if (sound) sound.muted = !me.sound; mute(); };
$("#me-feel").oninput = (e) => { me.feel = +e.target.value / 100; $("#feel-out").textContent = e.target.value + "%"; saveProfile(me); };
$("#me-grade").onchange = (e) => { me.viaGrade = e.target.checked; saveProfile(me); };
$("#me-diff").oninput = (e) => { me.difficulty = +e.target.value / 100; $("#diff-out").textContent = e.target.value + "%"; saveProfile(me); if (sensors) sensors.difficulty = me.difficulty; };
you(); kits(); rides();

// devices: a trainer, a power meter, a heart strap
async function kit() {
  if (!sensors) { const m = await import("./sensors/hub.js"); sensors = new m.Sensors(); trainerSetup(sensors); sensors.difficulty = me.difficulty; sensors.setRider?.({ mass: me.mass, bike: me.bike }); sensors.on("change", devices); sensors.on("problem", (e) => { $("#kit-msg").textContent = e.message ?? String(e); if (playing()) say(e.message ?? "A device has a problem", 6); }); devices(); }
  return sensors;
}
function devices() {
  const list = sensors?.devices ?? [], what = (c) => Object.entries({ power: "power", cadence: "cadence", heart: "heart rate", slope: "follows the hill", pace: "speed", steps: "steps" }).filter(([k]) => c?.[k]).map(([, v]) => v).join(", ");
  $("#devices").innerHTML = list.map((d) => `<li><i class="${esc(d.status)}"></i><span>${esc(d.name || d.kind)}<br><small>${esc(what(d.can) || d.kind)}</small></span><small>${esc({ ble: "Bluetooth", ant: "ANT+", sim: "pretend" }[d.via] ?? d.via)} · ${esc(d.status)}</small><button class="quiet" data-drop="${esc(d.id)}">Remove</button></li>`).join("");
  $("#kit-none").hidden = list.length > 0; const tab = $('.tabs [data-tab="kit"]'); tab.innerHTML = "Devices" + (list.some((d) => d.status === "connected") ? "<i></i>" : "");
}
document.addEventListener("click", async (e) => {
  const k = e.target.closest("[data-kit]")?.dataset.kit, drop = e.target.closest("[data-drop]")?.dataset.drop, msg = $("#kit-msg");
  if (drop) { sensors?.remove(drop); return; } if (!k) return; msg.textContent = "";
  try { const s = await kit(); if (k === "ant") {
    const field = $("#ant-key"), key = field.value;
    field.value = "";
    await s.addAnt({ key: key || undefined });
    $("#ant-entry").hidden = true;
  } else if (k === "sim") s.addSimulated(); else if (k === "simrun") s.addSimulatedTreadmill(); else await s.addBluetooth(k); }
  catch (err) { msg.textContent = /cancel/i.test(err.message ?? "") ? "" : err.message || "That did not work."; }
});
const kitShown = () => { const s = sensors?.supported; if (s && !s.ble) $('[data-kit="trainer"]').disabled = $('[data-kit="heart"]').disabled = $('[data-kit="power"]').disabled = true; if (s && !s.ant) $('[data-kit="ant"]').disabled = true; if (s && !s.ble && !s.ant) $("#kit-msg").textContent = "This browser cannot talk to Bluetooth or USB devices. Use Chrome or Edge on a computer."; };
kit().then(kitShown, (e) => console.warn("sensors", e));

// friends: a room with a code
const sharing = {};
function updateSharing() {
  for (const field of ["power", "cadence"]) {
    const input = $("#share-" + field);
    sharing[field] = input.checked = store.get("share-" + field, true) === true;
  }
  room?.setSharing(sharing);
}
updateSharing();
for (const field of ["power", "cadence"]) {
  $("#share-" + field).onchange = e => {
    sharing[field] = e.target.checked;
    store.set("share-" + field, sharing[field]);
    room?.setSharing(sharing);
  };
}
addEventListener("storage", e => {
  if (e.key === "neve-motion.share-power" || e.key === "neve-motion.share-cadence") updateSharing();
});

let joining = null;
function leaveRoom() {
  const old = room;
  joining = room = null;
  old?.leave();
  hold = 0;
  $("#room-msg").textContent = $("#room-code").value = "";
  const url = new URL(location.href);
  if (url.searchParams.has("room")) {
    url.searchParams.delete("room");
    history.replaceState(null, "", url);
  }
  riders();
}
function onRoomRoute() {
  return !!room?.code && room.route === routeId && route?.id === routeId && !route.doc.own;
}
async function joinRoom(code) {
  if (room || joining) leaveRoom();
  const msg = $("#room-msg"); msg.textContent = "";
  if (routeId.startsWith("my-")) { msg.textContent = "Choose a built-in road to ride with friends. Personal tracks stay in this browser."; return; }
  const attempt = joining = { route: routeId };
  try {
    const { Room } = await import("./room.js");
    const available = await Room.available();
    if (joining !== attempt) return;
    if (!available) throw Error("Riding with friends needs the hosted app. This copy is running without its relay.");
    const r0 = room = new Room({ sharing });
    room.on("join", (p) => { say(`${p.name} joined`); riders(); }); room.on("leave", (p) => { if (room === r0) say(`${p.name} left`); riders(); });
    room.on("close", ({ retry }) => { if (!retry) leaveRoom(); else riders(); });
    room.on("open", () => { if (room.route !== routeId) leaveRoom(); else riders(); });
    room.on("bell", (p) => { sound?.bell(); say(`${p.name} rings their bell`); }); room.on("wave", (p) => say(`${p.name} waves`)); room.on("say", (p, text) => say(`${p.name}: ${text ?? ""}`));
    room.on("start", p => {
      if (joining === attempt) attempt.start = p.at;
      else if (onRoomRoute()) countIn(p.at);
    });
    room.on("finish", (p, f) => say(`${p.name} finished${f?.time ? " in " + clock(f.time) : ""}`, 6));
    room.on("error", (e) => { msg.textContent = e.text ?? ""; });
    const r = await room.join({ code: code || null, name: me.name || "Rider", look: me.look, route: routeId });
    if (joining !== attempt) return;
    if (!r.route || r.route.startsWith("my-")) throw Error("Personal tracks cannot be used in rooms.");
    joining = null;
    if (r.route !== routeId) { routeId = r.route; s0 = 0; rival = null; roads(); begin(); }
    riders();
    if (attempt.start && room === r0) countIn(attempt.start);
  } catch (err) {
    if (joining !== attempt) return;
    leaveRoom();
    msg.textContent = err.message || "Could not join that room.";
  }
}
function riders() {
  const on = !!room?.code; $("#room-on").hidden = !on; $("#room-off").hidden = on; $('.tabs [data-tab="room"]').innerHTML = "Friends" + (on ? "<i></i>" : ""); if (!on) return;
  $("#room-show").textContent = room.code; $("#room-start").hidden = !room.isHost; $("#room-riders").innerHTML = `<li><i style="background:${esc(me.look.jersey)}"></i>${esc(me.name || "You")} (you)</li>` + [...room.others.values()].map((o) => `<li><i style="background:${esc(o.look?.jersey ?? "#888")}"></i>${esc(o.name)}</li>`).join("");
}
$("#room-new").onclick = () => joinRoom(null); $("#room-join").onclick = () => joinRoom($("#room-code").value.trim().toUpperCase());
$("#room-leave").onclick = leaveRoom; $("#room-copy").onclick = async () => { try { await navigator.clipboard.writeText(room.link); $("#room-msg").textContent = "Link copied."; } catch { $("#room-msg").textContent = room.link; } };
$("#room-start").onclick = () => { room?.start(10); };
if (q.get("room")) { $("#room-code").value = q.get("room").toUpperCase(); joinRoom(q.get("room").toUpperCase()); }
function countIn(at) { hold = at; if (mode === "menu") go(); }

// --- a road, a day ------------------------------------------------------------------------
const wasmReady = init();
async function open(id) { if (id.startsWith("my-")) { files ??= await import("./import.js"); const doc = await files.get(id); if (!doc) throw Error("That road is no longer saved here."); return new Route(doc); } return load(id); }
async function begin(replay = null, prepared = null) {
  // All route changes pass here, including imports, recovery and a late join.
  if ((room || joining) && (replay || (room?.route ?? joining?.route) !== routeId)) leaveRoom();
  playback?.close(); playback = null;
  const id = ++session; mode = replay ? "replay" : "menu"; wx = null; weather = null; show();
  document.body.classList.add("loading"); $("#go").disabled = true;
  $("#forecast").hidden = true; $("#wx-note").hidden = true; $("#timings").open = s0 > 0; $("#ready").textContent = "Loading the road";
  if (!route || route.id !== routeId) {
    $("#simulator").href = "planner.html";
    let r; try { r = prepared ?? await open(routeId); } catch (e) { if (id !== session) return; console.warn(e); if (routeId !== "hardknott") { routeId = "hardknott"; return begin(); } throw e; } if (id !== session) return;
    route = r;
    $("#england-credit").hidden = !!route.grid;
    $("#region-credit").textContent = route.doc.terrain?.credit ?? "";
    $("#region-credit").hidden = !route.grid;
    props?.dispose(); walls = new Walls(terrain, scene, route.doc, route, near.gap); props = new Props(terrain, scene, route); terrain.onTile = (t) => { walls.build(t); props.build(t); };
    $("#go span").textContent = route.foot ? (route.kind === "run" ? "Start running" : "Start walking") : "Start riding";
    $("#route h2").textContent = route.name; $("#route .where").textContent = route.where ?? ""; $("#route .blurb").textContent = route.blurb ?? ""; $("#climbs").textContent = "";
    rider.foot = route.foot; rider.pace = route.kind === "run"; terrain.path.value = route.kind === "hike" ? 1 : 0; dress(); document.body.classList.toggle("foot", rider.foot);
    store.set("last", routeId); const u = new URL(location.href); u.searchParams.set("route", routeId); u.searchParams.delete("s"); history.replaceState(null, "", u);
  }
  // Carry only public cycling courses into the planner, keeping private tracks and room codes out.
  if (!route.foot && !route.doc.own && !route.id.startsWith("my-")) $("#simulator").href = "planner.html?route=" + encodeURIComponent(route.id);
  s0 = clamp(s0, 0, route.length - 50); rider.reset(s0); you(); if (q.get("w")) rider.target = +q.get("w"); resetPack(rider, route); if (rival && rival.routeId !== route.id) rival = null;
  $("#rival").hidden = !rival; if (rival) $("#rival span").textContent = `Racing your ride of ${stamp(rival.startedAt)}: ${(rival.trace[rival.trace.length - 1] / 1000).toFixed(1)} km in ${clock(rival.time)}.`;
  now = replay?.day ?? Date.parse(day.when + ":00Z");
  game.begin(route, me, s0, { day: now, room, rival });
  if (replay) startReplay(replay.track, false);
  route.at(rider.s, here); E0 = Math.round(here.E / 1000) * 1000; N0 = Math.round(here.N / 1000) * 1000;
  const [lat, lon] = route.toWGS(here.E, here.N), when = new Date(now), month = when.getUTCMonth() + 1 + (when.getUTCDate() - 1) / 31;
  body = bodyAt(now, lat, lon, !!route.grid); sunTrack(now, lat, lon); U.uRidge.value = ridge = 1; near.clear(); terrain.reset(E0, N0, route.grid && lat < 0 ? (month+5)%12+1 : month, body.dir, route.terrain); props.origin(E0, N0); camDir = null;
  U.uRadarOn.value = 0; U.uFlat.value = 0; U.uCover.value = 0.3; U.uDrift.value.set(0, 0); U.uSnow.value = 0; sky.light(body, { cloud: 0.3, T: 15, Td: 8 });
  if (route.ready < route.n) { route.raw.fill(NaN); route.z.fill(NaN); route.ready = 0; terrain.profile(route.points(), (p) => { if (id === session) { route.heights(p.from, p.heights); hud.profile(route); stats(); } }); }
  hud.profile(route); stats(); raced();
  if (when.toISOString().slice(0,10) <= today()) {
    try {
      await wasmReady;
      const w = new Weather(wasm);
      await w.open(now, here.E, here.N, route.grid);
      if (id !== session) return;
      wx = w.now(now);
      weather = w;
    } catch (e) {
      if (id !== session) return;
      console.warn(e);
    }
  }
  if (!wx) {
    wx = sampleWeather;
  }
  if (!replay && (auto || (hold && onRoomRoute()))) { auto = false; go(); }
}
function region() {
  const entry = index.find((r) => r.id === routeId);
  $("#region").textContent = entry?.collection || entry?.region || (routeId.startsWith("my-") ? (route?.doc.pins ? "Custom track" : "Imported route") : "England");
}
function stats() {
  region();
  const done = route.ready >= route.n, km = (route.length / 1000).toFixed(1);
  const fact = (label, value, unit) => `<div><small>${label}</small><b>${value}</b> ${unit}</div>`;
  $("#route .facts").innerHTML = done
    ? fact("Distance", km, "km") + fact("Ascent", Math.round(route.climb), "m") + fact("Max grade", Math.round(route.steepest * 100), "%") + fact("High point", Math.round(route.high), "m")
    : `${km} km · surveying the road, ${Math.round((route.ready / route.n) * 100)}%`;
  $("#elevation").hidden = $("#timings").hidden = !done;
  if (done) elevation($("#elevation"), route, s0);
  if (!done) return; game.ready(); props.ready(game.segments);
  const best = store.get("pb." + route.id, {});
  const sections = segmentsOf(route).filter((g) => !(g.lap > 1));
  $("#timings summary").textContent = `Timed sections (${sections.length})`;
  $("#timings").hidden = !sections.length && !s0;
  $("#climbs").innerHTML = sections.map((g) => `<li><b>${esc(g.whole ? "The whole road" : g.name)}${g.laps > 1 ? `, ${g.laps} times` : ""}</b><span>${best[g.id] ? "your best " + clock(best[g.id].time) : "not ridden yet"}</span>${g.whole ? "" : `<small>${esc(g.note)}${g.from < 300 ? "" : ` <button class="quiet" data-from="${Math.max(0, Math.round(g.from - 200))}">${Math.abs(s0 - Math.max(0, Math.round(g.from - 200))) < 2 && s0 > 0 ? "Starting here" : "Start at its foot"}</button>`}</small>`}</li>`).join("") + (s0 > 0 ? `<li><span><button class="quiet" data-from="0">Start from the beginning of the road</button></span></li>` : "");
}

// --- riding, pausing, finishing ------------------------------------------------------------
function show() { $("#menu").hidden = mode !== "menu"; $("#hud").hidden = mode !== "ride"; $("#pause").hidden = mode !== "pause"; $("#done").hidden = mode !== "done"; $("#replay").hidden = mode !== "replay"; }
async function go() {
  if (fitting.open && wx && mode==="menu") fitting.close();
  if (!wx || mode !== "menu") return;
  if (joining || (room && !onRoomRoute())) leaveRoom();
  if ($("#cal-dialog").open) { sensors?.stopTest(); $("#cal-dialog").close(); }
  mode = "ride"; show(); view = 0;
  // Room membership, FTP and the pacers switch can all change in the menu.
  game.friends = !!room?.code; game.seedPacers();
  say(phone && !sensors?.has?.power && !sensors?.has?.pace ? "Tap − or + to adjust your effort." : rider.pace ? (sensors?.has?.pace ? "Start the belt to set off." : "Up and down arrows set your pace.") : sensors?.has?.power ? "Pedal to set off." : rider.foot ? "Up and down arrows set your effort." : "Up and down arrows set your power. Space brakes.", 5); $("#view").focus?.();
  rec = new exporter.Recorder({ name: route.name, sport: route.kind === "run" ? "running" : route.kind === "hike" ? "walking" : "cycling" });
  recNext = 0; keptAt = 0;
  audio();
  try {
    const ride = rec, wake = await navigator.wakeLock?.request("screen");
    if (rec === ride && (playing() || mode === "pause")) lock = wake;
    else wake?.release();
  } catch { /* not allowed: the screen may dim */ }
}
async function audio() {
  if (me.sound === false) return;
  try { SoundKind ??= (await import("./sound.js")).Sound; sound ??= new SoundKind(); sound.muted = false; await sound.start(); } catch (e) { console.warn("sound", e); }
  mute();
}
function mute() {
  const off = me.sound === false || !!sound?.muted;
  $("#mute").classList.toggle("off", off);
  $("#mute").setAttribute("aria-pressed", !off);
}
function pause() { if (mode !== "ride") return; if (game.t > 0) sample(); mode = "pause"; show(); sound?.stop(); sensors?.setSlope({ grade: 0 }); $("#pause-facts").textContent = `${((rider.s - s0) / 1000).toFixed(2)} km in ${clock(rider.moving)} · ${Math.round(rider.climbed)} m climbed`; }
function resume() { if (mode !== "pause") return; mode = "ride"; show(); audio(); }
/** Save a ride as a file: the one just done, or one from the list. */
function fileOf(r, title, k) {
  const name = `${title} ${new Date(r.startedAt).toISOString().slice(0, 10)}`.replace(/[^\w -]+/g, "").replace(/ +/g, "-").toLowerCase();
  exporter.download(`${name}.${k}`, k === "fit" ? exporter.toFIT(r) : k === "tcx" ? exporter.toTCX(r) : exporter.toGPX(r), k === "fit" ? "application/octet-stream" : "application/xml");
}
/** Keep the ride in this browser: every half minute while riding, so that a closed tab loses little, and once more at the end. */
async function stash(done, sum) {
  const r = rec; if (!r || r.samples.length < 2 || r.samples.at(-1).dist <= 0) return null;
  try { past ??= await import("./history.js"); const line = await past.keep(r, { route: { id: route.id, name: route.name }, s0: game.s0, day: game.day, partial: !done, complete: !!sum?.complete, results: game.results }); if (done) rides(); return line; }
  catch (e) { console.warn(e); if (done) $("#done-kept").textContent = e.message; return null; }
}
const stamp = (t) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }), day0 = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
/** The rides kept in this browser: save any of them as a file, race it again, or take it off the list. */
async function rides() {
  let list = []; const msg = $("#rides-msg"); try { past ??= await import("./history.js"); list = await past.list(); msg.textContent = ""; } catch (e) { msg.textContent = e.message; }
  const box = $("#rides"); box.textContent = ""; $("#rides-none").hidden = list.length > 0;
  for (const r of list) {
    const li = el("li"), facts = el("small", `${stamp(r.startedAt)} · ${(r.km ?? 0).toFixed(2)} km in ${clock(r.moving ?? 0)} · ${r.climb ?? 0} m climbed${r.watts ? ` · ${r.watts} W` : ""}${r.heart ? ` · ${r.heart} bpm` : ""}`), row = el("div", null, "row");
    if (r.partial && r.id !== "ride-" + rec?.startedAt) facts.append(el("em", " · not finished: the page was closed"));
    li.append(el("b", r.name), facts); for (const g of r.results ?? []) if (!g.whole) li.append(el("small", `${g.name}: ${clock(g.time, true)}${g.watts ? ` at ${g.watts} W` : ""}`));
    if (r.routeId) {
      const watch = el("button", "Replay");
      watch.onclick = async () => {
        const id = session;
        msg.textContent = "";
        watch.disabled = true;
        try {
          if (room?.code) throw Error("Leave the room to replay a ride.");
          const full = await past.load(r.id);
          if (!full) throw Error("That ride is no longer kept here.");
          const track = new Replay(full);
          const road = route?.id === r.routeId ? route : await open(r.routeId);
          if (id !== session || mode !== "menu" || room?.code) return;
          routeId = r.routeId; s0 = r.s0 ?? 0; rival = null;
          roads(); begin({ track, day: r.day }, road);
        } catch (e) { msg.textContent = e.message; }
        finally { watch.disabled = false; }
      };
      row.append(watch);
      const go = el("button", "Race it"); go.onclick = async () => { try { const rv = await past.rival(r.id); if (!rv) throw Error("That ride is too short to race."); if (room?.code) throw Error("Leave the room first: a past ride is raced on your own."); rival = rv; routeId = rv.routeId; s0 = rv.s0; $('.tabs [data-tab="road"]').click(); roads(); begin(); } catch (e) { msg.textContent = e.message; } }; row.append(go);
    }
    for (const k of ["fit", "tcx", "gpx"]) {
      const f = el("button", "." + k); f.setAttribute("aria-label", `Save the ride of ${stamp(r.startedAt)} as a ${k} file`);
      f.onclick = async () => { try { const full = await past.load(r.id); if (!full) throw Error("That ride is no longer kept here."); fileOf(full, r.name, k); } catch (e) { msg.textContent = e.message; } }; row.append(f);
    }
    const x = el("button", "Remove", "quiet"); x.onclick = async () => { try { await past.remove(r.id); if (rival?.id === r.id) { rival = null; begin(); } } catch (e) { msg.textContent = e.message; } rides(); }; row.append(x);
    li.append(row); box.append(li);
  }
}
function finished(sum) {
  sample();
  $("#watch").disabled = rec.samples.length < 2;
  mode = "done"; show(); sound?.stop(); sensors?.setSlope({ grade: 0 }); lock?.release?.(); lock = null; room?.finish?.({ time: sum.time });
  $("#done-kicker").textContent = sum.complete ? "End of the road" : "Ride ended"; $("#done-title").textContent = sum.complete ? `${route.name}, ridden` : route.name;
  const n = (v, l) => `<div><b>${v}</b><small>${l}</small></div>`, s = rec?.summary?.() ?? {};
  $("#done-nums").innerHTML = n(sum.km.toFixed(2), "km") + n(clock(sum.moving), "riding") + n(Math.round(sum.climbed), "m climbed") + n(sum.moving > 1 ? ((sum.km / sum.moving) * 3600).toFixed(1) : "0", "km/h average")
    + n(Math.round(sum.watts), "watts average") + n(s.np ? Math.round(s.np) : "–", "watts normalised") + n(Math.round(sum.kj), "kJ of work") + n(s.avgHeart ? Math.round(s.avgHeart) : "–", "bpm average");
  $("#done-climbs").innerHTML = sum.results.map((r) => `<li><b>${esc(r.whole ? "The whole road" : r.name)}</b><span class="${r.better && r.old ? "up" : ""}">${clock(r.time, true)}${r.old ? (r.better ? ` · ${clock(r.old - r.time, true)} faster than your best` : ` · ${clock(r.time - r.old, true)} off your best`) : " · your first time"}</span><small>${r.watts} W${r.vam ? ` · climbing ${r.vam} m an hour` : ""}</small></li>`).join("");
  $("#done-badges").innerHTML = sum.earned.map((b) => `<span title="${esc(b.how)}">${esc(b.name)}</span>`).join("");
  for (const b of $$("[data-save]")) b.disabled = !rec || sum.km < 0.05; you();
  const rv = sum.rival, gap = rv ? Math.abs(rv.gap) : 0;
  $("#done-kept").textContent = ""; stash(true, sum).then((line) => { if (line) $("#done-kept").textContent = "It is also kept in this browser, under Rides."; });
  if (rv && sum.km > 0.05) $("#done-climbs").insertAdjacentHTML("afterbegin", `<li><b>Against your ride of ${esc(stamp(rv.startedAt))}</b><span class="${rv.gap < 0 ? "up" : ""}">${gap < 0.5 ? "level with it" : `${clock(gap, true)} ${rv.gap < 0 ? "ahead" : "behind"}`}${rv.reached ? "" : " where you stopped"}</span></li>`);
}
game.on((e) => {
  if (e.type === "approach") say(`${e.segment.name} starts in 300 m: ${e.segment.note}`, 7);
  else if (e.type === "enter") { say(`${e.segment.name}${e.segment.lap ? `, lap ${e.segment.lap} of ${e.segment.laps}` : ""}: the clock is running${e.segment.pb ? ". Your best is " + clock(e.segment.pb.time) : ""}`, 5); sound?.cheer?.("segment"); }
  else if (e.type === "result") { const r = e.result; say(`${r.name}: ${clock(r.time, true)}${r.old ? (r.better ? `, ${clock(r.old - r.time, true)} faster than your best` : `, ${clock(r.time - r.old, true)} off your best`) : ""}`, 9); sound?.cheer?.(r.better && r.old ? "best" : "segment"); rec?.lap?.({ name: r.name }); }
  else if (e.type === "badge") { toast(e.badge.name, e.badge.how); sound?.cheer?.("badge"); }
  else if (e.type === "pass") say(`You passed ${e.pacer.name}`, 3.5); else if (e.type === "passed") say(`${e.pacer.name} comes past`, 3.5);
  else if (e.type === "finish") { sound?.cheer?.("finish"); finished(e.summary); }
});
let quiet, quiet2; function say(text, s = 3.2) { const e = $("#say"); e.textContent = text; e.classList.add("on"); clearTimeout(quiet); quiet = setTimeout(() => e.classList.remove("on"), s * 1000); }
function toast(title, sub) { const e = $("#toast"); e.innerHTML = `${esc(title)}<small>${esc(sub)}</small>`; e.classList.add("on"); clearTimeout(quiet2); quiet2 = setTimeout(() => e.classList.remove("on"), 6000); }
$("#go").onclick = go;
function notify(text) {
  $("#capture-msg").textContent = text;
  clearTimeout(captureTimer);
  captureTimer = setTimeout(() => $("#capture-msg").textContent = "", 3000);
}
function startReplay(track, fromFinish) {
  mode = "replay"; show(); keys.clear(); view = 0; camDir = null;
  const finish = fromFinish ? { rider: { ...rider }, wheel, now, body, time: U.uTime.value } : null;
  playback = player(track, route, s0, rider, renderer.domElement, notify, () => { camDir = null; });
  playback.finish = finish;
  $("#view").focus();
}
function exitReplay() {
  const { finish } = playback;
  playback.close(); playback = null;
  if (finish) {
    mode = "done"; show(); $("#watch").focus();
    Object.assign(rider, finish.rider);
    wheel = finish.wheel; now = finish.now; body = finish.body; U.uTime.value = finish.time;
  } else begin();
}
document.addEventListener("visibilitychange", () => { if (document.hidden) playback?.pause(); });
const act = {
  photo: () => {
    if (playback && $("#play").disabled) return notify("Wait for the replay to load.");
    takePhoto = true;
  },
  replay: () => startReplay(new Replay(rec), true), exit: exitReplay,
  play: () => playback.toggle(), video: () => playback.video(),
  view: () => (view = (view + 1) % 3), pause, resume, end: () => game.end(rider, false), again: () => { auto = true; begin(); }, choose: () => begin(), norival: () => { rival = null; begin(); },
  up: () => (rider.pace ? (rider.goal = clamp(rider.goal + 0.5 / 3.6, 0, 7)) : (rider.target = clamp(rider.target + 10, 0, 900))), down: () => (rider.pace ? (rider.goal = clamp(rider.goal - 0.5 / 3.6, 0, 7)) : (rider.target = clamp(rider.target - 10, 0, 900))),
  bell: () => { sound?.bell(); room?.bell?.(); }, mute: () => { me.sound = me.sound === false; saveProfile(me); if (me.sound) audio(); else if (sound) { sound.muted = true; mute(); } $("#me-sound").checked = me.sound; },
};
document.addEventListener("click", (e) => {
  const from = e.target.closest("[data-from]"); if (from && mode === "menu") { s0 = +from.dataset.from; rival = null; begin(); return; }
  const b = e.target.closest("[data-do]"), s = e.target.closest("[data-save]"); if (b) { act[b.dataset.do](); b.blur(); }
  if (s && rec) fileOf(rec, route.name, s.dataset.save);
});
addEventListener("keydown", (e) => {
  if (fitting.open || trackDialog.open || e.altKey || e.metaKey || e.ctrlKey) return;
  if (!e.repeat && e.code === "KeyP" && (playing() || mode === "pause" || playback)) act.photo();
  if (playback) {
    if (e.repeat) return;
    if (e.code === "KeyV") act.view();
    if (e.code === "Escape") act.exit();
    if (e.code === "Space" && !e.target.closest?.("button,select")) { e.preventDefault(); act.play(); }
    return;
  }
  if ($("#cal-dialog").open || e.target.closest?.("a[href],input,summary,select,textarea")) return; keys.add(e.code);
  if (mode === "menu") { if (e.code === "Escape") browse(false); if (e.code === "Enter" && !e.target.closest?.("button")) go(); return; } if (mode === "pause") { if ((e.code === "Enter" && !e.target.closest?.("button")) || e.code === "Escape") resume(); return; } if (mode !== "ride") return;
  if (!e.repeat) { if (e.code === "KeyV") act.view(); if (e.code === "KeyB") act.bell(); if (e.code === "KeyM") act.mute(); } if (e.code === "Escape") pause();
  if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
});
addEventListener("keyup", (e) => keys.delete(e.code)); addEventListener("blur", () => keys.clear());

// --- the loop ----------------------------------------------------------------------------
let seen = performance.now(), slow = 16, W = 0, H = 0, secs = 0, bytes0 = 0;
function resize() { W = innerWidth; H = innerHeight; const cap = phone ? 1.1e6 : 3.4e6, k = Math.min(devicePixelRatio || 1, 2, Math.sqrt(cap / (W * H))) * quality; renderer.setPixelRatio(k); renderer.setSize(W, H, false); sky.size(Math.round(W * k), Math.round(H * k)); camera.aspect = W / H; camera.updateProjectionMatrix(); }
addEventListener("resize", resize); resize();

/** Sample friends for physics before moving, then add local bikes at their new positions. */
function sampleFriends() {
  others.length = 0;
  friends.length = 0;
  const time = performance.now();
  if (onRoomRoute()) for (const o of room.others.values()) {
    const peer = room.predict(o.id, time);
    if (!peer) continue;
    const limit = Math.max(0, route.half - 0.4);
    const lane = clamp(peer.lane ?? homeLane(route), -limit, limit);
    others.push({ id: "f" + o.id, name: o.name, kind: "friend", s: room.at(o.id, time, peer), lane, v: peer.v, look: o.look, c: o.c, lean: o.g, w: o.w });
    if (peer.weight > 0) friends.push({ ...peer, lane, cda: DEFAULT_CDA, predicted: peer.s });
  }
}
function company() {
  for (const p of game.pacers) others.push({ id: p.id, name: p.name, kind: "pacer", lane: p.rider.lane, s: p.rider.s, v: p.rider.v, look: p.look, crank: p.rider.crank, wheel: p.wheel, lean: p.rider.lean, w: p.rider.power });
  if (game.ghost.on) others.push({ id: "ghost", name: "Your best", kind: "ghost", s: game.ghost.s, v: rider.v, look: me.look });
  if (game.rival?.on) { const rv = game.rival, k = Math.min(rv.trace.length - 2, Math.floor(game.t)); others.push({ id: "rival", name: `You, ${day0(rv.startedAt)}`, kind: "ghost", s: rv.s, v: Math.max(0, rv.trace[k + 1] - rv.trace[k]), look: me.look }); }
}
// An initial point, one per active second, and the exact pause/finish positions.
function sample() {
  if (!rec || rec.samples.at(-1)?.elapsed === game.t) return;
  const at = route.at(rider.s), [lat, lon] = route.toWGS(at.E, at.N);
  rec.add({ t: Date.now(), lat, lon, ele: at.z, dist: rider.s - s0, speed: rider.v, power: rider.power,
    cadence: rider.cadence, heart: sensors?.live?.heart, grade: at.grade, temp: wx?.T,
    elapsed: game.t, lane: rider.lane, lean: rider.lean, crank: rider.crank });
  recNext = Math.floor(game.t) + 1;
}
function tick(dt) {
  if (!route) return;
  if (playback) {
    playback.tick(dt);
    U.uTime.value = playback.time;
    now = game.day + playback.time * 1000;
    wheel = (rider.s - s0) / 0.335;
  }
  if (wx && weather) wx = weather.now(now);
  if (playback) return;
  if (!playing()) { if (!reducedMotion.matches) spin += dt * 0.07; return; }
  now += dt * 1000; U.uTime.value += dt; sampleFriends();
  const left = hold - performance.now(); $("#count").hidden = !(left > 0); if (left > 0) { company(); $("#count").textContent = Math.ceil(left / 1000); return; }
  hold = 0;
  if (!recNext) sample();
  const K = (...c) => c.some((k) => keys.has(k)), step = (K("ArrowUp", "KeyW") ? 1 : 0) - (K("ArrowDown", "KeyS") ? 1 : 0);
  const live = sensors?.live, legs = live && live.power === live.power;                    // a power meter or trainer is speaking
  const belt = live && live.pace === live.pace ? live.pace : NaN;                    // a treadmill or a footpod says how fast: on foot that is all there is to know
  rider.pace = route.kind === "run" || (rider.foot && belt === belt); if (rider.pace && !(belt === belt)) rider.goal = clamp(rider.goal + step * 0.55 * dt, 0, 7);
  if (rider.pace) hadLegs = false; else if (legs) rider.target = live.power; else { if (hadLegs) { rider.target = 0; say("The power reading stopped. Arrow keys set your power.", 6); } rider.target = clamp(rider.target + step * 90 * dt, 0, 900); } hadLegs = legs;
  route.at(rider.s, here); ahead.length = 0;
  for (let d = 4; d <= 60; d += 4) { const i = Math.min(route.n - 1, Math.round((rider.s + d) / STEP)); ahead.push([d, route.bend[i]]); }
  // the wind at 10 m, less what the land, the trees and the houses upwind of this place take off it (baked into the route; 60% where it is not)
  reach = wx ? route.exposed(rider.s, (Math.atan2(-wx.w10[0], -wx.w10[1]) * 180) / Math.PI) : OPEN;
  const wind = (wx ? wx.w10[0] * here.hx + wx.w10[1] * here.hy : 0) * reach, cross = (wx ? wx.w10[1] * here.hx - wx.w10[0] * here.hy : 0) * reach, rho = wx ? (wx.surfacePa ?? wx.msl * 100 * Math.exp(-(here.z || 0) / 8400)) / (287 * (wx.T + 273.15)) : 1.2;
  const opt = { wind, cross, rho, brake: K("Space") ? 1 : 0, direct: legs, cadence: rider.pace ? (live?.steps === live?.steps ? live?.steps ?? NaN : NaN) : legs && !rider.foot && live.cadence === live.cadence ? live.cadence : NaN, speed: belt };      // on foot the trainer's cadence is not steps
  game.move(dt, rider, here, ahead, opt, friends);
  wheel += (rider.v * dt) / 0.335;
  if (!rider.foot) sensors?.setSlope(roadLoad(rider, opt, me));
  game.step(dt, rider, { rain: wx?.rain ?? 0, night: U.uNight.value });
  company();
  if (onRoomRoute()) room.send({ s: rider.s, v: rider.v, lane: rider.lane, w: rider.power, c: rider.cadence, g: rider.lean });
  // cattle grids rattle
  const grid = route.marks.find((m) => m.kind === "cattle_grid" && Math.abs(m.s - rider.s) < 1.5); if (grid && gridAt !== grid.s && rider.v > 1) { gridAt = grid.s; sound?.grid?.(); }
  if (sound && !sound.muted) sound.update(dt, { v: rider.v, air: Math.max(0, rider.v - wind), gust: clamp((wx?.gust ?? 0) / 18, 0, 1), power: rider.power, cadence: rider.cadence, coasting: rider.v > 1.5 && rider.cadence < 12, brake: rider.brake, grade: here.grade, effort: clamp(rider.power / (me.ftp * 1.15), 0, 1), surface: grid ? "grid" : (wx?.rain ?? 0) > 0.15 ? "wet" : "tarmac", rain: wx?.rain ?? 0, trees: clamp((near.count?.[0] ?? 0) / 260, 0, 1), water: props?.water(rider.s) ?? 0, sheep: props?.sheepNear ?? 0, night: U.uNight.value, season: new Date(now).getUTCMonth() + 1, height: here.z || 0 });
  // the ride file: one line a second
  if (playing() && rec.samples.length >= keptAt + 30) { keptAt = rec.samples.length; stash(false); }
  if (playing() && game.t >= recNext) sample();
}

// other riders are drawn as the same tube figure in their own colours, with a name over them
function tag(name) {
  const c = document.createElement("canvas"); c.width = 384; c.height = 80; const g = c.getContext("2d"); g.font = "600 40px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  const w = Math.min(370, g.measureText(name).width + 44); g.fillStyle = "rgba(16,19,22,.62)"; g.beginPath(); g.roundRect((384 - w) / 2, 8, w, 64, 32); g.fill(); g.fillStyle = "#f4f1ea"; g.fillText(name, 192, 42, 330);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; const sp = new T.Sprite(new T.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); sp.scale.set(1.7, 0.354, 1); sp.position.y = 2.05; return sp;
}
function figure(o) {
  let f = crowd.get(o.id);
  if (!f) { const g = shape(o.look ?? {}); if (o.kind === "ghost") g.traverse((m) => { if (m.material) { m.material.transparent = true; m.material.opacity = 0.4; m.material.depthWrite = false; m.material.color.lerp(new T.Color("#bfe2ff"), 0.6); } }); if (o.kind !== "ghost") cast(g); const label = tag(o.name); g.add(label); scene.add(g); crowd.set(o.id, (f = { g, label, crank: 0, wheel: 0 })); }
  f.seen = frame; return f;
}
function put(g, s, off, lean, crank, wheelAt) {
  route.at(s, tmp); const x = tmp.E - E0 - tmp.hy * off, z = N0 - (tmp.N + tmp.hx * off), y = tmp.z === tmp.z ? tmp.z : terrain.height(tmp.E, tmp.N) ?? 0;
  g.position.set(x, y + 0.01, z); g.rotation.set(0, 0, 0); g.rotateY(Math.atan2(-tmp.hx, tmp.hy)); if (!route.foot) { g.rotateX(Math.atan(tmp.grade)); g.rotateZ(lean || 0); } g.userData.pose(crank, wheelAt); return tmp;
}
const fwd = new T.Vector3(), pos = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
function paint(dt) {
  if (!route) return;
  route.at(rider.s, here); const [lat, lon] = route.toWGS(here.E, here.N);
  terrain.update(here.E, here.N, here.hx * rider.v, here.hy * rider.v); near.update(here.E, here.N, route); props.update(here.E, here.N, rider.s, dt);
  if (weather) { weather.lat = lat; weather.lon = lon; }
  rock += ((!rider.foot && rider.cadence > 20 && rider.cadence < 72 && (here.grade > 0.08 || rider.power > me.ftp * 1.3) ? 1 : 0) - rock) * Math.min(1, dt * 2);
  const lane = rider.lane, at = put(bike, rider.s, lane, rider.lean + Math.sin(rider.crank) * 0.075 * rock, rider.crank, wheel), x = bike.position.x, z = bike.position.z, ground = bike.position.y - 0.01, pitch = Math.atan(at.grade), yaw = Math.atan2(-at.hx, at.hy);
  if (wx) {
    if (playing() || playback) body = bodyAt(now, lat, lon, !!route.grid);
    if (frame % 8 === 0) ridge = ridgeLight(terrain, here.E, here.N, ground + 1.5, body);
    U.uRidge.value += (ridge - U.uRidge.value) * (1 - Math.exp(-dt*5));
    terrain.sun = body.dir; // new distant tiles take the current light
    sky.light(body, wx); U.uCover.value = wx.cloud; U.uBase.value = Math.max(ground + 120, (route.low ?? ground) + wx.base); U.uTop.value = U.uBase.value + 520 + 3200 * clamp(wx.cape / 700, 0, 1); sky.u.uShallow.value = wx.cape > 60 ? 0 : 1; U.uFlat.value = wx.rain;
    U.uSnow.value = clamp((wx.snow ?? 0) / 6, 0, 1); U.uDrift.value.x += wx.w100[0] * 1.15 * dt; U.uDrift.value.y -= wx.w100[1] * 1.15 * dt; terrain.gale.value = Math.hypot(...wx.w10);
  }
  terrain.clock.value += dt;
  if (route.id === routeId && document.body.classList.contains("loading") && (terrain.fine(here.E, here.N) !== null || !terrain.missing || playing())) {
    document.body.classList.remove("loading");
  }
  // everyone else
  if (playing() || mode === "pause") for (const o of others) {
    const f = figure(o); f.label.visible = !takePhoto; if (o.kind === "pacer") { f.crank = o.crank; f.wheel = o.wheel; } else { f.crank += ((o.kind === "ghost" ? rider.cadence : o.c ?? 80) / 60) * Math.PI * 2 * dt; f.wheel += ((o.v ?? 0) * dt) / 0.335; }
    put(f.g, o.s, o.lane ?? (route.half < 1.2 ? 0 : homeLane(route) + route.trafficSide * 0.3), o.lean, f.crank, f.wheel); f.g.visible = Math.abs(o.s - rider.s) < 700;
  }
  for (const [id, f] of crowd) if (f.seen !== frame && (playing() || mode !== "pause")) { scrap(f.g); crowd.delete(id); }
  const s = U.uSun.value; U.uContact.value.set(x, z, at.hx, -at.hy);
  sunLamp.color.copy(U.uSunCol.value); sunLamp.position.set(x + s.x * 50, ground + s.y * 50, z + s.z * 50); sunLamp.target.position.set(x, ground, z); fill.color.copy(U.uAmb.value); fill.groundColor.copy(U.uBounce.value); fill.intensity = 2.2 + U.uNight.value * 3; sunLamp.intensity = U.uRidge.value * (1.6 + U.uNight.value * 2) * (1 - 0.84 * (wx?.cloud ?? 0) ** 3);
  // the camera: behind and above, swinging round the bends a little late
  route.at(rider.s + 5, look); fwd.set(look.hx, 0, -look.hy).normalize();
  if (!camDir) camDir = fwd.clone(); camDir.lerp(fwd, Math.min(1, dt * 2.2)).normalize();
  pos.set(x, ground, z);
  if (mode === "menu" || mode === "done") {
    // Keep the road ahead in the composition and the lens on the verge, clear of walls.
    const back = 4.25, offset = Math.min(1.68, route.half + lane);
    const a = yaw + Math.asin(offset * (.91 + .09 * Math.sin(spin)) / back);
    eye.set(x + Math.sin(a) * back, ground + 1.43 - here.grade * back * Math.cos(a - yaw), z + Math.cos(a) * back);
    aim.set(x, ground + .91, z); bike.visible = true;
  }
  else if (view === 1) { bike.visible = false; eye.set(x, ground + 1.62, z).addScaledVector(fwd, 0.1); aim.copy(eye).addScaledVector(fwd, 10).add(new T.Vector3(0, Math.sin(pitch) * 10 - 0.6, 0)); }
  else { const back = view === 2 ? 14 : 5.6, up = view === 2 ? 5.5 : 2.05; bike.visible = true; eye.copy(pos).addScaledVector(camDir, -back);
    route.at(Math.max(0, rider.s - back), tmp); const follow = Math.min(1, rider.s / back) * 0.75; eye.x += (tmp.E - E0 - tmp.hy * lane - eye.x) * follow; eye.z += (N0 - (tmp.N + tmp.hx * lane) - eye.z) * follow;        /* mostly back down the road itself, so a bend does not put the camera in a wall */
    eye.y = ground + up - here.grade * back * 0.55; aim.copy(pos).addScaledVector(camDir, 9); aim.y = ground + 1.0 + here.grade * 9 * 0.8; }
  const cg = terrain.height(E0 + eye.x, N0 - eye.z); if (cg !== null) eye.y = Math.max(eye.y, cg + 0.9);
  camera.position.copy(eye); camera.up.copy(UP); camera.lookAt(aim); if ((playing() || playback) && view === 1) camera.rotateZ(-rider.lean * 0.6);
  camera.fov = mode === "menu" || mode === "done" ? 46 : innerWidth < innerHeight ? 78 : 62 + clamp((rider.v - 9) * 0.55, 0, 7) * (playing() || playback ? 1 : 0);             // the view widens a little with speed
  // Keep the rear wheel above the replay controls, including on short screens.
  if (playback) camera.setViewOffset(W, H, 0, clamp(188 - H * .2, 0, H * .18), W, H);
  else if (playing()) camera.setViewOffset(W, H, 0, H * (W <= 760 && H > 530 ? .135 : .085), W, H);
  else if (mode === "menu" && (W > 760 || H <= 530)) camera.setViewOffset(W, H, -Math.min(W * .26, 190 + W * .015), 0, W, H);
  else if (mode === "menu") {
    camera.fov = 75;
    camera.setViewOffset(W, H, 0, H*.31, W, H);
  } else camera.clearViewOffset();
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(); U.uPx.value = sky.rt.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
  renderer.info.reset(); sky.draw(scene, camera, frame);
  if (takePhoto) { takePhoto = false; photo(renderer.domElement, route.name, notify); }
  if (playback && wx && !document.body.classList.contains("loading")) playback.ready();
  // three allocates the texture on the first render and updates it before each colour pass.
  U.uSunDepth.value = shadow.map?.texture ?? null;
  if (playing()) { const live = sensors?.live; hud.draw(rider, here, route, { gear: rider.gear, gears: GEARS.length, game, others, heart: live?.heart, sensor: rider.pace ? !!(live && live.pace === live.pace) : !!(live && live.power === live.power), draft: rider.draft }); }
}
function report() {
  const t = terrain.totals(), sum = t.bytes, rate = sum - bytes0; bytes0 = sum; const left = terrain.missing ?? 0, nearT = [...terrain.tiles.values()].filter((t) => t.level === 0 && t.mesh);
  $("#net span").textContent = `${(sum / 1e6).toFixed(0)} MB streamed, ${(rate / 1e6).toFixed(1)} MB/s now. ${nearT.length} km² at 1 m, ${nearT.reduce((s, t) => s + (t.nTrees ?? 0), 0).toLocaleString("en-GB")} trees, ${nearT.reduce((s, t) => s + (t.nHouses ?? 0), 0).toLocaleString("en-GB")} buildings${left ? `. ${left} tiles loading` : ""}`;
  const control = rider.pace ? "pace" : rider.foot ? "effort" : "power";
  $("#hint").textContent = sensors?.has?.power ? "Power from your connected device" : sensors?.has?.pace ? "Pace from your connected device" : `Use ↑ and ↓ to adjust ${control}`;
  const done = terrain.wanted ? 1 - left / terrain.wanted : 0;
  $("#go").disabled = !wx;
  $("#ready").textContent = !wx ? "Loading weather" : left > 2 ? `Loading landscape · ${Math.round(done*100)}%` : "";
  if (wx) {
    $("#forecast").hidden = false;
    $("#wx-note").hidden = false;
    $("#wx-note").textContent = wx === sampleWeather ? "Weather unavailable. Using sample conditions."
      : wx.source + (wx.estimatedCloud ? " · estimated cloud" : "") + (wx.irradiance == null ? "" : " · " + Math.round(wx.irradiance) + " W/m² sunlight");
    $("#forecast span").textContent = wx !== sampleWeather ? `${Math.round(wx.T)}°C · ${Math.round(Math.hypot(...wx.w10)*2.237)} mph` : "Sample weather";
    $("#forecast").title = day.name + " · " + wx.source;
    const cloud = "M6 17a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.6 1A4 4 0 1 1 18 17Z";
    $("#conditions").setAttribute("d", wx.rain > .1 ? cloud+"M8 20l-1 2m6-2-1 2m6-2-1 2" : wx.cloud > .55 ? cloud :
      U.uNight.value > .5 ? "M21 14a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z" : "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1");
  }
  if (wx) {
    const d = new Date(now), mph = Math.hypot(...wx.w10) * 2.237;
    const bearing = Math.atan2(-wx.w10[0], -wx.w10[1]) * 180 / Math.PI;
    const from = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round((bearing + 360) / 45) % 8];
    const wind = mph < .5 ? "calm" : `wind ${from} ${mph.toFixed(0)} mph`;
    const shelter = mph >= 1.5 ? `, ${(mph * reach).toFixed(0)} on the road` : "";
    const date = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    $("#sky").innerHTML = `<b>${date}, ${d.toISOString().slice(11, 16)} UTC</b><span>${wx === sampleWeather ? "Sample weather · " : ""}${wx.T.toFixed(0)} °C · ${wind}${shelter}</span><span>Cloud ${wx.estimatedCloud ? "≈" : ""}${(wx.cloud * 100).toFixed(0)}%${wx.rain > 0.1 ? ` · rain ${wx.rain.toFixed(1)} mm/h` : ""}</span>`;
    const field = !phone && beside(terrain.tiles,here,terrain.month);
    if (field) {
      const label = document.createElement("span");
      label.textContent = field;
      label.title = "Illustrative season · CROME 2024 crops or mapped orchard";
      $("#sky").append(label);
    }
  }
}
/** Move the ride on to this moment. Called for every frame, and by a timer when the tab is hidden so a workout does not stop. */
function advance(ms, draw) {
  const dt = Math.min(0.5, Math.max(0.001, (ms - seen) / 1000)); if (draw) slow += (Math.min(100, ms - seen) - slow) * 0.03; seen = ms; frame++; tick(dt); if (draw) paint(dt);
}
function loop(ms) {
  requestAnimationFrame(loop); advance(ms, !fitting.open && !trackDialog.open); const time = ms / 1000;
  if (time > secs) { secs = time + 1; if (route) report(); if (document.visibilityState === "visible" && frame > 300 && !(terrain.missing > 6)) { if (slow > 27 && quality > 0.55) { quality *= 0.85; slow = 18; resize(); } } }
}
try { const beat = new Worker(URL.createObjectURL(new Blob(["setInterval(()=>postMessage(0),100)"], { type: "text/javascript" }))); beat.onmessage = () => { if (document.hidden && playing()) advance(performance.now(), false); }; } catch { /* no worker: the ride pauses when hidden */ }
document.addEventListener("visibilitychange", async () => { if (!document.hidden && playing() && !lock) try { lock = await navigator.wakeLock?.request("screen"); } catch { /* fine */ } });
window.ride = { get bike() { return bike; }, rider, terrain, near, sky, U, renderer, camera, keys, game, me, others, get route() { return route; }, get props() { return props; }, get sensors() { return sensors; }, get room() { return room; }, get rec() { return rec; }, get sound() { return sound; }, get state() { return { now, wx, solar: body?.solar, slow, quality, mode, playing: playing(), here, lane: rider.lane, draft: rider.draft, reach, errors: terrain.errors, missing: terrain.missing }; }, go, pause, tick, paint, advance, act, set view(v) { view = v; } };
addEventListener("pagehide", () => sensors?.close?.());
roads(); begin(); requestAnimationFrame(loop);
if (q.has("studio") && !auto && !q.has("room")) {
  $('.tabs [data-tab="you"]').click();
  $("#customise").click();
}
