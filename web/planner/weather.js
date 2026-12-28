import { conditions, sampleWeather } from "../js/weather.js";
import { Hourly } from "../js/land-weather.js";
import init, * as wasm from "../neve/wasm/neve_wasm.js";

export function manual({ temp, speed, bearing, rain }) {
  const from = bearing*Math.PI/180;
  return { ...sampleWeather, source:"Manual weather", T:temp, rain,
    w10:[-speed*Math.sin(from),-speed*Math.cos(from)] };
}

async function forecast(ms, lat, lon) {
  const date = new Date(ms).toISOString().slice(0,10);
  const query = new URLSearchParams({ latitude:lat, longitude:lon, start_date:date, end_date:date,
    hourly:"temperature_2m,wind_speed_10m,wind_direction_10m,rain", wind_speed_unit:"ms", timezone:"GMT" });
  const resp = await fetch("https://api.open-meteo.com/v1/forecast?"+query);
  if (!resp.ok) throw Error("Forecast unavailable");
  const { hourly:h } = await resp.json(), i = new Date(ms).getUTCHours();
  const args = { temp:h.temperature_2m[i], speed:h.wind_speed_10m[i], bearing:h.wind_direction_10m[i], rain:h.rain[i] };
  if (!Object.values(args).every(Number.isFinite)) throw Error("Incomplete forecast");
  return { ...manual(args), source:"Open-Meteo forecast" };
}

export async function weather(route,input) {
  if (input.mode==="Manual") return manual(input);
  if (route.doc.own) throw Error("Use manual weather for a private track.");
  const [lat,lon] = route.toWGS(route.E[0],route.N[0]);
  const ms = Date.parse(input.date+"Z");
  async function fetchWeather() {
    if (input.mode==="Forecast") return forecast(ms,lat,lon);
    await init();
    const h = new Hourly(wasm);
    await h.prepare(ms,lat,lon);
    if (new Date(ms).getUTCHours()===23) await h.prepare(ms+3600000,lat,lon);
    return conditions(h.read(ms,lat,lon),0);
  }
  return Promise.race([fetchWeather().catch(()=>sampleWeather),
    new Promise(resolve=>setTimeout(()=>resolve(sampleWeather),15000))]);
}
