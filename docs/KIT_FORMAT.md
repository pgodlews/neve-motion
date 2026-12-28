# Bring your own bike and rider

Névé Motion can show your own bike, your own rider, or both. You give it **one `.glb` file** (glTF 2.0
binary), the open format that Blender, most 3D tools and most AI model generators can export. The app
turns the wheels and the crank and moves the rider's legs; the file only needs a still model with the
right names in it.

There are two ways to use this page:

- **You have a 3D tool.** Read "The picture", then the tables for a bike or a rider.
- **You want an AI agent to do it.** Give it this page, your photos, and the template file. The
  section "For an AI agent" is written for it.

The bike and the rider are separate. Your bike works with the built-in rider, and your rider works on
the built-in bike.

## The picture

Think of the bike standing on the floor in front of you, ready to ride.

- **Metres.** A road bike is about 1.68 m long and 1 m high; a wheel is about 0.68 m across.
- **+Y is up.** The floor is `y = 0`. The tyres touch it.
- **+Z is forwards**, the way the bike rides. The front wheel has the larger `z`.
- **The bike is centred on `x = 0`.** As the rider sees it, **left is +X** and **right is -X**. The
  chainring is on the right, so on the -X side.
- "Left" and "right" always mean the rider's own left and right.

This is the ordinary glTF convention. In Blender, model with Z up and the front facing **-Y** (the
"front view"), apply all transforms, and export with "+Y Up" ticked: Blender turns it for you.

## A bike

Parts are found by the **names of the nodes** (in Blender: the names of the objects, not the meshes).
Capitals, spaces, dots, dashes and underscores do not matter, so `Wheel_Front`, `front_wheel`,
`wheel.front` and `FrontWheel` are all the same.

| Node | Needed? | What it holds | Where its origin is | What the app does |
|---|---|---|---|---|
| `wheel_front` | yes, to spin | tyre, rim, spokes, hub, disc | the middle of the axle | spins it |
| `wheel_rear` (or `rear_wheel`, `back_wheel`) | yes, to spin | the same, with the sprockets | the middle of the axle | spins it |
| `crank` (or `crankset`) | yes, to turn | chainrings and **both** crank arms, as one node | the bottom bracket, the middle of the crank axle | turns it |
| `pedal_left`, `pedal_right` | recommended | one pedal each | the middle of the pedal | carries them round and keeps them level; the feet go here |
| `handlebar` | optional | bar, stem, levers | anywhere | used to guess where the hands go; it does not steer |
| `saddle` (or `seat`) | optional | the saddle | anywhere | used to find the top of the saddle |
| `anchor_saddle` | recommended | nothing: an empty node | the middle of the top of the saddle | the rider sits here |
| `anchor_grip_left`, `anchor_grip_right` | recommended | nothing: empty nodes | where the palms rest: the hoods of a drop bar, the grips of a flat one | the hands go here |
| anything else | | frame, fork, bottles, lights | anywhere | stays still |

Notes:

- Do not put the frame, the fork or a mudguard inside a wheel node: it would spin.
- The pedals may be children of `crank` or stand beside it. The crank may be drawn at any angle, as
  long as the pedals are on the ends of its arms.
- Shoes, hands and people do not belong in a bike file.
- A bike has real proportions, but the app needs its wheels **1 metre apart** (axle to axle). It
  scales the whole bike to fit, which for a normal bike is a change of one or two per cent.

## A rider

A person standing upright, facing +Z, feet on the floor, in a **T-pose** (arms straight out) or an
**A-pose** (arms down at an angle), with a **skeleton** and the skin bound to it. No animation is
needed: the app bends the back, puts the hands on the bar and pedals the legs.

These twelve bones must be found, by any one family of names:

| Bone | VRM, Unity | Mixamo, Ready Player Me | Blender | Unreal |
|---|---|---|---|---|
| thigh | `leftUpperLeg` | `LeftUpLeg` | `thigh.L` | `thigh_l` |
| shin | `leftLowerLeg` | `LeftLeg` | `shin.L` | `calf_l` |
| foot (joint at the ankle) | `leftFoot` | `LeftFoot` | `foot.L` | `foot_l` |
| upper arm | `leftUpperArm` | `LeftArm` | `upper_arm.L` | `upperarm_l` |
| forearm | `leftLowerArm` | `LeftForeArm` | `forearm.L` | `lowerarm_l` |
| hand (joint at the wrist) | `leftHand` | `LeftHand` | `hand.L` | `hand_l` |

