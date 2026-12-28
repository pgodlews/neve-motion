---
name: photo-to-rider
description: Turn photos of a bicycle, cycling clothes or a rider into a downloadable Névé Motion appearance JSON file. Use when someone wants to match their own avatar, kit, bike paint or rims in the game.
---

# Photo to Névé Motion

Deliver a small UTF-8 file named `my-ride.json` for **You → Customise rider & bike → Photos & files → Import**.
Use the photo(s) the rider supplies. A bicycle alone or just a jersey is enough. If the
photo is missing, ask for the relevant subject in daylight, ideally a side view for wheels.
No face or personal details are needed.

## Match what is visible

* Match colours to diffuse midtones. Avoid bright reflections and areas in shadow. For a
  two-tone frame or complex jersey choose the dominant colour and use the closest design.
* Distinguish the rim from the tyre. Compare visible rim depth with the wheel diameter
  (about 680 mm for this model). The three choices are roughly 4%, 6% and 9% of the diameter.
  Omit depth if the wheel is obscured. Both wheels share the same settings.
* Use short or long independently for sleeves and bib legs. Match a mostly smooth helmet to
  aero and an open, slotted one to vented. Only change skin colour if the rider asks for it.
* Omit uncertain or unseen settings. A partial file preserves the rider's other choices.
  When the rider supplies a previous look and wants a complete file, merge into that look.
* Keep image bytes, links, names, measurements and photo metadata out of the file. Do not
  commit a rider's files or upload them to another service. Logos, faces and frame geometry
  are outside this format. Mention any approximations separately.

## Custom rider from a photo

When the user asks to match a rider, use `"body": "custom"`. Use a front or back view
in cycling clothes to estimate the visible silhouette. A face is unnecessary. If the
rider only wants the kit or bike, omit all body and hair settings.

* Choose independent integer slider values between 80 and 120 for `shoulders`, `waist`,
  `hips`, `arms` and `thighs`. 100 is the original model, 90 is a little narrower and
  110 a little broader. These describe the on-screen silhouette. Never estimate weight,
  height or physical measurements. Skip widths obscured by pose or baggy clothing.
* Set hair `style` to `short`, `shaved` or `tied` and `hair` to its colour if visible.
  Do not infer gender. Use `body` presets `male` or `female` only if explicitly chosen,
  and omit the five sliders when using a preset.
* A rider can combine a full-length shot with a bike side view. Merge the relevant
  settings in one file when they request both. The rider can adjust sliders afterwards.

## Write and check the file

This is the full set of version 1 keys. Include only the ones relevant to the request.
All colours are six-digit sRGB hex strings. The `shorts` colour applies to long bibs too.

```json
{
  "format": "neve-motion-look",
  "version": 1,
  "look": {
    "body": "custom",
    "shoulders": 94,
    "waist": 95,
    "hips": 102,
    "arms": 100,
    "thighs": 107,
    "hair": "#714932",
    "style": "tied",
    "jersey": "#21636a",
    "trim": "#f0b44c",
    "design": "band",
    "sleeves": "short",
    "shorts": "#191d26",
    "legs": "long",
    "helmet": "#fbf6ec",
    "shell": "vented",
    "skin": "#c99a78",
    "frame": "#da5934",
    "rim": "#20242b",
    "depth": 42
  }
}
```

`design` accepts `plain`, `band` or `hoops`. `shell` accepts `vented` or `aero`.
`sleeves` and `legs` accept `short` or `long`. `depth` accepts the numbers 24, 42 or 60.
Use at least one setting, no extra keys, no comments and at most 8192 bytes.
If the repository is available, validate with the game's parser from its root.

```sh
node --input-type=module -e 'import fs from "node:fs"; import {importLook} from "./web/js/appearance.js"; importLook(fs.readFileSync(process.argv[1],"utf8"))' /path/to/my-ride.json
```

Give the rider the actual file and tell them to preview it with **Import**, rotate the
model and choose **Save look**. If file delivery is unavailable, provide the exact JSON
and filename. For custom geometry see [the separate GLB format](../../../docs/KIT_FORMAT.md).
