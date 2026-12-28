import { writeFile, readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { cohort, fitResistance } from "./resistance.mjs";

const [dir,source,stage,index="0",count="1"]=process.argv.slice(2);
if (!dir || !["fit","test"].includes(stage)) throw Error("Pass cache, source and fit or test");
const out=join(dir,"components");
await mkdir(out,{recursive:true});
const group=await cohort(dir,source);
for (const [i,{rider,mass,read}] of group.entries()) {
  if (i%Number(count)!==Number(index)) continue;
  const key=join(out,source+"-"+rider);
  const training=[];
  for (let j=0;j<5;j++) training.push(await read(j));
  if (stage==="fit") {
    const fit=fitResistance(training,mass);
    await writeFile(key+".fit.json",JSON.stringify({rider,mass,...fit}));
    console.error("Fitted",source,rider,fit.best.crr,fit.best.measured);
  } else {
    const fit=JSON.parse(await readFile(key+".fit.json","utf8"));
    if (fit.rider!==rider || fit.mass!==mass) throw Error("Mismatched fit");
    const {compare}=await import("./effects.mjs");
    const result=await compare(training,fit,read,source);
    await writeFile(key+".test.json",JSON.stringify(result));
    console.error("Tested",source,rider);
  }
}
