# Névé Motion

Run or cycle indoors on real routes, or simulate a race in the [Pro Race Planner](docs/PLANNER.md).
Névé Motion runs in a WebGL 2 browser. Use the keyboard, a smart trainer or a treadmill.
English landscapes combine 1 m Environment Agency LiDAR, OpenStreetMap and hourly
ERA5-Land and ERA5 weather from 1979. The terrain engine comes from Névé Flight.

    python3 serve.py                 # http://127.0.0.1:8790/  (no friends' rooms)

    npm ci --prefix server
    node server/server.mjs           # http://127.0.0.1:7860/  (with rooms; what the hosted copy runs)

Open the [workout](http://127.0.0.1:8790/) or [race simulator](http://127.0.0.1:8790/planner.html)
on the local Python server. Use Chrome or Edge for connected hardware. ANT+ sticks need
a [network key supplied locally](docs/SENSORS.md#ant-network-key).

## Customise the game

[Architecture and examples](ARCHITECTURE.md) · [Contributor instructions](AGENTS.md) ·
[Check mapped fields and livestock](docs/REGIONS.md#which-fields-are-grazed)

## Match your bike and rider

Open **You → Customise rider & bike** or start the local server and [open the studio](http://127.0.0.1:8790/?studio).
Drag to rotate the model, zoom in or press play to see it pedal. Choose Male, Female or
Custom, then set the kit, helmet, frame paint and rims. These settings only affect appearance.
Use **Reset** to return to your saved look or **Save look** to keep the preview in this browser.

To match a photo, choose **Photos & files → Bike, Kit or Rider → Copy photo prompt**.
Give that prompt and your photo to an assistant that can see images. Use a side view for the
bike or a front or back view in cycling kit for a custom rider. You can crop out your face.
An agent with this checkout can use the [photo-to-rider skill](.agents/skills/photo-to-rider/SKILL.md).
Import its `my-ride.json`, fine-tune the result and save. The game never needs your photo.

**Export** downloads the current preview. A partial file changes only the settings it lists,
so you can import a new bike without losing your rider. A room shares your built-in look
on joining. For a different frame shape or a fully modelled avatar use the [GLB importer](docs/KIT_FORMAT.md).

## Make my country or region work in the game

[Build a regional ride](docs/REGIONS.md) from an OSM extract or track and a local elevation
raster. The worked example uses Liechtenstein and Copernicus GLO-30. You can also supply
a Valhalla road profile. The English routes retain the 1 m survey.

## What is in it

* **Twenty roads and climbs**: Hardknott and Wrynose, The Struggle, Honister, Great Dun Fell, Buttertubs, Fleet
  Moss, Rosedale Chimney, Winnats, Holme Moss, Cragg Vale, Cat and Fiddle, Mow Cop, Cheddar Gorge,
  Porlock Hill, Box Hill, Ditchling Beacon, Haytor, and three hill walks on foot: Scafell Pike,
  Helvellyn by Striding Edge, Mam Tor.
* **Thirty-six race courses** (the Races shelf of the road list), rebuilt from the map and the LiDAR:
  * bike races: the three English stages of the 2014 Tour de France, the 2007 London prologue and
    stage to Canterbury, the London 2012 road races (Box Hill nine times for the men, twice for the
    women), the 2019 world championship road races into Harrogate, the 2019 Tour de Yorkshire finale,
    three Tour of Britain stages;
  * yearly races: Lincoln Grand Prix, Rutland–Melton CiCLE Classic, Ryedale Grand Prix, Tour of the
    Reservoir, Beaumont Trophy, East Cleveland Classic, and the Fred Whitton Challenge;
  * national hill-climb courses: Bank Road, Peaslows, Pea Royd Lane, The Rake (and the championship
    lines on Winnats and The Struggle);
  * road running: the London 2012 and 1908 marathons, the London Marathon, Great North Run, Great
    South Run;
  * fell and trail: Three Peaks Race, Ennerdale Horseshoe, South Downs Way 50, Lakeland 50 and 100,
    the Bob Graham Round, and the English 382 km of the Spine Race.

  Each says what is known of the real race (date, start, winner and time, where a source gave them)
  and what is approximate about the line, and can be ridden **in the weather of race day** (from
  1979). A climb on a circuit is timed on every lap. The courses are as close as the map allows:
  see the `note` and `sources` of each file in `tools/races/`.
* **Running**: on a road race you move at a pace, not a power. The arrow keys set it, or a treadmill
  or footpod over Bluetooth tells the app how fast the belt is going. Nothing is ever sent to a
  treadmill: the hills are shown, not felt, and a metre of belt is a metre of road. Fell races keep
  the effort model with the keys (the hill slows you) and follow the belt when there is one.
* **Your own road** in England. [Create a track on the map](docs/TRACKS.md) under
  **Change route → Create track**, or import a GPX, TCX, FIT or KML file.
* **Your legs**: a smart trainer, power meter and heart strap over Bluetooth or an ANT+ stick. A
  smart trainer gets harder on the climbs and easier on the way down. Without one, the arrow keys
  set the power. See `docs/SENSORS.md`: this has not been tried on real hardware yet.
* **Timed climbs**: each road's famous climbs are timed; your best is kept in the browser and rides
  beside you as a ghost the next time.
* **Pacers** to chase, whose strength follows how you are doing.
* **Wind you can hide from**: how much of the day's wind reaches the road depends on where it blows
  from and on what stands upwind: the fellside, a wood, a street of houses. Every 20 m of every road
  has its shelter from sixteen directions, worked out from the LiDAR with the model of
  [neve-roads](https://github.com/pgodlews/neve-roads) (`docs/wind.md` there). A side wind costs
  speed too.
* **The slipstream and the bunch**. Ride behind friends or catch the four pacers who start
  just up the road on a solo ride. Your rider follows a wheel, moves across in a side wind
  and pulls out to pass. The draft display shows the percentage of aerodynamic drag saved.
  The middle of a group gives more shelter than its edges. Ghosts give none.
* **Trainer resistance** eases as you take a wheel and builds back up when you leave it.
  Under **Devices**, adjust **Wind and drafting feel** (initially 50%). If the pedals feel
  the same in and out of the group, try **Simulate wind and drafting through slope**.
  Both settings leave the speed calculation alone. See [trainer controls](docs/SENSORS.md).
* **Devices → Calibrate trainer** tunes how far the slope needs to change before the
  trainer responds. Try **Quick** in your usual gear for about 30 seconds, or use **Pro**
  to save a separate [profile for each gear combination](docs/SENSORS.md#trainer-calibration).
* **Badges**, totals, and the ride saved as FIT, TCX or GPX for Strava, Garmin Connect, intervals.icu.
* **Ride history**: every ride is kept in the browser (IndexedDB, saved every half minute so a closed
  tab loses little), to save as a file later or to **race again**: your past self rides the same road
  beside you. Nothing is uploaded.
* Choose **Replay** at the finish or under **Rides**. Drag the timeline, change speed or press
  **V** for a different angle. **P** saves a PNG during a ride, while paused or in replay.
  Supported browsers can also [record a silent video clip](docs/FILES.md#photos-and-replays).
* **Friends**. Start a room and send the code to ride the same road together.
  Everyone sees your position and speed. Under **Friends**, turn **Share power** and
  **Share cadence** off independently. Heart rate stays local. Changing roads leaves
  the room. See [multiplayer and privacy](docs/MULTIPLAYER.md#privacy).
* **Weather** uses the same [0.1° ERA5-Land packs](https://huggingface.co/datasets/pgodlews/neve-era5-land)
  as Névé Globe. At the rider’s location we interpolate hourly temperature, dew point, 10 m wind,
  precipitation, snow water equivalent, surface pressure and downward sunlight. ERA5 supplies
  upper winds, gusts, cloud cover and instability when published, and fills gaps in surface data.
  If ERA5 lags behind, we estimate cloud from sunlight and rain, use 10 m wind for cloud drift
  and use a default sky cover at night. For English rides, valid [1 km Met Office radar](https://huggingface.co/datasets/pgodlews/neve-uk-rain-radar)
  replaces hourly rain with the local scan rate, interpolated every five or fifteen minutes.
  Weather shows which data loaded. Real conditions at road level can differ.
* **Sun and Moon** from the same ephemeris as Névé Globe. In Weather, drag the Sun along its
  daily track to set the starting time in UTC. Elevation is above the geometric horizon, azimuth
  clockwise from true north. The view accounts for the angle between true north and the map grid.
  Hills shade the road from a low Sun, and nearby trees, walls and riders cast moving shadows.
  If the weather records are unavailable, the app labels the sample weather and keeps the chosen sky.
* **Fields through the seasons** use the [2024 Crop Map of England](https://huggingface.co/datasets/pgodlews/neve-england-crome)
  on every ride date. Look for spring flowers on oilseed rape, ripening cereals and late-summer
  maize. Desktop labels point towards nearby crops. Mapped orchards can show blossom and fruit.
  Growth stages are illustrative and the game does not reconstruct annual rotations.
* **Beside the road**: dry-stone walls, hedges and fences from the map, summit boards, steep-hill signs,
  paint across the road at the foot and top of a climb, cattle grids that rattle, cattle grazing
  on gentler pasture and free-ranging sheep on the fells. Herds are illustrative.
* **Your own bike and rider**: one `.glb` file each, in an open format with template models, written
  so that somebody's AI agent can build one from photographs (`docs/KIT_FORMAT.md`). Friends still see
  the built-in figure.
* **Start anywhere**: at the foot of any timed climb; a close-up of the next 700 m; power coloured by
  training zone.
* **Sound**, all synthesised: wind, tyres, chain and freewheel, brakes, breathing, birds, a stream.

| Key | |
|---|---|
| Up, Down (or W, S) | more, less power (when no trainer is speaking) |
| Space | brake during a ride, play or pause a replay |
| V | view: behind the rider, from the saddle, further back |
| P | save a photo without instruments or name labels |
| B | bell |
| M | sound on and off |
| Esc | pause a ride or leave replay |

Useful addresses while developing: `?route=porlock`, `?s=5.3` starts 5.3 km along the road,
`?w=300` sets the power, `?ride` starts at once, `?day=2025-01-10T12:00` picks the day and hour
(UTC), `?room=ABCDE` joins a room.

## How it is put together

No build step: plain ES modules, three.js vendored. Run the tests with Node 22+ and `node --test tests/*.test.mjs`.

| | |
|---|---|
| `web/js/terrain.js`, `tile-worker.js` | three rings of streamed landscape (1 m, 4 m, 16 m), from Névé Flight; here the worker also returns each near tile's 1 m heights and the heights along a route |
| `web/js/route.js` | the road as a point every 0.5 m, with cleaned heights (bridges carried level, no impossible gradients), bends, climbs |
| `web/js/near.js` | within 160 m of the rider the ground is rebuilt at one height per metre, the road cut level into it, trees given leafy crowns |
| `web/js/walls.js`, `props.js` | walls, fences, signs, road paint, cattle grids, kilometre stones, sheep |
| `web/js/rider.js` | physics on a bike and on foot; the articulated bicycle, rider and walker |
| `web/js/kit.js` | your own bike and rider from a `.glb` file: the format is in `docs/KIT_FORMAT.md`, written so an AI agent can make one from photographs; `web/kit-preview.html` tries a file and hands out the template models |
| `web/js/game.js` | timed climbs, best times and ghosts, pacers, badges, totals (all in localStorage) |
| `web/js/sensors/` | Web Bluetooth (FTMS, power, speed and cadence, heart rate) and ANT+ over WebUSB (FE-C, power, heart rate) |
| `web/js/import.js`, `export.js`, `fit.js` | reading GPX, TCX, FIT, KML; writing FIT, TCX, GPX |
| `web/js/history.js` | the rides you have done, in IndexedDB; the trace of one to race against |
| `web/js/room.js`, `server/` | rooms: the browser side, and the relay that also serves the app |
| `web/js/sound.js` | the sound; `web/sound-preview.html` to audition and balance it |
| `web/js/hud.js`, `main.js` | readouts, menu, camera, the loop |
| `tools/make_route.py` | builds `web/routes/<id>.json` from the router and the PostGIS copy of OpenStreetMap on a configured SSH host (`tools/README.md`) |
| `Dockerfile`, `deploy/` | [Publish a Hugging Face Docker Space from GitHub](deploy/README.md) |

`web/data` holds the two background packs of Névé Flight (`ground50.nvpk`, `crops20.nvpk`).
It also contains a 20 m woodland classification for the areas around the English routes.
The [National Forest Inventory England 2024](https://www.arcgis.com/home/item.html?id=d62fd97664a64596844b9834c1737e46)
guides conifer, broadleaved, mixed and coppice forms. Individual species, shape and colour
are estimates. A group's location and height come from LiDAR. Mapped OSM forests in
regional packs use leaf-type tags when available. Weather and English survey tiles stream
from Hugging Face.

## What is real

Real: the shape of the ground to 1 m, the road line, where trees, walls, fences and buildings stand
and how tall they are, wind, cloud amount, temperature, the sun's position, the physics of power,
weight, slope and air.
Made up: colours and surfaces, the shape of each tree and roof, the width of the tarmac (estimated
per road), individual clouds, where the sheep are, the pacers.

## Not done yet

* Trying the trainer, strap and ANT+ stick for real; listening to and balancing the sound.
* Publishing the Space; a public lobby; best times shared between riders.
* Workouts (target-power intervals), more roads.
* Riders can still overlap and pass through one another. Road width is estimated. Pacers
  run locally, so friends in a room can see different pacers. Land shelter uses the neve-roads
  model without gusts or funnelling, with trees in leaf all year. Imported roads get a uniform 60%.
* The race courses have been checked by road names and distance, and a handful by eye; none against
  the organisers' own GPX files. Several stretches are inferred (each file says which). Buildings
  are plain blocks, and central London is the weakest scenery: bridges and underpasses confuse the
  ground model, which is why a flat marathon shows 200 m of climbing.
* A real treadmill or footpod has not been tried; racing the winner's own time as a pacer; a
  running figure that looks like a runner rather than a brisk walker.
* A real Blender, Mixamo or AI-made model has not been tried with the bike and rider format: only
  the templates and deliberately awkward variants of them.

## Historical courses

These courses are unofficial. We reconstructed them to the best of our knowledge
using OpenStreetMap and other publicly available information. Névé Motion has
no affiliation with or endorsement from race organisers, teams or athletes.
[Report a course error on GitHub](https://github.com/pgodlews/neve-motion/issues). Please include the course name
and a public source for the correction.

Event names identify the races being reconstructed. Routes are estimates and may differ
from the original course. The simulator uses fictional teams.

## Credits and licence

The project code is [MIT licensed](LICENSE). [Route and data notices](web/routes/README.md)
cover OpenStreetMap, terrain, land cover and weather. The free [Open-Meteo API](https://open-meteo.com/en/terms)
is for non-commercial use. Review the provider terms before hosting your own instance.
Third-party libraries retain their [vendor licences](web/vendor/) and
[WebAssembly notices](web/neve/wasm/LICENSE-THIRD-PARTY.txt). For simulation only.
