// Regional packs use a local, north-up metric grid. A fixed scale per axis
// keeps the road, the raster and the OSM features in exactly the same frame.
export function regionalGrid({ lat, lon, dx, dy }) {
  if (![lat,lon,dx,dy].every(Number.isFinite) || dx <= 0 || dy <= 0) throw Error("Invalid regional grid");
  return {
    project: (y,x) => [320000+(x-lon)*dx, 512000+(y-lat)*dy],
    toWGS: (e,n) => [lat+(n-512000)/dy, lon+(e-320000)/dx],
  };
}

// Signed centimetres, north row first. Clamp only the fringe of a landscape
// tile that straddles the edge of the pack. Never clamp a route onto the edge.
export function groundAt({ spec, heights }, e, n, strict = false) {
  const { west,north,step,width,height } = spec;
  const x = (e-west)/step, y = (north-n)/step;
  if (strict && (x<0 || y<0 || x>width-1 || y>height-1)) throw Error("Route outside regional terrain");
  const i = Math.max(0,Math.min(width-2,Math.floor(x))), j = Math.max(0,Math.min(height-2,Math.floor(y)));
  const u = Math.max(0,Math.min(1,x-i)), v = Math.max(0,Math.min(1,y-j)), k = j*width+i;
  return ((1-v)*((1-u)*heights[k]+u*heights[k+1]) + v*((1-u)*heights[k+width]+u*heights[k+width+1]))/100;
}

export function survey(route, data) {
  const { spec,heights } = data;
  if (spec.width*spec.height !== heights.length || spec.width<2 || spec.height<2 || !(spec.step>0)) {
    throw Error("Invalid regional elevation raster");
  }
  const profile = route.doc.profile; // optional [metres along road, metres above sea level]
  const out = new Float32Array(route.n);
  let j = 0;
  for (let i=0; i<route.n; i++) {
    out[i] = groundAt(data,route.E[i],route.N[i],true);
    if (profile) {
      const s = i/(route.n-1)*profile.at(-1)[0];
      while (j+2 < profile.length && profile[j+1][0]<s) j++;
      const [a,x] = profile[j], [b,y] = profile[j+1];
      out[i] = x+(s-a)/(b-a)*(y-x);
    }
    if (!Number.isFinite(out[i])) throw Error("Missing regional route elevation");
  }
  // A surface model can jump from tarmac to a roof or canopy over one cell.
  // Two centred moving averages temper those jumps. Keep a supplied edge
  // profile intact. Endpoints extend with the average slope over one cell.
  if (!profile && spec.step >= 10) {
    const r = Math.min(out.length-1,Math.round(spec.step*(out.length-1)/route.length));
    const last = out.length-1;
    for (let pass=0;pass<2;pass++) {
      const z = out.slice();
      const get = i => i<0 ? z[0]+i*(z[r]-z[0])/r :
        i>last ? z[last]+(i-last)*(z[last]-z[last-r])/r : z[i];
      let sum = 0;
      for (let i=-r;i<=r;i++) sum+=get(i);
      for (let i=0;i<=last;i++) {
        out[i] = sum/(2*r+1);
        sum += get(i+r+1)-get(i-r);
      }
    }
  }
  route.heights(0,out);
  route.terrain = data;
}

export async function readRegion(id) {
  if (!/^region-[a-z0-9-]{1,56}$/.test(id)) throw Error("Invalid region ID");
  const get = async path => {
    const r = await fetch(new URL(`../regions/${id}/${path}`, import.meta.url));
    if (!r.ok) throw Error(`${id}/${path}: HTTP ${r.status}`);
    return path.endsWith(".json") ? r.json() : r.arrayBuffer();
  };
  const [doc,bytes,features] = await Promise.all(["route.json","ground.bin","osm.json"].map(get));
  if (doc.id !== id || !doc.terrain) throw Error("Region metadata mismatch");
  return { doc, data:{ spec:doc.terrain, heights:new Int32Array(bytes), features } };
}

// Expose OSM ways through the same drawing interface as the UK vector tiles.
export function localFeatures(data,e,n,size,margin,level) {
  const layers = {};
  for (const [layer,properties,type,box,line] of data.features) {
    if (level && layer==="buildings") continue;
    if (box[2]<e-margin || box[0]>e+size+margin || box[3]<n-size-margin || box[1]>n+margin) continue;
    const items = layers[layer] ??= [];
    items.push({ properties,type,loadGeometry:()=>[line] });
  }
  for (const l of Object.values(layers)) l.feature = i => l[i];
  return [{ t:{layers}, map:(x,y)=>[x,y] }];
}
