// Things beside and on the road: summit signs, steep-hill warnings, lines painted across the tarmac where a
// timed climb starts and ends, cattle grids, kilometre stones, post-and-wire fences, and sheep.
import * as T from "../vendor/three.module.min.js";
import { Livestock } from "./livestock.js";
import { STEP } from "./route.js";

const lam = (color, more) => new T.MeshLambertMaterial({ color, ...more });
const M = { post: lam("#8b8d8e"), wood: lam("#6b5a45"), steel: lam("#5d6266"), pit: lam("#0b0b0c"), stone: lam("#b9b6ac"), back: lam("#7d8082") };
const hash = (a, b, c = 0) => { let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

function canvas(w, h, draw) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; }
function fit(g, text, w, size, weight = 700) { do { g.font = `${weight} ${size}px system-ui, "Helvetica Neue", Arial, sans-serif`; size -= 2; } while (g.measureText(text).width > w && size > 12); }

/** A white board with a black border and two lines of text, on two posts: the kind that stands at the top of a pass. */
function board(title, sub) {
  const tex = canvas(640, 300, (g, w, h) => {
    g.fillStyle = "#f3f2ee"; g.fillRect(0, 0, w, h); g.strokeStyle = "#15171a"; g.lineWidth = 14; g.strokeRect(13, 13, w - 26, h - 26); g.fillStyle = "#15171a"; g.textAlign = "center"; g.textBaseline = "middle";
    fit(g, title, w - 80, 96); g.fillText(title, w / 2, sub ? 118 : 150); if (sub) { fit(g, sub, w - 80, 78, 600); g.fillText(sub, w / 2, 214); }
  });
  const grp = new T.Group(), W = 1.5, H = 0.7, face = new T.Mesh(new T.PlaneGeometry(W, H), lam("#ffffff", { map: tex })), back = new T.Mesh(new T.PlaneGeometry(W, H), M.back);
  face.position.set(0, 1.75, 0.035); back.position.set(0, 1.75, 0.025); back.rotation.y = Math.PI; grp.add(face, back);
  for (const x of [-0.55, 0.55]) { const p = new T.Mesh(new T.CylinderGeometry(0.035, 0.035, 2.9, 8), M.post); p.position.set(x, 0.75, 0); grp.add(p); }
  return grp;
}
/** The red warning triangle with a wedge and the gradient, on one post. */
function warning(percent) {
  const draw = (plain) => (g, w, h) => {
    const tri = (m) => { g.beginPath(); g.moveTo(w / 2, m); g.lineTo(w - m * 0.9, h - m * 0.62); g.lineTo(m * 0.9, h - m * 0.62); g.closePath(); };
    g.lineJoin = "round"; tri(18); g.fillStyle = plain ? "#7d8082" : "#c8102e"; g.lineWidth = 26; g.strokeStyle = g.fillStyle; g.stroke(); g.fill(); if (plain) return;
    tri(64); g.fillStyle = "#f6f5f1"; g.fill();
    g.fillStyle = "#15171a"; g.beginPath(); g.moveTo(150, 318); g.lineTo(362, 318); g.lineTo(362, 236); g.closePath(); g.fill();       // the wedge
    g.textAlign = "center"; fit(g, percent + "%", 146, 76); g.fillText(percent + "%", w / 2 - 6, 218);
  };
  const grp = new T.Group(), S = 0.95, geo = new T.PlaneGeometry(S, S * 0.88);
  const face = new T.Mesh(geo, lam("#ffffff", { map: canvas(512, 450, draw(false)), alphaTest: 0.5 })), back = new T.Mesh(geo, lam("#ffffff", { map: canvas(128, 112, draw(true)), alphaTest: 0.5 }));
  face.position.set(0, 2.05, 0.03); back.position.set(0, 2.05, 0.02); back.rotation.y = Math.PI; const p = new T.Mesh(new T.CylinderGeometry(0.038, 0.038, 3.1, 8), M.post); p.position.set(0,0.95,-.035); grp.add(face, back, p); return grp;
}
/** Paint across the road, as riders' friends leave it: a line and a name at the foot of a climb, a chequered band at the top. */
function paint(width, text, chequered) {
  const L = chequered ? 1.2 : 3.4, tex = canvas(512, Math.round((512 * L) / width), (g, w, h) => {
    g.clearRect(0, 0, w, h);
    if (chequered) { const n = 14, s = w / n; for (let j = 0; j < Math.ceil(h / s); j++) for (let i = 0; i < n; i++) { g.fillStyle = (i + j) % 2 ? "rgba(238,236,228,.95)" : "rgba(18,18,20,.9)"; g.fillRect(i * s, j * s, s + 1, s + 1); } return; }
    g.fillStyle = "rgba(240,238,230,.92)"; g.fillRect(0, h - 56, w, 34); g.textAlign = "center"; g.textBaseline = "alphabetic"; fit(g, text, w - 60, 120, 800); g.fillText(text, w / 2, h - 110);
    // worn by tyres: rub some of it away
    g.globalCompositeOperation = "destination-out"; for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${0.25 + 0.5 * hash(i, 7)})`; g.fillRect(hash(i, 1) * w, hash(i, 2) * h, 2 + hash(i, 3) * 26, 2 + hash(i, 4) * 5); }
  });
  const geo = new T.PlaneGeometry(width, L); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, -L / 2);
  return new T.Mesh(geo, lam("#ffffff", { map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
}
function grid(width) {
  const grp = new T.Group(), pit = new T.Mesh(new T.PlaneGeometry(width + 0.5, 2.3).rotateX(-Math.PI / 2), M.pit); pit.position.y = 0.012; pit.material.polygonOffset = true; pit.material.polygonOffsetFactor = -3; pit.material.polygonOffsetUnits = -6; grp.add(pit);
  const bar = new T.BoxGeometry(width + 0.5, 0.05, 0.07); for (let i = 0; i < 12; i++) { const b = new T.Mesh(bar, M.steel); b.position.set(0, 0.035, -1.05 + i * 0.19); grp.add(b); }
  for (const x of [-1, 1]) for (const z of [-1.2, 1.2]) { const p = new T.Mesh(new T.BoxGeometry(0.14, 1.25, 0.14), M.wood); p.position.set(x * (width / 2 + 0.45), 0.6, z); grp.add(p); }
  return grp;
}
function stone(text) {
  const tex = canvas(128, 160, (g, w, h) => { g.fillStyle = "#c9c6bb"; g.fillRect(0, 0, w, h); g.fillStyle = "#1c1d1f"; g.textAlign = "center"; fit(g, text, 110, 64); g.fillText(text, w / 2, 84); g.font = "600 30px system-ui, sans-serif"; g.fillText("km", w / 2, 122); });
  const m = new T.Mesh(new T.BoxGeometry(0.34, 0.62, 0.16), [M.stone, M.stone, M.stone, M.stone, lam("#ffffff", { map: tex }), M.stone]); m.geometry.translate(0, 0.2, 0); return m;
}

export class Props {
  constructor(terrain, scene, route) {
    Object.assign(this, { t: terrain, scene, route, E0: 0, N0: 0, sheepNear: 0, built: false, items: [] });
    this.root = new T.Group(); scene.add(this.root); this.refE = route.E[0]; this.refN = route.N[0];
    this.animals = new Livestock(terrain,scene,route);
    this.fences = (route.doc.barriers ?? []).filter((b) => b.kind === "fence").map((b) => { const p = b.pts.map(([lon, lat]) => route.project(lat, lon)); return { p, box: [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))] }; });
    this.postGeo = new T.BoxGeometry(0.1, 1.3, 0.1); this.postGeo.translate(0, 0.45, 0);
    // how near the road runs to water, every 10 m, for the sound of it
    const cells = new Map(), put = (E, N) => { const k = Math.floor(E / 40) + ":" + Math.floor(N / 40); let c = cells.get(k); if (!c) cells.set(k, (c = [])); c.push(E, N); };
    for (const w of route.doc.water ?? []) { const p = (w.pts ?? []).map(([lon, lat]) => route.project(lat, lon)); for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]), n = Math.max(1, Math.ceil(l / 8)); for (let j = 0; j <= n; j++) put(p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * j) / n, p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * j) / n); } }
    const every = Math.round(10 / STEP); this.wet = new Float32Array(Math.ceil(route.n / every));
    for (let k = 0; k < this.wet.length; k++) { const E = route.E[k * every], N = route.N[k * every], ci = Math.floor(E / 40), cj = Math.floor(N / 40); let best = 1e9; for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) { const c = cells.get(i + ":" + j); if (c) for (let m = 0; m < c.length; m += 2) best = Math.min(best, (c[m] - E) ** 2 + (c[m + 1] - N) ** 2); } this.wet[k] = Math.sqrt(best); }
  }
  /** 0 far from water, 1 right beside a stream. */
  water(s) { const d = this.wet[Math.min(this.wet.length - 1, Math.round(s / 10))] ?? 1e9; return Math.max(0, 1 - d / 45); }
  origin(E0, N0) { this.E0 = E0; this.N0 = N0; this.root.position.set(this.refE - E0, 0, N0 - this.refN); this.root.updateMatrixWorld(true); this.animals.reset(); }
  dispose() { this.scene.remove(this.root); this.animals.dispose(); this.root.traverse((o) => { o.geometry?.dispose(); for (const m of [].concat(o.material ?? [])) { m.map?.dispose(); } }); }

  /** Stand one thing on or beside the road at distance `s`, `off` metres to the left of its middle, facing whoever rides up. */
  place(obj, s, off, { flat = false, hideFar = false, turn = 0 } = {}) {
    const r = this.route.at(s, {}), E = r.E - r.hy * off, N = r.N + r.hx * off;
    obj.position.set(E - this.refE, r.z, this.refN - N); obj.rotation.set(0, 0, 0); obj.rotateY(Math.atan2(-r.hx, r.hy) + turn); if (flat) obj.rotateX(Math.atan(r.grade));
    if (!flat) obj.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
    obj.userData = { s, E, N, seated: flat || Math.abs(off) <= this.route.half, hideFar }; this.root.add(obj); this.items.push(obj); return obj;
  }
  /** The road's heights and its climbs are known: put up the signs and the paint. */
  ready(segments) {
    if (this.built || this.route.ready < this.route.n) return; this.built = true; const r = this.route, W = r.half * 2, side = r.trafficSide * (r.half + 1.5), ride = r.kind !== "hike";
    for (const g of segments) if (!g.whole) {
      const top = r.marks.filter((m) => m.name && ["saddle", "peak"].includes(m.kind) && Math.abs(m.s - g.to) < 400)[0], z = r.z[Math.min(r.n - 1, Math.round(g.to / STEP))];
      const title = (top?.name ?? g.name.replace(/^The climb to /, "").replace(/,.*$/, "")).toUpperCase();
      this.place(board(title, `${Math.round(z)} m`), g.to + 4, side + r.trafficSide*0.6);
      if (ride) { this.place(paint(W, title, false), g.from, 0, { flat: true, hideFar: true }); this.place(paint(W, "", true), g.to, 0, { flat: true, hideFar: true }); if (g.steep >= 0.1) this.place(warning(Math.round((g.steep * 100) / 1) ), Math.max(2, g.from - 45), side); }
    }
    // a two-lane road has a broken white line down the middle: 2 m marks, 4 m gaps, in stretches of 120 m so that the
    // far ones, where the coarse ground would not sit under them, can be left undrawn
    if (ride && r.half > 2.55) {
      const mat = lam("#cfcfc9", { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }), o = {};
      for (let s0 = 0; s0 < r.length; s0 += 120) {
        const pos = [], idx = [];
        for (let s = s0; s < Math.min(r.length - 3, s0 + 120); s += 6) { const b = pos.length / 3; for (const d of [0, 2]) { r.at(s + d, o); for (const w of [-0.06, 0.06]) pos.push(o.E - o.hy * w - this.refE, o.z + 0.025, this.refN - (o.N + o.hx * w)); } idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
        if (!idx.length) continue; const g = new T.BufferGeometry(); g.setIndex(idx); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
        const m = new T.Mesh(g, mat); m.material.side = T.DoubleSide; m.userData = { s: s0 + 60, seated: true, hideFar: true, reach: 200 }; this.root.add(m); this.items.push(m);
      }
    }
    if (ride) for (const m of r.marks) if (m.kind === "cattle_grid") this.place(grid(W), m.s, 0, { flat: true, hideFar: true });
    for (let km = 1; km * 1000 < r.length - 200; km++) this.place(stone(String(km)), km * 1000, side - r.trafficSide*0.4, { turn: -0.5 });
  }
  /** Post-and-wire fences of one kilometre tile, standing on its ground. */
  build(tile) {
    if (!this.fences.length || !tile.fine) return; const f = tile.fine, lo = tile.fineLo, clear = this.route.half + 0.8, posts = [], wire = [], idx = [];
    const ground = (x, z) => { const i = Math.min(999, Math.max(0, Math.floor(x))), j = Math.min(999, Math.max(0, Math.floor(z))), a = x - i, b = z - j, k = j * 1001 + i; return lo + ((f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + 1001] * (1 - a) + f[k + 1002] * a) * b) / 100; };
    for (const { p, box } of this.fences) {
      if (box[2] < tile.e || box[0] > tile.e + 1000 || box[3] < tile.n || box[1] > tile.n + 1000) continue; let prev = null;
      for (let s = 1; s < p.length; s++) {
        const [e0, n0] = p[s - 1], [e1, n1] = p[s], len = Math.hypot(e1 - e0, n1 - n0); if (len < 0.3) continue; const steps = Math.max(1, Math.round(len / 2.8));
        for (let q = s === 1 ? 0 : 1; q <= steps; q++) {
          const E = e0 + ((e1 - e0) * q) / steps, N = n0 + ((n1 - n0) * q) / steps, x = E - tile.e, z = tile.n + 1000 - N;
          if (x < 0 || z < 0 || x >= 1000 || z >= 1000 || this.route.dist(E, N) < clear) { prev = null; continue; }
          const y = ground(x, z), here = [x, y, z]; posts.push(here);
          if (prev) for (const h of [0.55, 0.85, 1.06]) { const b = wire.length / 3; wire.push(prev[0], prev[1] + h, prev[2], here[0], here[1] + h, here[2], here[0], here[1] + h + 0.022, here[2], prev[0], prev[1] + h + 0.022, prev[2]); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
          prev = here;
        }
      }
    }
    if (!posts.length) return;
    const pm = new T.InstancedMesh(this.postGeo, M.wood, posts.length), m4 = new T.Matrix4(); posts.forEach((p, i) => { m4.makeRotationY(hash(i, 3) * 3).setPosition(p[0], p[1], p[2]); pm.setMatrixAt(i, m4); });
    const wg = new T.BufferGeometry(); wg.setIndex(idx); wg.setAttribute("position", new T.Float32BufferAttribute(wire, 3)); wg.computeVertexNormals(); const wm = new T.Mesh(wg, lam("#3d4042", { side: T.DoubleSide }));
    for (const m of [pm, wm]) { m.castShadow = m.receiveShadow = true; m.position.set(tile.x, 0, tile.z); m.frustumCulled = false; m.updateMatrixWorld(); this.scene.add(m); (tile.extra ??= []).push(m); }
  }
  /** Each frame: seat signs on the surveyed ground as it arrives, hide road paint that is too far to sit right, and mind the sheep. */
  update(E, N, s, dt) {
    for (const o of this.items) { const u = o.userData, d = Math.abs(u.s - s); if (u.hideFar) o.visible = d < (u.reach ?? 150); if (!u.seated && d < 600) { const h = this.t.fine(u.E, u.N); if (h !== null && h === h) { o.position.y = h; u.seated = true; } } }
    this.sheepNear = this.animals.update(E,N,s,dt);
  }
}
