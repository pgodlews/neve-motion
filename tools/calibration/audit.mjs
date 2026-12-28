import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cohort } from "./resistance.mjs";
import { audit } from "./energy.mjs";

const [dir,source]=process.argv.slice(2);
for (const {rider,read} of await cohort(dir,source)) {
  const key=join(dir,"components",source+"-"+rider);
  const fit=JSON.parse(await readFile(key+".fit.json","utf8"));
  const days=[];
  for (let j=5;j<10;j++) days.push(audit(await read(j),fit));
  await writeFile(key+".audit.json",JSON.stringify(days));
}
