# Can these ride files separate drag, rolling resistance, drafting and braking?

**Keep the previous personal profile as the default.** Across 145 continuous
test rides, freeing rolling resistance and adding both behavioral rules
increased mean absolute timing error from 5.91% to 7.04%. The paired
increase was 1.14 percentage points (95% rider bootstrap interval 0.27–2.09).
The more complex model fit training sections better and predicted later
rides worse.

## Experiment

The [previous study](RIDER_VALIDATION.md) used five days per rider to fit
a single effective drag area (CdA) with rolling resistance (Crr) fixed
at 0.004. We repeated those splits for 18 [GCclean](https://huggingface.co/datasets/GoldenCheetah/gcclean)
riders and four [Lemaître](https://zenodo.org/records/1202440) riders. All
previous-model test metrics matched the saved results exactly. We then
froze the new rules and used the next GCclean shard, which provided another
11 riders. In total we used 330 rides, 165 for calibration and 165 for testing.

Every model receives the same recorded power, course, rider weight and
8 kg bike. GCclean withholds GPS so we use elevation over distance, no
turns and calm air. The GPS rides use the original reconstructed geometry
and [ERA5 historical weather](https://open-meteo.com/en/docs/historical-weather-api).
No rider position relative to a group, direct airspeed or brake pressure
was available. As before, annual GCclean weight is treated as known.

## Predictions on later rides

The first three columns are **mean absolute timing errors at 75% of
the route**. All runs reached that checkpoint before the power ended.
The last column is **mean five-minute distance error** across the GPS
rides, which have recording gaps. Each ride contributes equally. Lower is
better. The two metrics should be interpreted separately.

| Calibration | Original 90 | New 55 | All 145 | GPS 20 |
|---|---:|---:|---:|---:|
| Previous personal CdA, fixed Crr | 5.49% | 6.59% | 5.91% | 6.73% |
| Fixed Crr + extra brake | 5.48% | 6.71% | 5.95% | 6.63% |
| Fixed Crr + shelter | 5.47% | 6.41% | 5.83% | 6.98% |
| Fixed Crr + both | 5.46% | 6.49% | 5.85% | 6.82% |
| Fit CdA and Crr | 6.84% | 6.77% | 6.81% | 6.60% |
| Fit both, prefer Crr near 0.004 for near ties | 6.46% | 6.44% | 6.45% | 6.73% |
| Fit CdA and Crr + extra brake | 7.31% | 6.91% | 7.16% | 6.49% |
| Fit CdA and Crr + shelter | 6.71% | 6.78% | 6.73% | 6.79% |
| Fit CdA and Crr + both | 7.16% | 6.84% | 7.04% | 6.61% |

* With fixed Crr, the shelter rule improved timing by 0.08 percentage
  points on average (95% interval −0.02 to +0.19). It helped 11 riders,
  hurt four and made no difference for 14. Adding both rules with fixed Crr
  improved the mean by 0.05 points (−0.13 to +0.23).
* The full model increased median timing error from 2.66% to 3.17%.
  The number of rides within 5% fell from 96 to 91. It helped nine riders
  and hurt 19, with one tie.
* Across the 358 GPS blocks, the full model improved mean error by 0.11
  points (−0.07 to +0.30). Fitting Crr and adding only the brake rule gave
  the lowest mean in that column. There were only four riders.
  Intervals use 10,000 paired rider resamples, seed 42, without adjustment
  for trying multiple models. Small differences are exploratory.
* Even the training data rarely constrain Crr. Across the 33 riders, 25
  had two or more Crr values within 0.10 percentage points of the best
  training score after refitting CdA. Fifteen hit a Crr search endpoint.
  For 20 riders omitting a single training day changed the preferred Crr.
  The original continuous cohort's mean pedalling-window training error
  fell from 7.07% to 6.46% while its later timing error rose from 5.49%
  to 6.84% on freeing Crr alone.

## How much can the data identify?

For a short section, let A be the integrated aerodynamic work per unit
area using relative air velocity and density, and L the distance weighted
by the cosine of slope. The energy balance is approximately

```text
wheel work − change in kinetic energy − mass × g × elevation gain
  = Crr × mass × g × L + CdA × (1 − shelter) × A + brake work
```

The rolling term per metre is nearly constant. The aerodynamic term varies
with relative speed. A spread of speeds under comparable conditions can
separate their contributions. For G01, changing the (CdA, Crr) pair from
(0.30, 0.004) to (0.24, 0.008) changed training error by only 0.024 points.

A constant 25% drag saving with CdA 0.32 produces exactly the same
aerodynamic load as riding alone at CdA 0.24. Extra braking can cancel
the energy saved by shelter. In the absence of additional observations,
the energy balance cannot resolve all four unknowns.

### Retrospective check

The audit below reads measured speed **only after** fitting and prediction.
It integrates estimated wheel work with the planner's drivetrain efficiency
and accounts for changes in elevation and kinetic energy. It uses 76,988
non-overlapping ten-second blocks with continuous power, valid geometry
and speed 3–25 m/s. The reference is the joint CdA/Crr fit without
additional controls. No audit label is passed to the simulator.

* Among 4,794 blocks with at least eight seconds at 15 W or below, 992
  slowed by at least 1 m/s and had at least 10 N of unexplained mean
  resistance. Those are plausible braking events. A gust, poor surface or
  sensor error can give a similar residual.
* Among 32,908 blocks with at least eight seconds of pedalling above 15 W,
  at least 80 m traveled and positive modeled drag, 7,820 would require
  a 20–50% drag saving to explain the residual with no braking. In 1,082
  blocks that calculation required over 100% savings. Wind, posture,
  altitude noise, sensor timing and model error can all contaminate it.
  The counts cannot be interpreted as verified minutes spent drafting.

## What the simulator actually predicts

1. On the five training rides, search the previous CdA grid of 0.20–0.56 m²
   by 0.02 at Crr 0.002–0.012 by 0.002. Minimize mean per-ride normalized
   absolute distance error on the same pedalling windows as before. For
   the near-tie variant take the Crr closest to 0.004 among fits within
   0.10 points of the minimum. Refit leaving each day out to test stability.
2. With the base parameters frozen, fit additional brake demand of
   0, 0.05, 0.15, 0.30 or 0.60 m/s² after two consecutive power samples
   at 15 W or below, while modeled speed is at least 3 m/s. Automatic
   braking remains active and the stronger demand wins.
3. Test 0, 10, 20, 30 or 40% shelter when the last five seconds average
   at most 75% of the rider's median training power above 15 W, current
   power exceeds 15 W, modeled speed is at least 7 m/s and absolute grade
   is below 2.5%. This tests light pedalling at speed as a proxy. It does
   not locate a rider in a peloton.
4. Tune the controls separately and together on all eligible training
   windows, including coasting. Both may select zero. Freeze each setting
   before replaying later rides. The rules use only current and past watts
   and simulated state. Whole rides start at rest. Local windows reset
   to recorded speed and position at their start.

To improve identification, record repeated solo passes in opposite
directions at several steady speeds with known total mass, tyres,
pressure, road surface and posture. Pair solo and following passes on
the same route with a measured gap, brake events and on-bike airspeed.
That would allow direct validation of the shelter and brake estimates.

## Run locally

First prepare the public cache and previous results as described in
[the individual study](RIDER_VALIDATION.md). The replication download
adds about 530 MB. Keep the cache outside the checkout.

```sh
python3 tools/calibration/components.py "$cache" fit
python3 tools/calibration/components.py "$cache" test
node tools/calibration/audit.mjs "$cache" gc
node tools/calibration/audit.mjs "$cache" zenodo
uv run --with duckdb python tools/calibration/cohort.py "$cache" --replication
python3 tools/calibration/components.py "$cache/replication" fit gc
python3 tools/calibration/components.py "$cache/replication" test gc
node tools/calibration/audit.mjs "$cache/replication" gc
python3 tools/calibration/compare_components.py "$cache"
node --test tests/calibration.test.mjs tests/components.test.mjs
```

The cache contains `component-tests.csv`, `component-profiles.json` and
`component-summary.json`. Rider prefixes G, R and Z identify the first
GCclean sample, the replication and the GPS study. Positive timing errors
mean late. Positive distance biases mean too far. JSON reductions are
previous error minus variant error, in percentage points. Model keys
`brake`, `shelter` and `both` use the joint fit, while `fixed_` variants
retain the original Crr. The two other keys are `rolling` for the joint
fit alone and `stable` for the near-tie rule.

The [controlled experiment study](CONTROLLED_VALIDATION.md) estimates
each effect from external measurements and checks a further 115 ride days.
