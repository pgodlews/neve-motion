# Create a track in England

Open [Névé Motion](http://127.0.0.1:8790/?route=hardknott&day=2026-11-01T12:00)
and choose **Change route → Create track**.

1. Tap a road or search for a town or village. Pick a result to set **A**, the start.
   Coordinates work too. Enter latitude first, for example `54.394998, -3.274519`.
2. Pick **B**, the finish, the same way. Try `54.420743, -3.076241` for a ride
   over Hardknott and Wrynose.
3. Each further selection inserts a numbered stop before B. Drag markers, select a
   row's name to replace its pin, or use the arrows to reorder pins. **Reverse**
   recalculates the track in the opposite direction. **Fit track** shows the whole line.
4. Review the line and distance, optionally enter a name, then **Save & select track**.
   Névé Motion samples the English terrain for the elevation profile. The smoothed ride
   distance can differ slightly from the preview.
5. Find the track under **Your own roads** in **Roads and climbs**. **Edit track**
   reopens the pins. Changing the road line saves a new track so the old road and
   its times remain available. Saving the same line updates its name and pins.

The graph uses the OSRM **car** profile. It may include motorways and omit cycle paths.
Use it only for virtual rides. The track must be 300 m to 200 km long. Pins snap to
roads within 500 m. A dashed line shows the gap. Each leg starts a new search, so
a stop can turn the rider around. Watch for warnings about retracing a road.

## Data and privacy

Names, coordinates, routing and saves stay in the browser. The map loads visible
OpenStreetMap tiles and the worker downloads road cells around each leg, so tile
providers can see the areas requested. The full settlement list downloads once
per editor session. No geocoding or routing service receives the search text or
list of pins. Custom tracks use the local route store described in [Ride files](FILES.md)
and are for solo play. Clearing site data removes them.

[Leaflet](https://leafletjs.com/) displays map tiles from OpenStreetMap. The
[Névé Roads](https://github.com/pgodlews/neve-roads) settlement index and
[England road graph](https://huggingface.co/datasets/pgodlews/neve-roads-england)
are derived from © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
ODbL 1.0. Contains Environment Agency information © Environment Agency copyright
and/or database right 2022. All rights reserved. Licensed under the
[Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

## Reproduce the data and check routing

No local graph build or OSRM service is needed. [The worker](../web/js/track-routing.js)
uses the same NRT1 catalogue and revision as the upstream downloader. To inspect
the public Leeds example from a temporary directory, run

```sh
roads=git+https://github.com/pgodlews/neve-roads.git@cee42074ce06d8903932e8c172ef9105a6064a97
uvx --from "$roads" neve-roads download leeds.nrb --bbox -1.65 53.73 -1.45 53.87
uvx --from "$roads" neve-roads inspect leeds.nrb
```

See the upstream [graph recipe](https://github.com/pgodlews/neve-roads#build-a-graph)
and [tile and settlement exports](https://github.com/pgodlews/neve-roads/blob/main/docs/tiles.md)
for rebuilding from raw sources. No extracts or graph tiles ship with the game.

The worker checks tile digests, decodes directed states and runs A* by distance
through allowed turns. Ferries are excluded. To bound memory and downloads, searches
use a corridor around the leg and retry with a wider one if disconnected. The
result can miss a shorter detour outside that corridor. If a search exceeds the
tile budget or misses a connection, add a pin along the intended detour.
Run `node --test tests/track.test.mjs` for offline fixtures.

The vendored JavaScript files are ES modules built with esbuild 0.28.2
(`--minify --format=esm`) from Leaflet 1.9.4 `dist/leaflet-src.esm.js`
and fzstd 0.1.1 `esm/index.mjs`. Leaflet's CSS and images come from the same
distribution. See the [Leaflet licence](../web/vendor/leaflet/LICENSE.txt)
and [fzstd licence](../web/vendor/FZSTD-LICENSE.txt).
