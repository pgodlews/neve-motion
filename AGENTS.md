# Working on Névé Motion

This is a browser game. A contributor should be able to run a solo ride from a checkout,
use the keyboard and build a region from public files. Preserve that path when adding features.
Read [the architecture guide](ARCHITECTURE.md) for ownership and data flow.

## Start here

* Run `git status -sb` and inspect the relevant diff first. Keep other work intact, including
  staged changes. Review the paths and diff you intend to commit. Keep unrelated changes separate.
* The client is plain ES modules in `web/`. Start `python3 serve.py` and open
  [Hardknott](http://127.0.0.1:8790/?route=hardknott&day=2026-11-01T12:00).
  There is no client install or build. Use a WebGL 2 browser. Remote terrain and weather need network access.
* For rooms or the full test suite use Node 22+ and `npm ci --prefix server` once.
  `node server/server.mjs` serves the game and relay at http://127.0.0.1:7860/.
* Use [the regional recipe](docs/REGIONS.md) for new landscapes. Keep raw extracts,
  private tracks and build caches outside `web/`. A new contributor can use the public
  example without access to the original English route builder's services.

## Choose a small change boundary

* Put location-specific facts in route metadata, map layers or the builder that owns them.
  Keep sampling rules in testable modules and pass the result to the renderer.
  A new region should rarely need a branch in the frame loop.
* Keep physics in metres, seconds, watts and fractional grade. Convert at the UI and file
  boundaries. Project through the route. Test both an English and a regional ride when
  changing coordinates, weather, lane placement or terrain.
* Run expensive raster and geometry work in the tile worker. Keep caches bounded. Check
  session and tile ownership when asynchronous results arrive. Free route and tile resources
  on replacement. Use stable world coordinates for procedural variation.
* Preserve keyboard controls, camera views, narrow layouts and reduced motion. Keep source
  labels accurate when falling back to samples or estimates. Add visible credits and a
  reproducible build recipe for new data. The code licence does not cover external datasets.
* Keep personal tracks, ride history and device readings local. Check [room messages](docs/MULTIPLAYER.md)
  and [device behaviour](docs/SENSORS.md) before changing either boundary. Exercise device
  changes with the simulator and identify anything that still needs hardware.
* Prefer the generator for generated data and the upstream source for vendored code.
  Review changes to `web/routes/`, `web/data/`, `web/neve/` and `web/vendor/` separately
  from routine client edits. Check that the runtime still reads existing packs and saves.

## Verify the change

Run targeted tests while iterating, then the relevant broader checks from the repository root.

```sh
node --test tests/region.test.mjs tests/land-weather.test.mjs
node --test tests/*.test.mjs
uv run --with rasterio --with numpy --with osmium python tools/test_region.py
git diff --check
```

The Python check covers the portable builder. Prefer small, offline fixtures for new tests.
For graphics, also check a real browser. Use the [repeatable scenes](ARCHITECTURE.md#visual-checks),
start riding, cycle views with V, change route and inspect the console. Compare the same
camera, time and distance before and after. Include the reproduction URL and what you
observed in the handoff. State which checks ran and which were unavailable.

## Match a photo to a bike or rider

When a rider asks for a customisation file from photos, use the repository's
[photo-to-rider skill](.agents/skills/photo-to-rider/SKILL.md). Return a validated
`my-ride.json` to the rider. Photo matching is a user file task and needs no code
change. Keep personal images and the generated files out of version control.

When extending the format, update [appearance.js](web/js/appearance.js), the studio,
the relay's allowed settings, the photo prompt and the skill together. Exercise partial
imports and older profiles with `node --test tests/appearance.test.mjs`.