and the same six for the right. These make it look better:

| Bone | VRM, Unity | Mixamo, Ready Player Me | Blender | Unreal |
|---|---|---|---|---|
| hips | `hips` | `Hips` | `hips`, or Rigify's first `spine` | `pelvis` |
| back | `spine`, `chest`, `upperChest` | `Spine`, `Spine1`, `Spine2` | `spine`, `chest`, or `spine.001` ... | `spine_01` ... |
| neck, head | `neck`, `head` | `Neck`, `Head` | `neck`, `head` | `neck_01`, `head` |
| ball of the foot | `leftToes` | `LeftToeBase` | `toe.L` | `ball_l` |

The prefixes `mixamorig:`, `DEF-` and `J_Bip_L_` are understood. A VRM avatar file can be used as it
is. Fingers are bent round the bar if they have bones; the helmet, glasses and shoes should be bound
to the head and foot bones.

The bones need a proper family tree: the thighs and the back below the hips, the arms and the head
below the back. The way each bone's own axes point does not matter.

The app scales the rider evenly so that the legs suit the bike (about 0.86 m from hip joint to
ankle), so everyone comes out as an adult of roughly average height.

## The manifest

A small description, all of it optional. Put it **inside the .glb** at `scenes[0].extras.neveMotion`, or
in a `.json` file that is chosen together with the `.glb`. Where both say something, the one inside
the `.glb` wins.

The smallest useful one:

```json
{ "version": 1, "kind": "bike", "name": "My winter bike", "author": "Sam", "licence": "CC BY 4.0" }
```

Everything it can say:

```json
{
  "version": 1,
  "kind": "bike",
  "name": "My winter bike",
  "author": "Sam",
  "licence": "CC BY 4.0",
  "wheelbase": 0.99,
  "wheelRadius": 0.34,
  "colours": { "frame": "#1f4e8c", "jersey": "#e8b021", "shorts": "#17191c", "helmet": "#f1efe8", "skin": "#c99a78" },
  "nodes": { "wheel_front": "Circle.004", "crank": "Kurbel" }
}
```

| Field | Meaning |
|---|---|
| `version` | always `1` |
| `kind` | `"bike"`, `"rider"` or `"both"`. Without it the app decides from the names, then from the shape |
| `name`, `author`, `licence` | shown to the user; up to 80 letters each |
| `wheelbase`, `wheelRadius` | metres between the axles, and from axle to road. Only a help when the wheels are not separate nodes |
| `colours` | `#rrggbb`. They do not paint your model: they colour the built-in half that goes with it, so a bike file can bring a matching jersey |
| `nodes` | "this part is called that in my file": the names from the tables above on the left, your own on the right. For a rider use the VRM names (`leftUpperLeg` ...). Use it when you cannot rename things |

In Blender, `extras` come from a custom property on the scene and need "Custom Properties" ticked in
the exporter. The `.json` file next to the model is easier.

With `"kind": "both"` one file holds a bike and a rigged rider. Follow both sets of rules; the rider
stands in a T-pose at the middle of the bike, not sitting on it. The app separates them by the
skeleton.

## Limits

- One `.glb`, up to **25 MB**. No `.gltf` with files beside it, and no links to other files.
- Up to **400,000 triangles**; above 150,000 there is a warning. 20,000 to 60,000 is plenty.
- Pictures up to **2048 x 2048**. Larger ones are drawn smaller. PNG, JPEG or WebP.
- **No Draco, Meshopt or KTX2 compression.** The app has no decoder for them; turn compression off.
- Materials become simple matt ones, lit like the rest of the scene. What is kept: the base colour,
  its picture, vertex colours, cut-out transparency and double-sidedness. Shine, bumps and glow are
  dropped, so paint highlights and shadows into the picture only if you want them always there.
- Lights, cameras, animations and scripts are ignored.

## What happens when something is missing

| Missing or wrong | What the app does (and says) |
|---|---|
| one or both wheel nodes | loads the bike, guesses its size from its overall length, does not spin what it cannot find |
| origin of a wheel or crank not at its axle | uses the middle of the shape |
| `crank` | the crank stays still; the feet still go round |
| pedals | the feet follow the ends of the crank arms |
| `anchor_saddle` | uses the top of `saddle`, or else the highest point where a saddle should be |
| `anchor_grip_...` | uses the highest part of the handlebar on each side |
| bike faces another way, lies on its side, or is in centimetres | turns, stands up and scales it, if the two wheel nodes are there to go by |
| rider faces another way | turns it, going by the skeleton |
| left and right bones swapped | swaps them back, if there are toe bones to tell by |
| some of the twelve bones | names them; the rider sits still |
| no skeleton | seats the figure like a statue |
| no names at all | decides by shape: tall is a rider, long is a bike |

