# Pro Race Planner

Run `python3 serve.py` and open [Hardknott in the planner](http://127.0.0.1:8790/planner.html?route=hardknott).
The planner has its own page, worker and replay frame. The workout page still starts at
[/](http://127.0.0.1:8790/). Both pages import the same motion equations, road model,
wind shelter and peloton model. The planner never starts a workout, reads history,
joins a room or contacts a trainer.

Keep these entry points together while the interfaces are evolving. A separate release
can package the maths modules and route files later. The workout renderer re-exports the
unchanged `Rider` and `GEARS` from [rider-physics.js](../web/js/rider-physics.js).
The modelling code imports that module directly and uses [peloton.js](../web/js/peloton.js)
from the peloton work. Include both when distributing a checkout.

## Try a controlled experiment

1. Select a team to analyse. The pencil edits any squad without changing that selection.
   Set the size, choose the puller and edit every rider. The first leader is protected,
   or the first rider if no leader is assigned. Role defaults are applied on request.
2. **Add random rival** creates a fictional squad. In **When racing as a rival**, choose
   **Random** to sample one tactic per team per seed, choose a named tactic to hold it
   fixed, or select **Custom** to use the numbers in **Custom team tactics**. The
   analysed team always starts with its own custom numbers. Distances count down to
   the finish. Zero disables that trigger. See [the playbook](../web/planner/tactics.js)
   for the exact rules for early breaks, covering attacks, sprint trains, late attacks
   and high tempo. These are heuristic examples of road tactics.
3. For full control use custom opponents and clear **Vary form, wind and start order**.
   For a matched trial with uncertainty, leave variation on and keep the seed, roster
   and team order fixed. Random tactic draws are independent of form and weather draws.
   **Team plans** shows the actual choices for the replayed seed.
4. **Single race** runs the field plus a separate sprint-train comparison.
   **Solo pacing** times five effort policies and checks the fastest at 20 ms.
   **Equipment search** holds each rider's chosen solo policy fixed and ranks the current
   bike against bike and gearing combinations. TT candidates are in a separate class.
   Positive deltas are slower. Low or high gear limits lasting more than 25 m are listed.
   **Use best setups** updates the roster for the next simulation.
5. **Strategy search** compares four parameter sets on matched seeds. It ranks by
   team wins, then mean best place and leader gap. Protecting time prioritises the
   leader's gap. A breakaway objective prioritises 30 continuous seconds in the front
   group with at most half the active riders before the final sprint. The JSON includes
   the outcomes of each trial. Repeated identical races add no evidence.
6. In **Ghost comparison** select two first-seed traces. The default follows the
   selected team's leader. The split view scales to keep both visible. Finish difference
   is reference time minus ghost time. **Pin this rider as ghost** keeps one trace in
   memory while you edit and rerun on that route. Pinned runs can have different
   conditions. A route change clears the pin. **2D replay** follows the moving group
   with an exaggerated road width. **3D replay** uses the existing bikes, sky, terrain
   and cameras. Press V to switch views. A cyan ghost can be offset visually for clarity.
   Replays read saved positions and have no role in the physics.

The course map uses the bundled OS Terrain 50 on smaller English courses. The line
and elevation are available without the relief layer. Select **Show efforts** to
colour the line by the followed rider's simulated effort. Imported tracks use the local
file reader, a local tangent grid and distance-interpolated elevations. No elevation
means a labelled flat estimate. Without shelter data the wind share is 60%.
Private tracks use manual conditions and a road-only replay. Neither tracks nor
profile recordings are uploaded. Exported files can reveal personal data.

For catalogue routes, [ERA5-Land and ERA5](https://huggingface.co/datasets/pgodlews/neve-era5-land)
supply historical conditions. [Open-Meteo](https://open-meteo.com/en/docs) supplies
the forecast for the course start in UTC, using the containing hour. Both use one
snapshot for the course. A failed request falls back to labelled sample weather.
The replay weather strip includes the first seed's perturbation when enabled.

## Maths and data analysis

Node 22+ runs the simulation without a browser, WebGL, Three.js or npm packages.
Use the same [analysis module](../web/planner/analysis.js) from a notebook bridge,
a script or the browser worker. Results are model estimates.

```sh
node tools/plan_race.mjs --example > /tmp/field.json
node tools/plan_race.mjs --route hardknott --input /tmp/field.json --trials 12 > /tmp/finishes.jsonl
node tools/plan_race.mjs --route bank-road --input /tmp/field.json --trials 2 --trace > /tmp/samples.jsonl
node tools/plan_race.mjs --route hardknott --input /tmp/field.json --job search > /tmp/search.json
```

The default batch streams one JSON record per finisher per seed. With `--trace`
it streams one row per recorded sample. Use `--dt 0.02` for a smaller batch time
step. The other jobs are `race`, `solo`, `equipment` and `search`. A browser JSON export
is also a valid input. Supply the original private GPX, TCX or FIT using `--route`,
or pass a regional pack's `route.json` alongside its `ground.bin`. Batch mode uses
the supplied weather fields and makes no weather requests.

```js
import { readFileSync } from "node:fs";
import { Route, batch, example } from "./web/planner/analysis.js";

const route = new Route(JSON.parse(readFileSync("web/routes/hardknott.json")));
const scenario = example();
scenario.teams[1].rivalMode = "Custom";
scenario.teams[1].plan.attack = 7.4;
for (const r of batch(route, scenario, [42, 43])) {
  console.log(r.seed, r.teamName, r.name, r.time, r.place, r.tactic);
}
```

```python
import pandas as pd
rides = pd.read_json("/tmp/finishes.jsonl", lines=True)
print(rides.groupby(["seed", "teamName"]).place.min().eq(1).groupby("teamName").mean())
```

Rider and team indices start at zero. Finish place starts at one. Finish gaps are
seconds to the winner. Trace gaps are metres to the front of the active field.
Trace fields include elapsed seconds `t`, road metres `s` (negative behind the start),
left offset `lane`, speed `v` in m/s, crank power `power` in watts, remaining reserve
`w` in joules, cadence `rpm`, gear, group, fractional grade and drag saving `draft`.
Sampling starts at 1 Hz and thins on long or crowded courses. Match samples across
trials with the seed, team and rider indices. A clock time can fall between samples.

## What the estimates mean

- [Config](../web/planner/config.js) and [presets](../web/planner/presets.js) hold
  assumptions and editable starting values. W′ drains above CP. Refill below CP is
  bounded by both missing capacity and foregone work. Heat and work reduce CP and W′.
  The curve and the cadence, durability, heat and equipment coefficients are exploratory.
  Individual recovery needs calibration, as discussed in [this study of high-performance cyclists](https://pubmed.ncbi.nlm.nih.gov/29035607/).
- A measured CdA replaces the complete estimate, including bike and position effects.
  A 1× saving is subtracted from a ready-to-ride 2× baseline. Set both savings to
  zero for an already adjusted bike. A profile import uses recorded watts and median
  cadence where available. Short or non-maximal files can bias the estimates.
  GPS inference ignores acceleration, braking and drafting. It cannot identify W′ or
  recovery reliably. Review the values before using them.
- The drag checks use approximate formations. The simulated 121-rider diamond
  reaches about 7.8% of solo drag in its deepest shelter. Compare the dense cases in
  [Blocken et al.](https://doi.org/10.1016/j.jweia.2018.06.011).
  A planner-only high-yaw gain ramps from zero at 30° to 22% at 50°. A three-rider
  stagger with 0.65 m longitudinal and 0.8 m lateral steps and a fourth rider 1.95 m
  back at the edge targets about 30% and 100% remaining drag at 50°.
  [The wind tunnel study](https://doi.org/10.1007/s42452-021-04233-z) informs these
  targets. These are calibration cases. Different spacings and yaw angles need
  independent checks.
- On the default Hardknott solo scenario the same policy took 1826.9 s at 200 ms
  and 1823.1 s at 20 ms. The London prologue differed by 1.4 s, Bank Road by 0.1 s.
  The nine-rider Hardknott example at seed 42 produced the same winner, with about
  12 s difference and a different order behind. Small changes in position can alter
  who catches a wheel. Win frequencies are conditional on the opponents and assumptions.

### Recorded ride check

Download the [public Edge 810 / Vector example](https://github.com/dtcooper/python-fitparse/blob/d88bb6997138c38d0c578aeaaf4108df0711d1f6/tests/files/Edge810-Vector-2013-08-16-15-35-10.fit)
outside the checkout. It is excluded from the automated tests.

```sh
curl -fL https://raw.githubusercontent.com/dtcooper/python-fitparse/d88bb6997138c38d0c578aeaaf4108df0711d1f6/tests/files/Edge810-Vector-2013-08-16-15-35-10.fit -o /tmp/edge.fit
node tools/check_planner.mjs /tmp/edge.fit
```

The check reconstructs 41,378.5 m from the recorded GPS and altitude. It requests
the recorded 1 Hz crank power by elapsed second, subject to model limits. It assumes
the default 68 kg leader, 8 kg bike, 20 °C, calm air and 1013 hPa. The file took
4699 s. The model finished in 4145.2 s at 200 ms and 4144.6 s at 20 ms. The first
estimate is **553.8 s early (11.8%)**. The faster model reaches the finish before
the power file ends. Rider mass, CdA, wind, stops, braking and group context are
unverified. This one check cannot establish real race accuracy.

The [public ride calibration study](PLANNER_CALIBRATION.md) revisits this
error using airport observations, historical ERA5 weather and 13 additional
rides. The offline fit leaves game and planner defaults unchanged.

The [group validation study](GROUP_VALIDATION.md) tests three- and four-rider
lines, rotating team pursuits and crosswind shelter. It includes separate
before-race and halfway forecasts on 2025 World Championship splits.
