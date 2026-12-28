// Surface conditions from Névé Globe, atmospheric fields from ERA5.
// The optional UK radar reader below is separate from the hourly rain field.
import { Hourly } from "./land-weather.js";
import { skyAt } from "./moon.js";
import { RainRadar } from "./radar.js";
import { toBNG, toWGS } from "./geo.js";

export const sampleWeather = { T: 14, Td: 8, w10: [0, 0], w100: [0, 0], gust: 0, cloud: .25,
  rain: 0, cape: 0, msl: 1013, base: 1100, snow: 0, source: "Sample weather" };

export function conditions({ fields: f, fromLand }, sunHeight) {
  if (![f.t2m,f.d2m,f.u10,f.v10,f.tp].every(Number.isFinite)) return sampleWeather;
  const T = f.t2m-273.15, Td = Math.min(T,f.d2m-273.15), w10 = [f.u10,f.v10];
  const rain = Math.max(0,f.tp*1000), irradiance = Math.max(0,f.ssrd);
  // Visual estimate only when ERA5 total cloud cover is unavailable.
  const dim = sunHeight > .1 && Number.isFinite(irradiance) ? 1-irradiance/(1000*sunHeight) : .35;
  const estimate = Math.max(dim, Math.min(.95, rain*1.5));
  const land = fromLand.length > 0;
  return {
    T, Td, w10, w100: [f.u100,f.v100].every(Number.isFinite) ? [f.u100,f.v100] : w10,
    gust: Math.max(f.i10fg || 0, Math.hypot(...w10)), cape: Math.max(0,f.cape || 0),
    cloud: Math.max(0,Math.min(1,Number.isFinite(f.tcc) ? f.tcc : estimate)),
    estimatedCloud: !Number.isFinite(f.tcc), rain, snow: Math.max(0,(f.sd || 0)*1000),
    msl: f.msl/100 || 1013, surfacePa: f.sp || null, irradiance: Number.isFinite(irradiance) ? irradiance : null,
    base: Math.max(180,Math.min(2200,125*(T-Td))),
    source: land ? (Number.isFinite(f.tcc) ? "ERA5-Land + ERA5" : "ERA5-Land") : "ERA5", fromLand,
  };
}

export class Weather {
  constructor(wasm) {
    this.hourly = new Hourly(wasm);
    this.localRain = new RainRadar(wasm);
  }
  async open(ms,E,N,grid) {
    this.grid = grid;
    [this.lat,this.lon] = grid ? grid.toWGS(E,N) : toWGS(E,N);
    if (!grid) this.localRain.read(ms,E,N);
    await this.hourly.prepare(ms,this.lat,this.lon);
  }
  now(ms) {
    const data = this.hourly.read(ms,this.lat,this.lon);
    const wx = conditions(data,Number.isFinite(data.fields.tcc) ? 0 : skyAt(ms,this.lat,this.lon).solar.dir[1]);
    if (this.grid || wx===sampleWeather) return wx;
    const scan = this.localRain.read(ms,...toBNG(this.lat,this.lon));
    if (scan) {
      wx.hourlyRain = wx.rain;
      wx.rain = scan.rain;
      wx.radarMinutes = scan.minutes;
      wx.source += " + " + scan.minutes + " min radar";
      if (wx.estimatedCloud) wx.cloud = Math.max(wx.cloud,Math.min(.95,wx.rain*1.5));
    }
    return wx;
  }
}
