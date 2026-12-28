# Make my region work in Névé Motion

Build one ride from public files on your own computer. You need [uv](https://docs.astral.sh/uv/),
Python 3.11 or newer, and a browser with WebGL 2. The builder reads a local elevation raster
and a line. Add an OpenStreetMap extract for surrounding roads, buildings, woodland and water.
No British grid, PostGIS, private router or UK survey is required. Once built, a route works on
the static site. Weather still streams from Névé.

## First ride in Liechtenstein

Run these commands from the repository root. This example uses a single connected road,
[Planknerstrasse](https://www.openstreetmap.org/way/142596976), and about 42 MB of input.
The output goes in a separate directory so rebuilding or deleting it leaves the checkout clean.

```sh
mkdir -p ../ride-data
curl -fL https://download.geofabrik.de/europe/liechtenstein-latest.osm.pbf \
  -o ../ride-data/liechtenstein.osm.pbf
tile=Copernicus_DSM_COG_10_N47_00_E009_00_DEM
curl -fL "https://copernicus-dem-30m.s3.amazonaws.com/$tile/$tile.tif" \
  -o ../ride-data/n47.tif
uv run tools/make_region.py --id planken --name Planknerstrasse --region Liechtenstein \
  --osm ../ride-data/liechtenstein.osm.pbf --ways 142596976 \
  --dem ../ride-data/n47.tif --credit "Copernicus GLO-30 and OSM via Geofabrik, local preview" \
  --output ../ride-data/regions
python3 serve.py --regions ../ride-data/regions --port 8878
```

Open [the ride](http://127.0.0.1:8878/?route=region-planken) or choose Liechtenstein
under **Change route**. Expect roughly 1.8 km with about 167 m of modelled ascent. OSM edits
can split or rename a way. If that happens, inspect the live map and supply successive way IDs,
or export a new track. For a rebuild of the same ID add `--replace`.

## Substitute your own route

1. Get a [Geofabrik PBF](https://download.geofabrik.de/) for the area, or cut a local extract
   with complete ways. Include at least 1.5 km beyond the route for scenery. Only shareable data
   belongs in a published pack. A PBF is optional for a track with no roadside detail.
2. Choose a bare-earth DTM in metres if possible. Alternatives include national open GeoTIFFs,
   [Copernicus GLO-30 and GLO-90](https://registry.opendata.aws/copernicus-dem/) and georeferenced
   HGT tiles readable by GDAL. Use band one with its CRS and nodata metadata. Convert feet or
   scaled integer elevations first. A surface model can include rooftops and tree canopies.
   A 30 m grid cannot measure every bend, kerb, cutting or bridge.
3. Supply the line using `--ways 123 456 789` in connected endpoint order, or `--track road.gpx`
   for one GPX segment, GeoJSON LineString or metric Valhalla response. Way IDs select geometry
   without checking direction or cycle access. Use `--reverse` to start at the other end.
   Standard GPX and GeoJSON inputs use the DEM for heights. Remove private start and end points.
4. Set `--id` to a stable, unique lowercase slug, `--region` to the menu heading and `--name`
   to the route title. Use `--traffic left` in left-driving countries. The default is right.
   Choose `--kind ride`, `run` or `hike`.
5. Include enough terrain for the view. `--dem west.tif east.tif` mosaics adjacent files.
   `--margin` defaults to 8000 metres around the route bounds, minimum 2000. `--step` is the
   output cell spacing in metres, default 30. A smaller number does not recover missing detail.
   The builder stops on nodata. For coastlines use a land/sea mask to fill verified sea cells
   before building, never fill arbitrary voids with zero.

For example, with a prepared local raster and your own line, run

```sh
uv run tools/make_region.py --id ridge --region "My region" --name "Ridge road" \
  --track ridge.gpx --osm district.osm.pbf --traffic left --kind ride \
  --dem district.tif --step 20 --margin 5000 --credit "Replace with required source notices" \
  --output ../ride-data/regions
```

## Use an existing Valhalla graph

[Valhalla](https://github.com/valhalla/valhalla/blob/master/docs/docs/concepts/elevation.md)
can store sampled heights on edges when its graph is built with elevation data.
Its [route API](https://valhalla.github.io/valhalla/api/turn-by-turn/api-reference/) returns
a profile on each leg when asked. The separate `/height` service samples input coordinates.
With your own elevation-enabled instance, save a native JSON response with default polyline6
geometry, kilometre units and an interval in metres.

```sh
curl -fS http://localhost:8002/route -H 'Content-Type: application/json' \
  -d '{"locations":[{"lat":47.170557,"lon":9.517370},{"lat":47.175456,"lon":9.536991}],"costing":"bicycle","units":"kilometers","elevation_interval":30}' \
  -o ../ride-data/trip.json
```

Use `--track ../ride-data/trip.json` in place of `--ways 142596976`. Check that the route
actually follows the intended road. Névé Motion interpolates these samples along the line, keeps its
grade limits and uses the raster on both sides. Use a compatible vertical datum to avoid a
deep trench or embankment. A graph without elevations can still supply a line exported to GPX.

## Grow a collection and publish it

Repeat the build with a fresh ID for each road. Group them by area using `--region`. For a country
use several small extracts and a catalogue of routes. This is a route-based game. It does not
build a countrywide navigable routing graph or fetch elevation automatically for arbitrary tracks.
Browser file import alone still uses the English survey.

* The local north-up grid uses WGS84 metres per degree at the centre. Keep each route within
  80 km per axis, 200 km total, 5 million output cells, ±85° latitude and away from the date line.
  Split long routes, especially at high latitudes. Each worker receives a copy of the local pack.
* `index.json` lists the routes. Each `region-<id>/` contains metadata and the line in
  `route.json`, projected OSM ways in `osm.json` and north-first signed little-endian
  centimetres in `ground.bin`. The terrain and rider sample the same grid. Two moving averages
  reduce steep jumps on coarse surfaces. The farthest landscape tiles extend edge values.
* Check route length, ascent and steepest 50 m against independent survey points or a known
  profile. Inspect crossings, tunnels and switchbacks in the game. Closed OSM ways supply buildings
  and land cover. Complex multipolygon relations and bridge decks need additional preparation.
  The standard wind exposure applies without a separately baked shelter table.
* Publish the **contents** of the generated regions directory under `web/regions/`, preserving any
  other entries. Omitting `--output` builds into that directory directly. Deploy the index and all
  referenced files together. Serve only the generated data, keeping original tracks and credentials
  elsewhere. Commit route packs only when you intend to distribute their data.

## Data credits

The MIT code licence does not relicense input data. Keep the retrieval date, version, URL, vertical
datum, attribution, licence and edits for every layer. The game shows `--credit` in Data and credits.
The example's short label is for local testing. Before distribution include the source's full
required notices there and in the data package.

* Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0.
  Keep attribution visible and make the derivative database available under the applicable terms.
  The example extract comes from [Geofabrik](https://download.geofabrik.de/europe/liechtenstein/).
* For adapted Copernicus rasters, copy the corresponding modified-product acknowledgement
  and liability notice from the [official terms](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)
  and the linked ESA licence. Check the applicable edition for GLO-30 or GLO-90.

Run the offline checks with `node --test tests/region.test.mjs` and
`uv run --with rasterio --with numpy --with osmium python tools/test_region.py`.

## Which fields are grazed?

Inspect an OSM extract before designing local scenery. For example, check the area around
Hardknott and Wrynose using [Geofabrik’s Cumbria extract](https://download.geofabrik.de/europe/united-kingdom/england/cumbria.html).

```sh
mkdir -p ../ride-data
curl -fL https://download.geofabrik.de/europe/united-kingdom/england/cumbria-latest.osm.pbf \
  -o ../ride-data/cumbria.osm.pbf
uv run tools/fields.py ../ride-data/cumbria.osm.pbf --bbox -3.30 54.38 -3.06 54.44 \
  --geojson ../ride-data/hardknott-fields.geojson
```

Open the new GeoJSON in QGIS and colour by `animal`. Omit `--geojson` for counts alone.
The optional longitude/latitude box tests bounding box overlap. The tool checks closed meadow
and animal-keeping ways, plus farmland with animal tags. It skips relations and incomplete ways.
Counts are of mapped ways, which can overlap or subdivide a field. Animal values are raw tags
and can be ambiguous. Credit OSM when sharing the result.

* [Pasture](https://wiki.openstreetmap.org/wiki/Tag:meadow%3Dpasture) indicates grazing.
  A plain meadow may be cut for hay. Look for `animal=sheep` or
  [`animal_keeping`](https://wiki.openstreetmap.org/wiki/Key:animal_keeping) for the type.
  Regional builds preserve this evidence under `properties.field` in the OSM layer.
* The [Crop Map of England](https://www.data.gov.uk/dataset/0f52fe52-80f6-4aa7-bee2-afb9a320f631/crop-map-of-england-crome-2024)
  identifies grass and crops. Névé Motion’s 20 m grid resamples the 2024 map. It cannot resolve exact
  field boundaries, rotations or whether a field is stocked on the date of a ride.
* [Defra livestock maps](https://assets.publishing.service.gov.uk/media/6426fec9fbe620000f17da9f/structure-england-livestock-maps-31mar23.pdf)
  describe regional densities. Use those to inform a regional model only. For individual
  fields, keep dated local observations separate from inferred scenery.

### Free-ranging flocks

A local observation can fill a gap in the map. For example, Hardknott and Wrynose have
reports of sheep roaming the open fell. We used the cattle grids near 4.2 km and 13.85 km
as approximate limits for denser flocks on that ride. The positions and numbers are simulated.
These markers indicate a change in scenery and do not establish grazing rights.

For a regional build add `--open-sheep 1200 4800` for the stretch from 1.2 to 4.8 km.
Repeat for separate stretches. Measure in metres from the start **after** any reversal.
The route stores these intervals as `"openSheep": [[1200,4800]]`. Keep a note of the observation
and review the distances when editing the line.

A mapped sheep or cattle tag selects the animal. Other named animals leave the field empty.
On unlabelled meadow, pasture or English crop-map grass, the game estimates a mix of animals
and empty patches. Cattle favour gentler, lower ground. Fewer herds appear in winter.
Open stretches favour sheep and add heath and regional grassland. A bare DEM supplies no
grazing evidence. Both paths screen for roads, water, buildings and vegetation, with the
limitations of the source maps. Adjust the estimates in [grazing.js](../web/js/grazing.js).
