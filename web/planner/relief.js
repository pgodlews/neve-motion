// Small shaded relief for the course map. Only request the local 50 m pack
// for English courses and limit both the source window and output pixels.
import { Raster } from "../js/grid.js";
import { source } from "../js/io.js";
import init, * as wasm from "../neve/wasm/neve_wasm.js";

self.onmessage = async ({data:{ west,north,width,height,scale }}) => {
  try {
    const e = Math.floor(west/50)*50-100, n = Math.ceil(north/50)*50+100;
    const w = Math.ceil(width/scale/50)+6, h = Math.ceil(height/scale/50)+6;
    if (w*h > 2500000) return postMessage(null);
    await init();
    const raster = new Raster(source(null,"background"),wasm,{ step:50, headGuess:300000 });
    const z = new Float32Array(w*h);
    await raster.paste("ground50.nvpk",0,700000,z,e,n,w,h);
    const image = new ImageData(width,height);
    for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
      const u = (west-e+x/scale)/50-.5, v = (n-north+y/scale)/50-.5;
      const i = Math.floor(v)*w+Math.floor(u), a = u%1, b = v%1;
      const dx = (z[i+1]-z[i])*(1-b)+(z[i+w+1]-z[i+w])*b;
      const dy = (z[i+w]-z[i])*(1-a)+(z[i+w+1]-z[i+1])*a;
      const high = z[i]*(1-b)+z[i+w]*b+dx*a;
      const line = Math.abs(high-40*Math.round(high/40));
      const light = Math.tanh((dx+dy)/26)*23+high*.025+(line < Math.min(5,Math.hypot(dx,dy)/(60*scale)) ? 16 : 0);
      const j = (y*width+x)*4;
      image.data[j] = 23+light*.83;
      image.data[j+1] = 48+light;
      image.data[j+2] = 54+light*.92;
      image.data[j+3] = 255;
    }
    postMessage(image,[image.data.buffer]);
  } catch { postMessage(null); }
};
