# How Névé Motion works

The browser owns the simulation and the scene. A ride follows one prepared line. The ground
streams around the rider, so the game can start before the whole landscape is available.
The optional Node process serves the same files and relays room messages.

```mermaid
flowchart LR
    English[English catalogue or local track] --> Route
    Pack[Regional catalogue and DEM] --> Route
    Route --> Sim[Ride simulation]
    Pack --> Worker[Tile workers]
    Maps[Survey, land cover and OSM] --> Worker
    Worker --> Terrain[Terrain and near patch]
    Weather[Weather and astronomy] --> Sim
    Weather --> View[Scene and HUD]
    Devices[Keyboard or sensors] --> Sim
    Sim --> View
    Terrain --> View
    Sim --> Save[Local history and export]
    Sim <--> Rooms[Optional room client]
```

## Where to customise

| Goal | Start here | Check |
|---|---|---|
| Add a local ride | [Regional recipe](docs/REGIONS.md), [builder](tools/make_region.py), [pack reader](web/js/region.js) | Compare distance, ascent, a bend and a known crossing |
| Change roadside scenery | [Props](web/js/props.js), [walls](web/js/walls.js), [grazing](web/js/grazing.js), [livestock](web/js/livestock.js) | Ride past the objects and across a tile edge |
| Change vegetation | [Woodland](web/js/woodland.js), [grass](web/js/grass.js), [crops](web/js/crops.js), [colours](web/js/colours.js) | Compare winter and summer at the same location |
| Change the sky | [Astronomy](web/js/moon.js), [sky](web/js/sky.js), [shared lighting](web/js/shade.js) | Try dawn, noon and night. Check terrain shadows |
| Change weather data | [Hourly sampler](web/js/land-weather.js), [conditions](web/js/weather.js), [range reader](web/js/io.js) | Check coastlines, UTC midnight and a missing day |
| Edit the built-in rider or bike | [Studio](web/js/studio.js), [look settings and imports](web/js/appearance.js), [model](web/js/rider.js) | Test a partial photo import, rotate and pedal, cancel and save, then reload and ride |
| Fit custom 3D models | [Kit contract](docs/KIT_FORMAT.md), [preview](web/kit-preview.html), [model and motion](web/js/rider.js) | Check pedal, hand and saddle alignment in motion |
| Change the interface | [HTML](web/index.html), [CSS](web/style.css), [HUD](web/js/hud.js), [controller](web/js/main.js) | Check keyboard focus, phone layout and all cameras |
| Change the sound mix | [Sound](web/js/sound.js), [preview](web/sound-preview.html) | Test muting, a stop and a restart |
| Change competition or devices | [Game](web/js/game.js), [shelter](web/js/shelter.js), [sensors](docs/SENSORS.md), [rooms](docs/MULTIPLAYER.md) | Compare the solo keyboard ride, simulator and room clients |

## One ride from load to finish

1. [main.js](web/js/main.js) loads the route catalogues and calls `begin()`. The session
   number identifies the current selection. After a slow fetch, check that the selection
   is still current before touching the screen or installing weather or a profile.
2. [Route](web/js/route.js) smooths and resamples the line every 0.5 m. A matching baked
   profile can be used immediately. Otherwise heights arrive in sections from the survey
   worker or from the regional pack. Check `route.ready` against `route.n` before using
   whole-course summaries. Rebuild height and shelter tables after changing the line.
3. `advance()` limits elapsed time to half a second. `tick()` reads inputs, samples the
   route and wind, advances the rider in steps of at most 20 ms and updates the game and
   recording. A hidden tab can advance without drawing. Keep scoring independent of frame rate.
4. `paint()` positions the camera, rider, landscape and props, sets shared uniforms and draws.
   `report()` handles slower readouts. Use the simulated clock for sky and weather. The
   recording uses real timestamps so an historical replay exports as today's activity.
5. Preferences and best times use localStorage. [History](web/js/history.js) uses IndexedDB.
   Keep route IDs stable for comparable rides. Preserve existing saves when adding fields.
   [File import and export](docs/FILES.md) and [multiplayer](docs/MULTIPLAYER.md) describe
   separate boundaries. Local browser imports currently depend on English terrain.

## Coordinate and unit contracts

| Boundary | Convention |
|---|---|
| Route JSON and GeoJSON | `[longitude, latitude]` in degrees |
| `route.project(lat, lon)` / `route.toWGS(E, N)` | Projected metres / `[latitude, longitude]`. England uses the British National Grid. Regional packs use their own north-up grid |
| `route.at(s, out)` | Distance `s` in metres. Mutates and returns `out`. `E,N` locate the centreline, `z` is height, `hx,hy` point forward and `grade=0.08` means 8% |
| Lateral offsets | Positive to the rider's left along `(-hy,hx)`. `trafficSide` is +1 for left, −1 for right |
| Three.js world | `(E-E0, z, N0-N)`. Rebase world positions with the origin. Retain full map coordinates for sampling |
| Terrain arrays | Tile keys use the south-west corner. Raster rows start at the north. Regional `ground.bin` uses signed little-endian centimetres. Near tile heights are unsigned centimetres above `fineLo` |
| Time and motion | UTC milliseconds for dates, seconds for physics, m/s for speed, watts for power. The URL's `s` uses kilometres |
| Weather | `T` and `Td` in °C, `w10` east and north in m/s, `rain` in mm/h, `snow` in mm water equivalent, `surfacePa` in Pa, `msl` in hPa |

