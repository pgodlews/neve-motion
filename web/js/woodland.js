// 10 km British grid squares, 500 rows from north to south. Independent
// gzip streams let a worker read just one square for a group of nearby rides.
const path = "woodland.bin";
let index;
const cells = new Map();
export async function forestSquare(io,e,n) {
  const k = Math.floor(e/10000)+70*Math.floor(n/10000);
  if (!cells.has(k)) {
    cells.set(k,(async () => {
      index ??= io.range(path,0,4*(70*130+1)).then(r=>new Uint32Array(r.bytes.buffer));
      const offsets = await index;
      if (offsets[k+1] === offsets[k]) return null;
      const { bytes } = await io.range(path,offsets[k],offsets[k+1]);
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      const data = new Uint8Array(await new Response(stream).arrayBuffer());
      if (data.length !== 500*500) throw Error("Invalid woodland square");
      return data;
    })().catch(error => { console.warn("Woodland map unavailable",error); return null; }));
    if (cells.size>12) cells.delete(cells.keys().next().value);
  }
  return cells.get(k);
}

export function forestType(square,e,n) {
  if (!square) return 0;
  const x = Math.floor((e%10000)/20), y = 499-Math.floor((n%10000)/20);
  return square[y*500+x];
}

// A stand classification, not a species census. Mixed stands and unclassified
// crowns get deterministic variation. Height comes independently from LiDAR.
export function form(type,height,seed) {
  if (height < 3.5) return seed < .55 ? 4 : 5;
  if (type===2 || (type===3 && seed<.25) || (type===4 && seed<.75)) return 2;
  if (type===5 || type===6) return 3;
  if (type===7) return 1;
  return seed < .25 ? 1 : seed < .4 ? 3 : 0;
}

// Shared by both distances, the close leaves and the shadow pass.
export const CROWN = /* glsl */ `
in float aForm;
void crown(inout vec3 p, inout float low, float h){
  if(aForm==1.) { p.xz*=.69; low=h*.3; }
  if(aForm==2.) {
    float t=clamp(p.y*.5+.5,0.,1.);
    low=h*.09;
    p.xz*=max(.02,1.09-1.13*t)*(.93+.15*sin(36.*t));
    p.y=clamp(p.y*1.08,-1.,1.);
  }
  if(aForm==3.) { p.xz*=1.18; low=h*.12; }
  if(aForm==4.) { p.xz*=vec2(1.35,.84); p.y*=.82; }
  if(aForm==5.) { p.xz*=.84; p.y+=.1*sin(p.x*8.); }
}
vec3 foliage(vec3 colour){
  if(aForm==2.) return vec3(.031,.085,.046);
  if(aForm==1.) return colour*vec3(.91,1.04,1.14);
  if(aForm==3.) return colour*vec3(.91,.86,.76);
  if(aForm==4.) return colour*vec3(.86,.92,.88);
  if(aForm==5.) return mix(colour,vec3(.098,.116,.026),.54);
  return colour;
}
`;
