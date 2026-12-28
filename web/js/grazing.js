// Per 4 m square on a near tile. Zero includes unknown and unsuitable land.
// The animal locations and counts are always illustrative.
export const ROUGH = 1, GRASS = 2, PASTURE = 3, SHEEP = 4, CATTLE = 5;

export function fieldEvidence(field,kind) {
  if (field?.animal) {
    const types = field.animal.toLowerCase().split(";").map(v => v.trim());
    if (types.includes("sheep")) return SHEEP;
    return types.some(v => ["cow","cows","cattle","bullock"].includes(v)) ? CATTLE : 0;
  }
  if (kind==="grassland" || kind==="heath") return ROUGH;
  if (field?.meadow==="pasture") return PASTURE;
  return field?.use==="meadow" && !field.meadow ? GRASS : 0;
}

// Input rows run north to south and include the worker's margin. Require
// clearance across the entire square to avoid roads, roofs, water and trees.
// The regional base colour is green even where no land use has been mapped.
export function grazingGrid(width, margin, crop, regional, over, urban, buildings, canopy) {
  const cols = (width - 2*margin)/4, grid = new Uint8Array(cols*cols);
  for (let j=0; j<cols; j++) {
    cell: for (let i=0; i<cols; i++) {
      const start = (margin+j*4)*width+margin+i*4;
      let evidence = CATTLE;
      for (let y=0; y<4; y++) for (let x=0; x<4; x++) {
        const k = start+y*width+x, a = k*4+3;
        if (over[a] || urban[a] || buildings[k] || canopy[k]>.6) continue cell;
        if (regional) {
          if (regional[a]!==255 || !regional[a-1]) continue cell;
          // Skip mixed boundary cells rather than crossing into another herd.
          if ((x || y) && evidence!==regional[a-1]) continue cell;
          evidence = regional[a-1];
        } else {
          if (crop[k]!==1 && crop[k]!==14) continue cell;
          evidence = Math.min(evidence,crop[k]===14 ? ROUGH : GRASS);
        }
      }
      grid[j*cols+i] = evidence;
    }
  }
  return grid;
}

export function grazingAt(tiles,e,n,open=false) {
  const i = Math.floor(e/1000), j = Math.floor(n/1000);
  const tile = tiles.get("0:"+i+":"+j);
  const evidence = tile?.grazing?.[(249-Math.floor((n-j*1000)/4))*250+Math.floor((e-i*1000)/4)] ?? 0;
  return evidence===ROUGH && !open ? 0 : evidence;
}

export function openFell(ranges,s) {
  return ranges?.some(([a,b]) => s>=a && s<b) ?? false;
}

// A single landscape patch gets one herd. The seed is shared by neighbours.
// These are art-direction choices, not stocking rates or breed records.
export function herdType(evidence, open, height, slope, month, patch) {
  if (!evidence || slope>.69) return 0;
  if (evidence===CATTLE) return slope<.32 ? CATTLE : 0;
  if (evidence===SHEEP || open) return SHEEP;
  if (evidence===ROUGH) return 0;
  const winter = month<3 || month>=11.5;
  const occupied = evidence===PASTURE ? .83 : .54;
  if (patch>occupied*(winter ? .65 : 1)) return 0;
  const cattle = height<240 && slope<.17 && patch < occupied*(winter ? .13 : .53);
  return cattle ? CATTLE : SHEEP;
}
