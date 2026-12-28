# Tools

For places outside England, see [Make my region work](../docs/REGIONS.md). The portable builder `make_region.py` needs no private services.

## make_route.py

Builds the route files in `web/routes/` from OpenStreetMap, using the router and the PostGIS copy of the map on
a remote machine. Set `NEVE_MOTION_OSM_HOST` to the SSH alias of a machine with read-only
access to those services. The script uses Python 3.9 or later and the standard library.

    python3 tools/make_route.py struggle     # one route, or several ids
    python3 tools/make_route.py --all        # every route in the table
    python3 tools/make_route.py --text       # only names, words and segments, without a network connection

`index.json` is rebuilt each time from the route files present.

To add a route, add an entry to `ROUTES`:

| field | meaning |
| --- | --- |
| `name`, `where`, `blurb`, `region`, `difficulty` | what the menu shows; difficulty is 1 to 5 |
| `kind` | `ride` or `hike` |
| `via` | waypoints, longitude then latitude. Put them on the road itself, away from junctions and car parks |
| `router` | `"ways"` for a ride on a road closed to cars or that OSRM leaves out (Great Dun Fell, Box Hill). Hikes always use it |
| `half` | half the width of the tarmac or path, metres, estimated by eye; written as `halfWidth` |
| `segments` | timed climbs: name, foot, top, a line of fact. The ends are moved to the nearest point of the line |
| `fixed` | `--all` keeps the line and roadside data of this route and refreshes only its words |

Rides go through OSRM, which knows only cars. The `ways` router finds the shortest way along the map's own
ways and takes no notice of one-way streets.

Read what it prints. It names the roads taken, with their lengths in km, and marks with `CHECK` a line that looks
like a detour, that runs within 6 m of an earlier part of itself (the page needs one nearest point of the road),
or that enters a 10 km square without LiDAR ground.

## Races and long courses: one file each

A race is described in its own file, `tools/races/<id>.json`, so that several can be worked on at once. Nothing in
`make_route.py` has to change. Build it like any route: `python3 tools/make_route.py <id>`. A course once built is
kept by `--all`; name it to build it again. Use the historical course name in the recipe.
The builder adds “Unofficial · ” to each course title in the route file and catalogue.

```json
{
 "id": "tdf-2014-stage-1",
 "name": "Tour de France 2014, Stage 1",
 "where": "Leeds to Harrogate, Yorkshire",
 "kind": "ride",
 "region": "Yorkshire Dales",
 "collection": "Bike races",
 "difficulty": 4,
 "blurb": "Two or three plain sentences about the course.",
 "half": 3,
 "race": {"event": "Tour de France", "year": 2014, "date": "2014-07-05", "start": "11:10", "km": 190.5, "sport": "cycling",
          "laps": null, "results": [{"who": "Marcel Kittel", "what": "stage winner", "time": "4:44:07"}],
          "note": "What differs from the real course, if anything."},
 "parts": [
  {"via": [[-1.5491, 53.8008], [-1.7, 53.9]]},
  {"via": [[-1.54, 53.99], [-1.52, 54.0], [-1.54, 53.99]], "times": 3, "router": "ways"}
 ],
 "segments": [["Côte de Buttertubs", [-2.19, 54.33], [-2.2, 54.36], "4.5 km at 6.8%, category 3"]],
 "sources": ["https://..."]
}
```

| field | meaning |
| --- | --- |
| `kind` | `ride`, `run` (a road race on foot) or `hike` (paths and fells: fell and trail races) |
| `collection` | the heading in the menu: `Bike races`, `Annual bike races`, `Hill climbs`, `Road running races`, `Fell and trail races` |
| `region` | where in England, as the other routes have it (`Yorkshire Dales`, `Lake District`, `London`, ...) |
| `via` | one piece through these waypoints; or use `parts` |
| `parts` | the course in pieces, laid end to end. Each has `via`, and may have `times` (a lap ridden that many times: its first and last waypoint must be the same place), `router` and `relation`. A part starts at the waypoint the one before ended on |
| `router` | `road`: OSRM, as a car would drive it, obeying one-way streets and closures. `ways`: the shortest way along the map's own ways, ignoring one-way streets; it reads every way in the box round the part's waypoints, so keep such parts to a few tens of km. Default: `road` for a ride, `ways` for `run` and `hike` |
| `as` | route it as another kind would go: a ride with `"as": "run"` may use the pedestrian streets, tracks and trunk roads that a road race is given on the day (a cobbled street against the traffic, a farm-track sector). For the whole course, or one part |
| `relation` | only along the ways of the OpenStreetMap route relation of this exact name (`South Downs Way`), for a trail that is mapped as one |
| `race` | what is known of the real race. `date` is race day (for a yearly event, one named edition), `start` its local start time, `km` the official distance, `results` who won and in what time. Leave out what you could not find in a source: never guess a time or a name |
| `segments` | the timed climbs or sectors: name, foot, top, a line of fact. Each end is moved to the nearest point of the line. On laps, give the place once: the page times every pass |
| `sources` | where the course and results were read. Kept here, not copied to the route file |

Waypoints. Put each one on the road or path itself, a little away from junctions, and use enough of them that the
router has no choice: every town the race went through, every named climb, both sides of a place where a shorter
road exists. Coordinates come from the map database, not from memory:

    ssh "$NEVE_MOTION_OSM_HOST" "docker exec -i osm-gis-1 psql -U postgres -d osm_gis -At" <<< "select name, place, round(ST_X(way)::numeric, 5), round(ST_Y(way)::numeric, 5) from uk_osm_point where name = 'Hawes' and place is not null;"

