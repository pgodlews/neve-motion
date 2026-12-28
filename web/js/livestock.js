// Flocks and herds are local scenery. Keep animal motion independent of rider physics.
import * as T from "../vendor/three.module.min.js";
import { grazingAt, openFell, herdType, CATTLE, SHEEP } from "./grazing.js";

const hash = (a, b, c = 0) => { let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Join simple shapes into one, each with its own colour, so a whole flock is a single draw. */
function merge(parts) {
  const pos = [], nor = [], col = [], idx = []; const v = new T.Vector3(), n3 = new T.Matrix3();
  for (const [geo, mat, colour] of parts) {
    const base = pos.length / 3, c = new T.Color(colour), p = geo.attributes.position, nn = geo.attributes.normal; n3.getNormalMatrix(mat);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(mat); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(nn, i).applyMatrix3(n3).normalize(); nor.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
    const ix = geo.index; for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
  }
  const g = new T.BufferGeometry(); g.setIndex(idx); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setAttribute("color", new T.Float32BufferAttribute(col, 3)); return g;
}
const at = (x, y, z, sx = 1, sy = sx, sz = sx, rx = 0) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, 0, 0)), new T.Vector3(sx, sy, sz));
/** A Herdwick: grey fleece, white face and legs. Forward is -Z, feet at y = 0. `down` puts the head to the grass. */
function sheep(down) {
  const ball = new T.SphereGeometry(1, 10, 8), leg = new T.CylinderGeometry(1, 0.8, 1, 6), wool = "#a39e92", face = "#e6e2d8", parts = [[ball, at(0, 0.5, 0, 0.27, 0.25, 0.44), wool], [ball, at(0, 0.56, 0.05, 0.25, 0.22, 0.36), "#aea99d"]];
  const hy = down ? 0.2 : 0.66, hz = down ? -0.52 : -0.48; parts.push([ball, at(0, hy, hz, 0.1, 0.105, 0.15, down ? -0.9 : -0.25), face], [leg, at(0, (0.5 + hy) / 2 + 0.03, (hz - 0.3) / 2, 0.085, Math.hypot(hy - 0.5, hz + 0.3) + 0.1, 0.085, Math.atan2(-(hz + 0.3), hy - 0.5) + Math.PI), wool]);
  for (const side of [-1,1]) {
    parts.push([ball,at(side*.12,hy+.05,hz+.05,.082,.031,.041),face],
               [ball,at(side*.085,hy+(down ? -.013 : .025),hz-.06,.014,.015,.014),"#24211c"]);
  }
  parts.push([ball,at(0,hy-(down ? .12 : .044),hz-(down ? .094 : .145),.054,.038,.042),"#584b43"],
             [ball,at(0,.52,.418,.072,.103,.064),face]);
  for (const x of [-0.13, 0.13]) for (const z of [-0.27, 0.26]) parts.push([leg, at(x, 0.15, z, 0.035, 0.32, 0.035), face]);
  return merge(parts);
}

// Stocky cattle with a chestnut coat, pale face, dark muzzle and socks.
function cow(down) {
  const ball = new T.SphereGeometry(1,12,9), leg = new T.CylinderGeometry(1,.8,1,8);
  const hide="#79412a", white="#e4dac4", hoof="#312621";
  const parts = [[ball,at(0,1,0,.43,.49,1.09),hide],
    [ball,at(0,1.02,.63,.44,.47,.49),hide],
    [ball,at(0,.74,1.05,.037,.51,.048),hide],
    [ball,at(0,.30,1.05,.055,.14,.06),hoof]];
  const y = down ? .46 : 1.29, z = down ? -1.30 : -1.33;
  parts.push([ball,at(0,(1.06+y)/2,-.94,.29,.32,.63,down ? -.72 : .28),hide],
    [ball,at(0,y,z,.218,.255,.355,down ? -1.04 : -.55),white],
    [ball,at(0,y-(down ? .273 : .17),z-(down ? .15 : .27),.163,.11,.133),"#473936"]);
  for (const side of [-1,1]) {
    parts.push([ball,at(side*.235,y+.14,z+.05,.154,.062,.072),hide],
               [ball,at(side*.202,y+.045,z-.054,.024,.026,.024),hoof]);
    for (const end of [-.64,.68]) {
      const x = side*.255;
      parts.push([ball,at(x,.79,end,.148,.41,.212),hide],
                 [leg,at(x,.49,end,.081,.51,.08),hide],
                 [leg,at(x,.18,end,.063,.24,.061),white],
                 [ball,at(x,.064,end-.024,.083,.075,.1),hoof]);
    }
  }
  return merge(parts);
}

