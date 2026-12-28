// Shelter from the land, trees and houses. Rider wakes are in peloton.js.
//
// The directional shelter model of neve-roads (github.com/pgodlews/neve-roads, docs/wind.md), kept the same
// here so that the two agree: from a place, sixteen rays clockwise from grid north are followed out to 110 m over the 1 m
// LiDAR; the steepest rise above 1.5 m over the road decides what share of the wind at 10 m gets through from there.

export const SECTORS = 16, RADII = [5, 8, 12, 16, 22, 30, 42, 58, 80, 110], MISSING = 255, OPEN = 0.6, REACH = 110;
/** Whole metres east and north of the place, for each sector and each distance. */
export const RAYS = Array.from({ length: SECTORS }, (_, k) => { const a = (k * 2 * Math.PI) / SECTORS; return RADII.map((r) => [Math.round(Math.sin(a) * r) + 0, Math.round(Math.cos(a) * r) + 0]); });

/**
 * The share of the wind that arrives from each of the sixteen directions, as bytes: 200 is all of it, 255 unknown.
 * `ground` is the bare ground at the place; `read(dx, dy, into)` fills `into` with the bare ground, the first-return
 * surface and the mapped vegetation height (NaN if there is none) of the cell dx east and dy north of it.
 */
export function sectors(ground, read, out = new Uint8Array(SECTORS)) {
  const speed = new Float64Array(SECTORS), cell = [NaN, NaN, NaN];
  for (let k = 0; k < SECTORS; k++) {
    let peak = 0, valid = 0;
    for (let j = 0; j < RADII.length; j++) {
      const [dx, dy] = RAYS[k][j]; read(dx, dy, cell);
      const terrain = cell[0], height = Math.max(0, cell[1] - terrain), canopy = cell[2] >= 2.5 ? cell[2] : 0;      // a canopy lets half of the wind through; ground and walls none
      const slope = (terrain + height - 0.5 * Math.min(height, canopy) - ground - 1.5) / RADII[j];
      if (Number.isFinite(slope)) { valid++; if (slope > peak) peak = slope; }
    }
    speed[k] = valid < 8 ? NaN : 0.15 + 0.6 / (1 + 4 * peak);      // half of the way from open to sheltered at a 1 in 4 horizon
  }
  for (let k = 0; k < SECTORS; k++) {
    const s = speed[k], l = speed[(k + SECTORS - 1) % SECTORS], r = speed[(k + 1) % SECTORS], v = 0.5 * s + 0.25 * (l === l ? l : s) + 0.25 * (r === r ? r : s);
    out[k] = v === v ? Math.round(200 * v) : MISSING;
  }
  return out;
}

/** The share of a wind coming FROM `bearing` (degrees clockwise from north) that arrives, from one place's sixteen bytes; NaN if unknown. */
export function share(table, at, bearing) {
  const sector = ((((bearing % 360) + 360) % 360) * SECTORS) / 360, j = Math.floor(sector), w = sector - j, a = table[at + (j % SECTORS)], b = table[at + ((j + 1) % SECTORS)];
  if (a === MISSING || (b === MISSING && w > 0)) return NaN;
  return ((1 - w) * a + w * b) / 200;
}
