// What the rider reads: speed, power, the slope under the wheels, and where they are on the climb.
import { clock } from "./game.js";
const $ = (q) => document.querySelector(q);
const shade = (g) => (g > 0.16 ? "#d74a63" : g > 0.1 ? "#ed7041" : g > 0.06 ? "#f5a041" : g > 0.03 ? "#eace57" : g > -0.02 ? "#69c495" : "#67aed9");

function fade(g,w,h) {
  const wash = g.createLinearGradient(0,0,0,h);
  wash.addColorStop(0,"#11212b00"); wash.addColorStop(1,"#11212bc0");
  g.fillStyle=wash; g.fillRect(0,0,w,h);
}
export class Hud {
  constructor() { this.cv = $("#profile"); this.g = this.cv.getContext("2d"); this.bg = document.createElement("canvas"); this.t = 0; }
  /** Draw the whole route's height once; the moving mark is added each frame. */
  profile(route) {
    const w = (this.bg.width = this.cv.width), h = (this.bg.height = this.cv.height), g = this.bg.getContext("2d"), n = route.ready; this.route = route;
    g.clearRect(0, 0, w, h); if (n < 40) return;
    let lo = 1e9, hi = -1e9; for (let i = 0; i < n; i += 8) { lo = Math.min(lo, route.z[i]); hi = Math.max(hi, route.z[i]); }
    lo -= 8; hi = Math.max(hi + 8, lo + 60); this.lo = lo; this.hi = hi;
    const y = (z) => h - 9 - ((z - lo) / (hi - lo)) * (h - 36), per = route.n / w, k = 40;
    for (let x = 0; x < w; x++) {
      const i = Math.floor(x * per); if (i >= n) break;
      const a = Math.max(0, i - k), b = Math.min(n - 1, i + k), grade = (route.z[b] - route.z[a]) / ((b - a) * 0.5 || 1);
      g.fillStyle = shade(grade); g.fillRect(x, y(route.z[i]), 1, h - y(route.z[i]));
    }
    fade(g,w,h);
    g.fillStyle = "rgba(10,12,14,.28)"; g.fillRect(0, h - 4, w, 4);
    // names of the passes and places along the way
    if (innerWidth < 760) return;
    g.font = "600 18px system-ui, sans-serif"; g.textAlign = "center"; g.fillStyle = "#d0dee7";
    let last = -20;
    for (const m of route.marks) if (m.name && ["saddle", "village", "hamlet"].includes(m.kind)) {
      const half = g.measureText(m.name).width / 2, x = Math.max(half + 6, Math.min(w - half - 6, m.s / route.length * w));
      if (x-half < last+20 || m.s/.5 >= n) continue;
      last = x+half; g.fillText(m.name, x, 18);
    }
  }
  draw(rider, here, route, { gear, gears, game, others = [], heart = NaN, sensor = false, draft = 0 }) {
    const { g, cv } = this, w = cv.width, h = cv.height; g.clearRect(0, 0, w, h); g.drawImage(this.bg, 0, 0);
    // the timed climbs, as bands under the profile; then everyone on the road as dots
    for (const sg of game.segments) if (!sg.whole) { g.fillStyle = sg.state === "done" ? "rgba(143,224,168,.9)" : sg.state === "on" ? "#fff" : "rgba(255,255,255,.5)"; g.fillRect((sg.from / route.length) * w, h - 4, ((sg.to - sg.from) / route.length) * w, 4); }
    for (const o of others) { const ox = (o.s / route.length) * w; g.fillStyle = o.kind === "ghost" ? "#9fd3ff" : o.kind === "friend" ? "#ffd98a" : "rgba(255,255,255,.75)"; g.beginPath(); g.arc(ox, 24, 3, 0, 7); g.fill(); }
    const x = (rider.s / route.length) * w; g.fillStyle = "#fff"; g.fillRect(x - 1.5, 27, 3, h - 27); g.beginPath(); g.arc(Math.max(6, Math.min(w-6,x)), 28, 6, 0, 7); g.fill();
    if (++this.t % 6) return;
    this.ahead(rider, route); this.segment(game, rider, route); this.nearby(game, rider, others);
    $("#heart b").textContent = heart === heart ? Math.round(heart) : "–"; document.body.classList.toggle("sensor", sensor);
    const flag = $("#draft");
    flag.hidden = draft < (flag.hidden ? 0.08 : 0.05);
    if (!flag.hidden) flag.textContent = `Draft · ${Math.round(draft * 100)}% less drag`;
    const kmh = rider.v * 3.6, grade = here.grade * 100, left = (route.length - rider.s) / 1000, t = Math.floor(rider.moving), mm = String(Math.floor(t / 60)).padStart(2, "0"), ss = String(t % 60).padStart(2, "0");
    $("#speed b").textContent = kmh.toFixed(kmh < 10 ? 1 : 0); $("#cadence small").textContent = rider.foot ? "steps/min" : "rpm"; const pace = rider.pace ? (rider.v > 0.6 ? 1000 / rider.v : 0) : -1; $("#power small").textContent = pace < 0 ? "watts" : "min/km"; $("#power b").textContent = pace < 0 ? Math.round(rider.power) : pace ? `${Math.floor(pace / 60)}:${String(Math.floor(pace % 60)).padStart(2, "0")}` : "–"; if (pace >= 0) $("#power").style.removeProperty("--z"); else if (this.ftp) { const f = rider.power / this.ftp; $("#power").style.setProperty("--z", f < 0.56 ? "#b9c0c7" : f < 0.76 ? "#7db4e6" : f < 0.91 ? "#8fd694" : f < 1.06 ? "#f2d15c" : f < 1.21 ? "#f0994a" : "#ee6352"); } /* training zones by threshold power */ $("#cadence b").textContent = Math.round(rider.cadence);
    $("#grade b").textContent = (grade >= 0 ? "+" : "−") + Math.abs(grade).toFixed(Math.abs(grade) < 10 ? 1 : 0); $("#grade").style.setProperty("--c", shade(here.grade));
    $("#height b").textContent = Math.round(here.z || 0); $("#dist b").textContent = (rider.s / 1000).toFixed(2); $("#dist small").textContent = `km · ${left.toFixed(1)} to go`;
    $("#time b").textContent = `${mm}:${ss}`; $("#gear b").textContent = `${gear + 1}`; $("#gear small").textContent = `gear of ${gears}`;
    $("#target").textContent = sensor ? "" : rider.pace ? `${(rider.goal * 3.6).toFixed(1)} km/h target` : `${Math.round(rider.target)} W target`; $("#brake").hidden = !rider.holding && !rider.brake;
    $("#brake").textContent = rider.holding ? "Braking for the bend" : "Braking";
    const next = route.marks.find((m) => m.s > rider.s + 15 && m.name && ["saddle", "village", "hamlet", "viewpoint", "cafe", "pub"].includes(m.kind));
    $("#next").textContent = next ? `${next.name} in ${next.s - rider.s > 950 ? ((next.s - rider.s) / 1000).toFixed(1) + " km" : Math.round((next.s - rider.s) / 10) * 10 + " m"}` : "";
    $("#stall").hidden = !rider.stopped;
  }
  /** The next 700 m, close up: what the legs are about to meet. */
  ahead(rider, route) {
    const cv = (this.av ??= $("#ahead")), g = (this.ag ??= cv.getContext("2d")), w = cv.width, h = cv.height, back = 60, span = 760, n = route.ready; g.clearRect(0, 0, w, h); if (n < 40) return;
    const I = (m) => Math.max(0, Math.min(n - 1, Math.round(m / 0.5))), z0 = route.z[I(rider.s)]; let lo = z0, hi = z0;
    for (let x = 0; x < w; x += 4) { const z = route.z[I(rider.s - back + (x / w) * span)]; lo = Math.min(lo, z); hi = Math.max(hi, z); }
    const mid = (lo + hi) / 2, range = Math.max(hi - lo + 10, 56), y = (z) => h * 0.56 - ((z - mid) / range) * (h - 30);
    for (let x = 0; x < w; x += 2) {
      const m = rider.s - back + (x / w) * span; if (m < 0 || m > route.length) continue; const i = I(m), a = I(m - 10), b = I(m + 10), grade = b > a ? (route.z[b] - route.z[a]) / ((b - a) * 0.5) : 0;
      g.fillStyle = shade(grade); g.fillRect(x, y(route.z[i]), 2, h - y(route.z[i]));
    }
    fade(g,w,h);
    const x = (back / span) * w; g.fillStyle = "#fff"; g.beginPath(); g.arc(x, y(z0) - 7, 5, 0, 7); g.fill(); g.fillRect(x - 1, y(z0) - 4, 2, h);
    const end = I(rider.s + span - back), rise = route.z[end] - z0;
    $("#rise").textContent = `${rise >= 0 ? "+" : "−"}${Math.abs(rise).toFixed(0)} m · next ${Math.min(700, Math.round(route.length - rider.s))} m`;
  }
  /** The climb being timed: how far up, the clock, and the gap to your best. */
  segment(game, rider, route) {
    const a = game.active, box = $("#seg"); box.hidden = !a; if (!a) return;
    const f = Math.min(1, Math.max(0, (rider.s - a.from) / (a.to - a.from))), t = game.t - a.t0, i = Math.min(route.n - 1, Math.round(a.to / 0.5)), up = Math.max(0, route.z[i] - (route.at(rider.s, this.tmp ??= {}).z || 0));
    $("#seg-name").textContent = a.whole ? "The whole road" : a.lap ? `${a.name}, lap ${a.lap} of ${a.laps}` : a.name; $("#seg-time").textContent = clock(t); $("#seg-fill").style.width = f * 100 + "%";
    $("#seg-left").textContent = a.whole ? `${((a.to - rider.s) / 1000).toFixed(1)} km to the end` : `${a.to - rider.s > 950 ? ((a.to - rider.s) / 1000).toFixed(1) + " km" : Math.round((a.to - rider.s) / 10) * 10 + " m"} and ${Math.round(up)} m up to the top`;
    const gh = game.ghost, gap = $("#seg-gap"), mark = $("#seg-ghost"); mark.hidden = !gh.on; if (gh.on) mark.style.left = Math.min(100, ((gh.s - a.from) / (a.to - a.from)) * 100) + "%";
    if (gh.has) { const d = gh.gap; gap.textContent = Math.abs(d) < 0.5 ? "level with your best" : `${clock(Math.abs(d))} ${d < 0 ? "ahead of" : "behind"} your best`; gap.className = d < -0.5 ? "ahead" : d > 0.5 ? "behind" : ""; }
    else { gap.textContent = a.pb ? `best ${clock(a.pb.time)}` : "first time up"; gap.className = ""; }
  }
  /** Who is up the road and who is behind. */
  nearby(game, rider, others) {
    const rows = others.filter((o) => Math.abs(o.s - rider.s) < 1500).map((o) => ({ ...o, gap: o.s - rider.s })).sort((p, q) => q.gap - p.gap), near = [];
    const before = rows.filter((r) => r.gap > 0).slice(-3), after = rows.filter((r) => r.gap <= 0).slice(0, 3);
    const li = (r) => `<li class="${r.kind}"><b>${r.name.replace(/[<>&]/g, "")}</b><span>${r.gap > 0 ? "+" : "−"}${Math.abs(r.gap) < 995 ? Math.round(Math.abs(r.gap)) + " m" : (Math.abs(r.gap) / 1000).toFixed(1) + " km"}</span></li>`;
    for (const r of before) near.push(li(r)); if (rows.length) near.push(`<li class="me"><b>You</b><span>${rider.pace ? (rider.v * 3.6).toFixed(1) + " km/h" : Math.round(rider.power) + " W"}</span></li>`); for (const r of after) near.push(li(r));
    const html = near.join(""); if (html !== this.nearHtml) $("#nearby").innerHTML = this.nearHtml = html;
  }
}

