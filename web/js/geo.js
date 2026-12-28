// British National Grid <-> WGS84 (Helmert, a few metres) and the sun's position.
const D = Math.PI / 180;
const A = { a: 6377563.396, b: 6356256.909 }, W = { a: 6378137, b: 6356752.314245 };
const F0 = 0.9996012717, LAT0 = 49 * D, LON0 = -2 * D, E0 = 400000, N0 = -100000;
const e2 = ({ a, b }) => 1 - (b * b) / (a * a);

function toXYZ(lat, lon, el) {
  const s = Math.sin(lat), c = Math.cos(lat), v = el.a / Math.sqrt(1 - e2(el) * s * s);
  return [v * c * Math.cos(lon), v * c * Math.sin(lon), v * (1 - e2(el)) * s];
}
function fromXYZ([x, y, z], el) {
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - e2(el)));
  for (let i = 0; i < 6; i++) {
    const s = Math.sin(lat), v = el.a / Math.sqrt(1 - e2(el) * s * s);
    lat = Math.atan2(z + e2(el) * v * s, p);
  }
  return [lat, Math.atan2(y, x)];
}
const H = [-446.448, 125.157, -542.06, 20.4894e-6, -0.1502, -0.247, -0.8421];
function helmert([x, y, z], k) {
  const [tx, ty, tz, s0, rx0, ry0, rz0] = H, r = (k * D) / 3600;
  const s = 1 + k * s0, rx = rx0 * r, ry = ry0 * r, rz = rz0 * r;
  return [k * tx + s * x - rz * y + ry * z, k * ty + rz * x + s * y - rx * z, k * tz - ry * x + rx * y + s * z];
}
function arc(lat) {
  const n = (A.a - A.b) / (A.a + A.b), n2 = n * n, n3 = n2 * n, d = lat - LAT0, s = lat + LAT0;
  return A.b * F0 * ((1 + n + 1.25 * n2 + 1.25 * n3) * d - (3 * n + 3 * n2 + 2.625 * n3) * Math.sin(d) * Math.cos(s)
    + (1.875 * n2 + 1.875 * n3) * Math.sin(2 * d) * Math.cos(2 * s) - (35 / 24) * n3 * Math.sin(3 * d) * Math.cos(3 * s));
}
export function toBNG(latDeg, lonDeg) {
  const [lat, lon] = fromXYZ(helmert(toXYZ(latDeg * D, lonDeg * D, W), 1), A);
  const s = Math.sin(lat), c = Math.cos(lat), t = Math.tan(lat), E = e2(A), q = 1 - E * s * s;
  const v = (A.a * F0) / Math.sqrt(q), rho = (A.a * F0 * (1 - E)) / q ** 1.5, eta = v / rho - 1, l = lon - LON0;
  const N = arc(lat) + N0 + (v / 2) * s * c * l ** 2 + (v / 24) * s * c ** 3 * (5 - t * t + 9 * eta) * l ** 4
    + (v / 720) * s * c ** 5 * (61 - 58 * t * t + t ** 4) * l ** 6;
  const X = E0 + v * c * l + (v / 6) * c ** 3 * (v / rho - t * t) * l ** 3
    + (v / 120) * c ** 5 * (5 - 18 * t * t + t ** 4 + 14 * eta - 58 * t * t * eta) * l ** 5;
  return [X, N];
}
/** Newton steps on the forward projection: exact enough and short. */
export function toWGS(E, N) {
  let lat = 52 + (N - 233000) / 111250, lon = -2 + (E - 400000) / 68500;
  for (let i = 0; i < 7; i++) {
    const [x, y] = toBNG(lat, lon), h = 1e-4, [xa, ya] = toBNG(lat + h, lon), [xo, yo] = toBNG(lat, lon + h);
    const a = (xa - x) / h, b = (xo - x) / h, c = (ya - y) / h, d = (yo - y) / h, q = a * d - b * c, dx = E - x, dy = N - y;
    lat += (d * dx - b * dy) / q; lon += (a * dy - c * dx) / q;
  }
  return [lat, lon];
}
export const mercator = (lat, lon, z) => {
  const n = 2 ** z, s = Math.sin(lat * D);
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
};
export const unmercator = (x, y, z) => {
  const n = 2 ** z;
  return [Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) / D, (x / n) * 360 - 180];
};
export { sun } from "./moon.js";
const AL = "ABCDEFGHJKLMNOPQRSTUVWXYZ";
/** Name of the 10 km square holding a point, e.g. TQ15. */
export function square(E, N) {
  const i = Math.floor(E / 10000), j = Math.floor(N / 10000);
  if (i < 0 || j < 0 || i >= 70 || j >= 130) return null;
  const row = 19 - Math.floor(j / 10), col = Math.floor(i / 10);
  return AL[row - (row % 5) + Math.floor((col + 10) / 5)] + AL[(row % 5) * 5 + (col % 5)] + (i % 10) + (j % 10);
}