const limit = 48;
export class Livestock {
  constructor(terrain,scene,route) {
    Object.assign(this,{terrain,scene,route});
    this.material = new T.MeshLambertMaterial({vertexColors:true});
    this.meshes = [sheep(true),sheep(false),cow(true),cow(false)].map(g=>{
      const m = new T.InstancedMesh(g,this.material,limit);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      scene.add(m);
      return m;
    });
    this.transform = new T.Object3D();
    this.tint = new T.Color();
    this.reset();
  }
  reset() { this.herd = new Map(); this.cell = ""; this.time = 0; }
  dispose() {
    for (const mesh of this.meshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
  }
  populate(E,N,open) {
    const t=this.terrain, r=this.route, step=14, ci=Math.floor(E/step), cj=Math.floor(N/step);
    const key=[ci,cj,t.version,open].join("/");
    if (key===this.cell) return;
    this.cell=key;
    const keep=new Map();
    for (let j=cj-5; j<=cj+5; j++) for (let i=ci-5; i<=ci+5; i++) {
      const k=i+":"+j, a=Math.floor(i/7), b=Math.floor(j/7);
      const e=(i+.15+.7*hash(i,j,1))*step, n=(j+.15+.7*hash(i,j,2))*step;
      const evidence=grazingAt(t.tiles,e,n,open);
      if (!evidence || r.dist(e,n)<r.half+1.3) continue;
      const y=t.fine(e,n), dx=t.fine(e+1.5,n), dy=t.fine(e,n+1.5);
      if (![y,dx,dy].every(Number.isFinite)) continue;
      const slope=Math.hypot(dx-y,dy-y)/1.5;
      const kind=herdType(evidence,open,y,slope,t.month,hash(a,b,19));
      if (!kind) continue;
      const cluster=hash(a,b,11)>.42;
      const density=kind===CATTLE ? .105 : open ? (cluster ? .36 : .12) : (cluster ? .23 : .065);
      if (hash(i,j,5)>density) continue;
      const old=this.herd.get(k);
      if (old?.kind===kind && grazingAt(t.tiles,old.e,old.n,open)) keep.set(k,old);
      else keep.set(k,{e,n,y,kind,evidence,yaw:hash(i,j,3)*6.283,phase:hash(i,j,4)*14,
        size:.85+.3*hash(i,j,6), tint:.68+.45*hash(i,j,8),run:0,hop:0});
    }
    this.herd=keep;
  }
  update(E,N,s,dt) {
    const r=this.route,t=this.terrain,open=openFell(r.doc.openSheep,s);
    this.time+=dt;
    this.populate(E,N,open);
    const counts=[0,0,0,0];
    let nearest=Infinity;
    for (const a of this.herd.values()) {
      const d=Math.hypot(a.e-E,a.n-N);
      if (a.kind===SHEEP) {
        nearest=Math.min(nearest,d);
        if (d<9 && a.run<=0 && r.dist(a.e,a.n)<r.half+9) {
          const k=r.hit, side=Math.sign((a.e-r.E[k])*-r.hy[k]+(a.n-r.N[k])*r.hx[k])||1;
          a.run=1.6+hash(a.e,a.n,9);
          a.vx=-r.hy[k]*side*3.2;
          a.vy=r.hx[k]*side*3.2;
        }
        a.hop=0;
        if (a.run>0) {
          a.run-=dt;
          const e=a.e+a.vx*dt,n=a.n+a.vy*dt,y=t.fine(e,n),field=grazingAt(t.tiles,e,n,open);
          if (field && field!==CATTLE && Number.isFinite(y) && Math.abs(y-a.y)<.6 && r.dist(e,n)>r.half+1) {
            Object.assign(a,{e,n,y,yaw:Math.atan2(-a.vx,a.vy),hop:Math.abs(Math.sin(a.run*11))*.07});
          } else a.run=0;
        }
      }
      const alert=d<9 || a.run>0 || (this.time+a.phase)%14<3;
      const pose=(a.kind===CATTLE ? 2 : 0)+(alert ? 1 : 0), i=counts[pose]++;
      if (i>=limit) continue;
      const obj=this.transform, mesh=this.meshes[pose];
      obj.position.set(a.e-t.E0,a.y+a.hop,t.N0-a.n);
      obj.rotation.y=a.yaw;
      obj.scale.setScalar(a.size);
      obj.updateMatrix();
      mesh.setMatrixAt(i,obj.matrix);
      mesh.setColorAt(i,this.tint.setScalar(a.tint));
    }
    this.meshes.forEach((m,i)=>{
      m.count=Math.min(limit,counts[i]);
      if (!m.count) return;
      m.instanceMatrix.needsUpdate=true;
      m.instanceColor.needsUpdate=true;
    });
    return Math.max(0,1-nearest/70);
  }
}
