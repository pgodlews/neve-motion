// The same Earth-fixed ephemeris as Névé Globe. From the road the observer is
// on the surface, not at the Earth's centre (important for the nearby Moon).
import { ephemeris, SUN_R, MOON_R, sunHidden } from "../neve/astro.js";
const D = Math.PI / 180;

export function skyAt(ms, lat, lon, northUp = false) {
  const e = ephemeris(ms), a = lat * D, b = lon * D;
  const up = [Math.cos(a)*Math.cos(b), Math.cos(a)*Math.sin(b), Math.sin(a)];
  // Grid north and true north coincide on the central meridian of the British grid.
  const convergence = northUp ? 0 : Math.atan(Math.tan(b + 2*D) * Math.sin(a));
  const c = Math.cos(convergence), s = Math.sin(convergence);
  function local(position, radius) {
    const [x,y,z] = position.map((p,i) => p - up[i]), r = Math.hypot(x,y,z);
    const east = (-x*Math.sin(b) + y*Math.cos(b)) / r;
    const north = (-Math.sin(a)*(x*Math.cos(b) + y*Math.sin(b)) + z*Math.cos(a)) / r;
    const height = (x*up[0] + y*up[1] + z*up[2]) / r;
    return {
      dir: [east*c - north*s, height, -north*c - east*s],
      radius: Math.asin(radius/r),
      azimuth: (Math.atan2(east,north)/D + 360) % 360,
      elevation: Math.asin(Math.max(-1,Math.min(1,height)))/D,
    };
  }
  const solar = local(e.sun,SUN_R), moon = local(e.moon,MOON_R);
  solar.hidden = sunHidden(up,e.sun,e.moon,MOON_R);
  moon.lit = e.moonLit;
  moon.up = moon.dir[1] > .07;
  return { solar, moon };
}

export const sun = (ms, lat, lon) => skyAt(ms,lat,lon).solar.dir;
export const moon = (ms, lat, lon) => skyAt(ms,lat,lon).moon;

export function lamp(ms, lat, lon, northUp = false) {
  const sky = skyAt(ms, lat, lon, northUp), { solar, moon } = sky;
  const light = solar.dir[1] > -.06 ? { dir: solar.dir, kind: "sun" }
    : moon.up ? { dir: moon.dir, lit: .3 + .7 * moon.lit, kind: "moon" }
    : { dir: [.42,.72,.55], lit: .24, kind: "stars" };
  return { ...sky, ...light, sun: solar.dir };
}

/** Approximate visibility of the disc over the local ridgeline. Short-range
 * shadows come from the moving map. Beyond that, sample the bare landscape
 * along the bearing, stepping further apart as survey resolution decreases. */
export function ridgeLight(terrain, E, N, altitude, lamp) {
  const [x,y,z] = lamp.dir, horizontal = Math.hypot(x,z);
  if (y <= 0 || horizontal < .01 || lamp.kind === "stars") return 1;
  const radius = lamp.kind === "moon" ? lamp.moon.radius : lamp.solar.radius;
  const slope = y / horizontal;
  let clearance = 1;
  for (let d = 20; d < 12000; d *= 1.12) {
    if (altitude + d*slope > 9000) break;
    const h = terrain.height(E + x*d/horizontal, N - z*d/horizontal);
    if (h === null) continue;
    clearance = Math.min(clearance, (slope - (h-altitude)/d) * horizontal*horizontal);
  }
  const k = Math.max(0,Math.min(1, .5 + clearance/(2*radius)));
  return k*k*(3-2*k);
}
