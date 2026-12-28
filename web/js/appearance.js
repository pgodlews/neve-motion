// Keys frame, jersey, shorts, helmet and skin also exist in older profiles.
export const colours = {
  frame:"#c2321f", jersey:"#e8b021", shorts:"#17191c", helmet:"#f1efe8",
  skin:"#c99a78", rim:"#252830", trim:"#f1efe8", hair:"#302521"
};
export const options = {
  sleeves:["short","long"], legs:["short","long"], shell:["vented","aero"],
  design:["band","plain","hoops"], depth:[42,24,60],
  body:["male","female","custom"], style:["short","tied","shaved"]
};

// Visual scales around the original model. These are independent of physics.
const male={shoulders:100,waist:100,hips:100,arms:100,thighs:100};
const female={shoulders:86,waist:87,hips:108,arms:86,thighs:96};
export const scales=Object.keys(male);
export function proportions(look) {
  if (look.body!=="custom") return {...(look.body==="female" ? female : male)};
  return Object.fromEntries(scales.map(k=>[k,validScale(look[k]) ? look[k] : 100]));
}
export const validScale=value=>Number.isInteger(value) && value>=80 && value<=120;

export function appearance(look) {
  const result = {};
  for (const [key,fallback] of Object.entries(colours)) {
    const value = look?.[key];
    result[key] = typeof value==="string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
  }
  for (const [key,values] of Object.entries(options))
    result[key] = values.includes(look?.[key]) ? look[key] : values[0];
  if (result.body==="custom") Object.assign(result,proportions(look));
  return result;
}

const format = "neve-motion-look";
export const maxBytes = 8192;
export const exportLook = look => JSON.stringify({format,version:1,look:appearance(look)},null,2)+"\n";

// Imports are patches. A photograph of just a bike should leave the kit alone.
export function importLook(text, current) {
  if (new TextEncoder().encode(text).length>maxBytes) throw Error("Choose a look file of 8 KB or less.");
  let file;
  try { file=JSON.parse(text); } catch { throw Error("Choose a valid JSON file."); }
  if ((file?.format!==format && file?.format!=="neve-ride-look") || file.version!==1 || !file.look || typeof file.look!=="object" ||
      Array.isArray(file.look) || Object.keys(file).length!==3)
    throw Error("Expected a Névé Motion look file, version 1.");
  const changes=Object.entries(file.look);
  if (!changes.length) throw Error("The file contains no changes.");
  const next=appearance(current);
  if (file.look.body==="custom") Object.assign(next,proportions(next));
  for (const [key,value] of changes) {
    if (Object.hasOwn(colours,key)) {
      if (typeof value!=="string" || !/^#[0-9a-f]{6}$/i.test(value)) throw Error(`Use a #RRGGBB colour for ${key}.`);
      next[key]=value.toLowerCase();
    } else if (Object.hasOwn(options,key)) {
      if (!options[key].includes(value)) throw Error(`For ${key}, choose ${options[key].join(", ")}.`);
      next[key]=value;
    } else if (scales.includes(key)) {
      if ((file.look.body ?? next.body)!=="custom") throw Error("Use the custom body for proportion settings.");
      if (!validScale(value)) throw Error(`Use a whole number from 80 to 120 for ${key}.`);
      next[key]=value;
    } else throw Error("The look contains an unknown setting.");
  }
  return appearance(next);
}

const photoInstructions = `Only include visible settings, preserving all other choices. Use #RRGGBB midtone colours. Exclude identity, measurements, logos, image data, links and metadata. Explain approximations outside the file.`;
const kitInstructions = `For clothes use jersey, trim (stripe colour), shorts (bib colour), helmet. Choose design plain, band or hoops, sleeves and legs short or long independently, shell vented or aero.`;
const bikeInstructions = `For a bike use frame and rim colours and depth (number 24, 42 or 60 in mm for the rim alone, excluding the tyre).`;
function prompt(task,example,details) {
  return `Match ${task} in my attached photo(s) to a Névé Motion look. Return a downloadable my-ride.json with only JSON in this format. Example:
${JSON.stringify({format,version:1,look:example})}
${details}
${photoInstructions}`;
}

export const photoPrompt=prompt("only the bike",{frame:"#325d66",rim:"#22262b",depth:42},bikeInstructions);
export const kitPrompt=prompt("only the cycling kit",{jersey:"#217863",legs:"long",shell:"aero"},kitInstructions);
export const riderPrompt=prompt("my custom cycling avatar and kit",
  {body:"custom",shoulders:93,waist:98,hips:106,arms:95,thighs:105,style:"tied",hair:"#603a23",jersey:"#207863"},
  `Set body to custom. Approximate the visible silhouette with independent visual sliders ${scales.join(", ")}. Each is an integer from 80 (narrower) to 120 (broader), 100 is neutral. Omit uncertain values. For visible hair use style short, tied or shaved and hair colour. Do not infer gender. Only set skin colour if requested. No face matching. ${kitInstructions} If I ask to include my bike too, use the following rules. ${bikeInstructions}`);