Tables `uk_osm_point`, `uk_osm_line` and `uk_osm_polygon` (osm2pgsql columns, `way` in longitude and latitude; route
relations are lines with a negative `osm_id`). The server is shared: read only, one query at a time, and bound each
query with a box (`way && ST_MakeEnvelope(west, south, east, north, 4326)`).

Reading the output. The tool prints the roads taken with their lengths, the built distance against `race.km`, and
`CHECK` lines. A course is right when the road names match the race's own description and the distance is within a
few per cent. `within 6 m of an earlier part of the line` is expected where a race laps a circuit or comes back the
way it went. `no LiDAR for <square>` means that stretch has no 1 m ground and will be drawn from the 50 m model.
## bake.mjs

Heights along a route are worked out beforehand and kept in its file, so the page does not have to survey the road
while you wait: a 200 km stage would take minutes. `make_route.py` writes a route without heights; then

    node tools/bake.mjs --missing      # every route that has no heights, or whose line has changed
    node tools/bake.mjs fred-whitton   # one route, or several
    node tools/bake.mjs --shelter --all  # only the wind shelter, for every route (or --heights)

reads the 1 m LiDAR ground under the line from Hugging Face (a few MB for a short road, about 40 MB for 200 km),
cleans it with the page's own code and writes `heights` (every 2 m, centimetres, differences), `climb`, `high`,
`steepest` and `surveyed` into the route file. Run `python3 tools/make_route.py --text` afterwards to bring the
climbing into `index.json`. A route without heights still works: the page surveys it as before.

It also writes `shelter`: how much of the wind at 10 m reaches the road from each of sixteen directions, every 20 m
(sixteen bytes a place, 200 = all of it, 255 = unknown; `web/js/shelter.js`). This is the directional shelter model of
[neve-roads](https://github.com/pgodlews/neve-roads) (`docs/wind.md`), and `sectors()` gives the same bytes as its
`exposure()` on the same land. It needs the ground, the first-return surface and the vegetation height 110 m to each
side of the line, so it reads more than the heights do: about 1 MB a kilometre. A route without `shelter`, or with one
made for another line, gets a uniform 60%.

## Woodland types in England

`uv run tools/woodland.py --cache ../ride-data/nfi-2024` rebuilds `web/data/woodland.bin`.
This is optional for contributors. The pack ships with the site. The script reads English
route geometry through Node, requests the [Forestry Commission layer](https://www.arcgis.com/home/item.html?id=d62fd97664a64596844b9834c1737e46)
by 10 km square and rasterises its interpreted forest types on a north-first 20 m grid.
Reuse the cache to resume. Use a different cache for a new data edition and update attribution
in both README and the game. © Forestry Commission copyright. Contains Ordnance Survey data
© Crown copyright and database right 2025. [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

The file begins with 9,101 little-endian unsigned 32-bit byte offsets. Slot
`floor(E / 10000) + 70 * floor(N / 10000)` runs from that offset up to the next.
Equal offsets mean no coverage. Each gzip stream expands to 500 × 500 bytes.
Classes follow `TYPES` in the builder. Zero includes unclassified or absent data.

## Check weather against UK observations

For example, compare the [approach to Hardknott](http://127.0.0.1:8790/?route=hardknott&s=6.08&day=2024-01-21T16:00)
with nearby measurements. From the root run

```sh
uv run --python 3.12 tools/check_weather.py 54.403 -3.185 2024-01-21T16:00Z --cache ../ride-data/weather
```

Arguments are latitude, longitude and time in UTC. The script caches publicly available
monthly, yearly and station files on first use. Use a fresh cache to refresh source data.
Compare against `ride.state.wx` in the browser console. The nearest station may be in
a different valley or at a very different height. The check reports context and does
not change game physics.

| Source | What the check reports |
|---|---|
| [HadUK-Grid](https://huggingface.co/datasets/pgodlews/neve-haduk-grid) | 1 km cell rainfall in mm over the 24 hours **starting** at 09:00 UTC on the given date. This may include time after the ride |
| [MIDAS Open](https://huggingface.co/datasets/pgodlews/midas-open-uk-wind) | Closest station with a usable mean at the preceding whole hour or the requested hour itself. Converts knots to m/s and retains the direction wind blows from. HCM and SYNOP hours end ten minutes before the stamp |
| [EA rainfall](https://huggingface.co/datasets/pgodlews/ea-rainfall-15min) | Millimetres in the quarter hour **ending** at the last quarter-hour mark. Tries up to four gauges within 50 km, skips missing and suspect readings and prints quality flags. Treat incomplete or unchecked values cautiously |

The [1 km radar](https://huggingface.co/datasets/pgodlews/neve-uk-rain-radar) in the browser
reports an instantaneous rate in mm/h. Comparing this directly with a gauge total or a daily
sum is misleading. For quantitative checks integrate valid rates over the same time interval
at the gauge location. Missing data must stay missing.

Sources include Environment Agency information © Environment Agency copyright and/or database
right and Met Office information © Crown copyright under the
[Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
Original datasets from CEDA include [HadUK-Grid v1.3.2.ceda](https://doi.org/10.5285/789b3065d74a4c948ab05d33556c86d0)
and [MIDAS Open UK mean wind v202607](https://doi.org/10.5285/c7393fdc2c974071a2efd7f8601b1bab).
See the in-game credits for the separate licences for radar.