A file is refused, with the reason, when it is not glTF 2.0 binary, is damaged, too large, compressed,
points to other files, or has nothing to draw.

## Check the result

Open **`kit-preview.html`** on the app's own address (on a development machine,
<http://127.0.0.1:8790/kit-preview.html>), and drop the `.glb` on it, with its `.json` if there is one.
The file stays in the browser. Then:

1. Read the yellow lines. A finished file has none.
2. Press **Right**: the bike points to the right, the way the red arrow points, with the chainring in
   front of you.
3. Move the **Crank** slider all the way round: pedals stay level, feet stay on them, knees bend
   forwards.
4. Tick **Show the contact points**: yellow on the saddle, one dot on each grip and each pedal.
5. Press **Front**: nothing leans, and the hands are on the bar.

The buttons at the bottom of the page save the two **templates**: the built-in bike and a simple
rigged person, both exactly in this format. They are the best things to copy from.

## For an AI agent: "make my bike (or me) in this format from these photos"

Make one `.glb` that passes every line below. Model the shape first, then the names, then check. Do not
invent details the photos do not show; ask, or keep that part plain.

**Bike**

- [ ] glTF 2.0 binary (`.glb`), one file, no compression, no external files, under 25 MB
- [ ] metres; +Y up; lowest point of both tyres at `y = 0`; centred on `x = 0`
- [ ] front wheel towards **+Z**; chainring on the **-X** side
- [ ] axle to axle 0.95 to 1.05 m; wheel radius near 0.34 m for 700C or 29 inch, less for smaller wheels
- [ ] separate nodes `wheel_front` and `wheel_rear`, each with its origin at its axle and its thinnest
      direction along X
- [ ] node `crank`, origin at the bottom bracket (typically `y = 0.27 to 0.30`, `z = -0.08` when the axles
      are at `z = +0.5` and `-0.5`), with both arms in one straight line, 0.165 to 0.175 m each
- [ ] nodes `pedal_left` (+X side) and `pedal_right` (-X side), each origin at the end of its arm
- [ ] empty nodes `anchor_saddle` (top of the saddle, typically `[0, 0.98, -0.25]`),
      `anchor_grip_left` (typically `[0.2, 0.965, 0.555]`) and `anchor_grip_right` (the same with `x = -0.2`)
- [ ] no rider, no floor, no background, no stand in the file
- [ ] under 150,000 triangles; textures 2048 or smaller; colours in the base colour, not in the lights
- [ ] manifest in `scenes[0].extras.neveMotion`: `version`, `kind: "bike"`, `name`, `author`, `licence`

**Rider**

- [ ] the same file rules; metres; +Y up; facing **+Z**; soles at `y = 0`; about 1.75 m tall
- [ ] T-pose or A-pose, legs straight and slightly apart, feet flat and pointing forwards
- [ ] cycling clothes in the skin itself: jersey, shorts, shoes, helmet, gloves
- [ ] one skeleton with these names: `hips > spine > chest > neck > head`;
      `chest > leftShoulder > leftUpperArm > leftLowerArm > leftHand`;
      `hips > leftUpperLeg > leftLowerLeg > leftFoot > leftToes`; and the same for `right`
- [ ] `left...` bones on the **+X** side
- [ ] every vertex bound to 1 to 4 bones, weights adding up to 1, blended across knees, elbows, hips and
      shoulders
- [ ] the same manifest with `kind: "rider"`

**Then**

- [ ] read your own file back and print every node's name and position; compare with the template
- [ ] load it in `kit-preview.html`, fix every warning, and look at it from the right, the front and the
      left at four crank positions
- [ ] tell the user which parts you guessed

Only make a model of a real person from photos that person has given you for this.

## For developers

The format is read by `web/js/kit.js` (`loadKit`, `build`, `template`, and the shelf in IndexedDB,
database `neve-motion`, store `kits`). `node --test tests/kit.test.mjs` covers the names, the manifest, the
arithmetic and whole models. The glTF reader and writer in `web/vendor/addons` come from three.js r180;
only their import paths were changed.