For example, to inspect a point 50 m ahead in the browser console, use

```js
const point = ride.route.at(Math.min(ride.route.length, ride.rider.s + 50))
const [lat, lon] = ride.route.toWGS(point.E, point.N)
console.table({ lat, lon, metres: point.z, gradientPercent: 100 * point.grade })
```

## Adding a scenery layer

[Terrain](web/js/terrain.js) schedules 1, 4 and 16 km tiles. Each has a 1000 × 1000 texture.
The corresponding mesh spacings are 4, 50 and 100 m. [Near](web/js/near.js) rebuilds a
1 m mesh around the rider, cuts the road into it and places nearby vegetation. Mesh density
does not improve the accuracy of a coarse source DEM.

Follow the path of the woodland layer for a new survey or land class.

1. Prepare data outside the browser. [woodland.py](tools/woodland.py) clips to the route
   area and compresses squares independently. Document source, licence, year, resolution,
   orientation and the value for missing data. Keep the original downloads outside the site.
2. Sample in [tile-worker.js](web/js/tile-worker.js). For regional packs extend the
   [builder](tools/make_region.py) and `localFeatures()` to expose the same properties.
   A regional easting can coincide with an English one. Select the provider before sampling.
3. Return a typed array in the tile result and add its buffer to the transfer list.
   `Terrain.done()` checks the job ID and epoch. Profile replies have their own key.
   Bound caches and release textures, geometries and references when the tile is dropped.
4. Reuse the same classification for distant silhouettes, close geometry and shadows.
   Seed variation from map coordinates so a route reload preserves individual objects.
   Keep a missing layer usable. A missing woodland square still permits a LiDAR crown.
5. Test the classifier without WebGL. Check a known square, an empty square and a boundary.
   The [grazing tests](tests/grazing.test.mjs) show how to test orientation and exclusions.

For a simpler addition such as a roadside marker, use `Props.place(object, s, offset)`
when the route is ready. It handles the local origin, orientation and seating as terrain
arrives. Use instancing for repeated objects. For a route-specific observation, see the
[open grazing example](docs/REGIONS.md#free-ranging-flocks).

## Weather and light

The [ERA5-Land packs](https://huggingface.co/datasets/pgodlews/neve-era5-land) used by Névé
Globe supply hourly surface fields. The reader fetches chunks by byte range, decodes them
with the vendored Névé WebAssembly modules and interpolates valid neighbours. ERA5 supplies
atmospheric fields and fills gaps when available. `conditions()` converts units once.
`wx.fromLand` identifies the land fields. Check `wx.estimatedCloud` and `wx.source` when
comparing a scene to a historical report. A labelled sample keeps the game usable on failure.

On English routes [radar.js](web/js/radar.js) samples the 1 km Met Office cell containing
the rider. A valid scan replaces rain only. The original rate remains in `wx.hourlyRain`.
Scans are five or fifteen minutes apart. Missing cells and unavailable dates keep the
hourly estimate. See [weather checks](tools/README.md#check-weather-against-uk-observations)
to compare the scene with daily totals, gauges and wind stations.

The Sun and Moon use the rider's geographic position and simulated UTC time. English lighting
accounts for grid convergence. A missing weather pack leaves the astronomical time intact.
The terrain worker bakes distant shading and nearby objects use moving shadows.

## Visual checks

Start `python3 serve.py`. These links fix the position and weather time. Allow the near
tiles to load, then start riding and press V. An exact screenshot can vary with GPU and
data availability.

* [Hardknott in November](http://127.0.0.1:8790/?route=hardknott&day=2026-11-01T12:00)
  checks the sky, atmospheric perspective, deciduous trees and shrubs.
* [Porlock in January](http://127.0.0.1:8790/?route=porlock&s=7.6&day=2025-01-10T12:00)
  checks evergreen crowns and shadows close to the road.
* [Wrynose in July](http://127.0.0.1:8790/?route=hardknott&s=11.15&day=2025-07-10T15:00)
  checks grazing, slopes and long sight lines.
* [Lincoln in May](http://127.0.0.1:8790/?route=tob-2026-lincoln&s=84.95&day=2024-05-04T12:00)
  and [July](http://127.0.0.1:8790/?route=tob-2026-lincoln&s=9.5&day=2024-07-19T15:00)
  check flowering oilseed rape and ripening wheat. During the ride, desktop crop labels require
  a majority of nine samples on one side. CROME 2024 supplies land cover for all years.
  The seasonal curves in `season()` are visual estimates. Only mapped orchards get fruit.
* Build [Planknerstrasse](docs/REGIONS.md#first-ride-in-liechtenstein) and use the preview
  server in that recipe. Switch back to England while loading. Check for stale terrain,
  traffic side, sun position and the data credits.

Inspect `ride.state` for weather, solar position, missing tiles and errors. Use
`ride.renderer.info.render` for draw counts. A server for `web/` must serve ES modules
and WebAssembly with correct MIME types and support byte ranges. Check a pack request for
HTTP 206 and Content-Range. A static site supports solo play. The included
[server](server/server.mjs) adds `/healthz` and `/ws` with in-memory rooms.