/** Menu profile in metres by kilometres. Keep the selected starting point visible
 * even when a multi-lap race has hundreds of thousands of samples. */
export function elevation(canvas, route, start) {
  const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const x = (s) => 8 + (w-16) * s / route.length;
  const y = (z) => h-48 - (h-77) * (z-route.low) / Math.max(12, route.high-route.low);
  const at = (s) => route.z[Math.round(s / route.length * (route.n-1))];
  const base = h-40;
  ctx.strokeStyle = "#ffffff24"; ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) {
    const v = base - i*(base-28)/3;
    ctx.beginPath(); ctx.moveTo(8,v); ctx.lineTo(w-8,v); ctx.stroke();
  }
  const ridge = new Path2D();
  for (let i = 0; i <= w; i++) {
    const s = route.length * (i / w);
    ridge.lineTo(x(s),y(at(s)));
  }
  const fill = new Path2D(ridge);
  fill.lineTo(w-8,base); fill.lineTo(8,base); fill.closePath();
  const colour = ctx.createLinearGradient(0,20,0,base);
  colour.addColorStop(0,"#ffcb4d90"); colour.addColorStop(1,"#ffbc3710");
  ctx.fillStyle = colour; ctx.fill(fill);
  ctx.strokeStyle = "#ffca46"; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.stroke(ridge);
  ctx.font = "500 22px system-ui"; ctx.fillStyle = "#bdc8ce";
  for (let i = 0; i <= 4; i++) {
    const s = route.length*i/4;
    ctx.textAlign = !i ? "left" : i === 4 ? "right" : "center";
    ctx.fillText(i ? (s/1000).toFixed(route.length < 30000 ? 1 : 0)+" km" : "0", x(s), h-7);
  }
  const marker = (s, c) => {
    ctx.beginPath(); ctx.arc(x(s), y(at(s)), 6, 0, Math.PI*2);
    ctx.fillStyle = c; ctx.fill(); ctx.strokeStyle = "#162128"; ctx.lineWidth = 2; ctx.stroke();
  };
  marker(start, "#fff"); marker(route.length, "#ffca46");
  canvas.setAttribute("aria-label", `Elevation from ${Math.round(route.low)} to ${Math.round(route.high)} metres. Starting at ${(start/1000).toFixed(1)} km.`);
}
