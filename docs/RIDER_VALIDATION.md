# Does a rider's calibration transfer to later rides?

**22 riders, 220 rides, 9,175 km.** Five separate ride days supplied each
personal profile. The next five days tested it. The 110 test rides covered
4,715 km. All simulations take recorded power as input. They predict motion
conditional on that effort and the recorded course. They do not forecast
what watts a rider will choose or who will win a race.

## Continuous rides

[GCclean](https://huggingface.co/datasets/GoldenCheetah/gcclean) provided
18 riders with annual median self-reported weights, power, cadence, altitude
and distance. The release removes coordinates. We used the elevation profile
over distance, calm conditions, 20 °C and 1013 hPa, without turns or local
weather. These runs test transfer under incomplete course information.

All 90 test replays reached 75% of their route before the recorded power
ended. This gives a common timing checkpoint without extrapolating watts.

| Model | Mean absolute timing error at 75% | Median | Rides within 5% | Mean 30 s distance error |
|---|---:|---:|---:|---:|
| Planner reference | 10.58% | 8.35% | 25/90 | 9.38% |
| Reported weight | 8.70% | 7.09% | 31/90 | 8.80% |
| Reported weight + other riders' fit | 9.94% | 8.20% | 25/90 | 9.20% |
| Reported weight + first ride | 6.57% | 3.33% | 52/90 | 7.19% |
| **Reported weight + five rides** | **5.49%** | **2.71%** | **60/90** | **6.92%** |

The personal model improved timing over weight alone for 16 of 18 riders,
and over the other riders' fit for 15 of 18. Mean improvement over weight
alone was 3.21 percentage points (95% rider bootstrap interval 1.36–4.96).
Eight test rides still missed by more than 10%. The largest miss was
45.7% early. G18, for example, alternated between nearly flat rides and
much slower days. Those differences remain in the evaluation.

**Finish-time caveat.** The personal model crossed the finish before the
power file ended on 46 rides. On the other 44 it had a median of 3.84%
of the course remaining. Computing a finish-time mean on the 46 early
finishes would favor fast predictions. The checkpoint above covers all 90.

### Per-rider results

Each error is the mean absolute time error across that rider's five later
rides at the 75% checkpoint. Fitted area is an effective constant CdA in m².
A dagger marks a fit at the upper search bound.

| Rider | kg | Fitted area | Weight only | Other riders | Personal |
|---|---:|---:|---:|---:|---:|
| G01 | 74.98 | 0.30 | 4.83% | 7.50% | 4.79% |
| G02 | 65.00 | 0.40 | 6.69% | 3.87% | 1.24% |
| G03 | 79.00 | 0.24 | 7.65% | 12.26% | 1.17% |
| G04 | 69.40 | 0.42 | 11.43% | 9.10% | 7.54% |
| G05 | 73.98 | 0.34 | 6.46% | 6.21% | 6.19% |
| G06 | 68.00 | 0.28 | 4.53% | 9.49% | 3.23% |
| G07 | 62.00 | 0.26 | 8.22% | 14.36% | 5.13% |
| G08 | 67.00 | 0.40 | 7.53% | 4.48% | 0.55% |
| G09 | 98.00 | 0.56† | 14.61% | 14.93% | 4.26% |
| G10 | 61.60 | 0.28 | 3.32% | 12.01% | 2.83% |
| G11 | 76.60 | 0.54 | 8.13% | 6.62% | 3.79% |
| G12 | 57.00 | 0.56† | 13.50% | 9.65% | 12.79% |
| G13 | 80.00 | 0.48 | 10.87% | 9.66% | 2.49% |
| G14 | 80.40 | 0.28 | 6.07% | 8.37% | 4.95% |
| G15 | 82.00 | 0.38 | 1.28% | 5.45% | 7.34% |
| G16 | 59.87 | 0.24 | 7.95% | 15.80% | 3.24% |
| G17 | 73.00 | 0.56† | 14.39% | 11.36% | 8.02% |
| G18 | 68.00 | 0.30 | 19.10% | 17.86% | 19.26% |

## GPS rides and historical weather

The [Lemaître and Lemaître archive](https://zenodo.org/records/1202440)
provided four more riders with [weights from the authors' model](https://github.com/scikit-cycling/research/blob/dde3c53504374d463d9d8293a9536ac51e7b60ff/power_regression/mathematical_model.py).
These rides have GPS and frequent pauses. We reconstructed course geometry
and used hourly [ERA5 via Open-Meteo](https://open-meteo.com/en/docs/historical-weather-api)
for temperature, pressure and wind. The fixed regional queries approximate
the ride areas in Catalonia, Burgundy and the French Alps. Wind components
are interpolated in UTC with the planner's default 60% road exposure.
This is historical reanalysis with no direct roadside wind measurement.

The 20 later rides supplied 358 uninterrupted five-minute blocks. We
initialized each block at recorded speed and position, replayed recorded
watts, and compared predicted and recorded distances. This includes
coasting and slowdowns. Each percentage is the sum of absolute errors
divided by total recorded metres within a ride, then averaged over rides.

| Rider | kg | Fitted area | Weight only | Other riders | Personal |
|---|---:|---:|---:|---:|---:|
| Z1 | 86 | 0.34 | 11.38% | 10.49% | 11.08% |
| Z2 | 72 | 0.38 | 6.20% | 4.22% | 4.21% |
| Z3 | 61 | 0.36 | 8.19% | 7.02% | 7.05% |
| Z5 | 72 | 0.38 | 7.46% | 5.08% | 4.58% |
| **Mean** | | | **8.31%** | **6.70%** | **6.73%** |

The reference model averaged 9.56%, the first-ride fit 6.93% and the
personal fit in calm reference conditions 7.24%. The personal fit and the
other riders' fit were essentially tied. The bootstrap interval for the
personal improvement over other riders was −0.44 to +0.37 percentage
points, with just four riders. On 4,962 shorter 30 s blocks, errors were
8.52% reference, 8.14% weight only, 7.43% other riders and 7.40% personal.
These distance errors are a separate metric from the GCclean timing errors.

## What the profile means

The algorithm fixes the supplied rider mass and searches constant CdA
from 0.20 to 0.56 m² in 0.02 m² steps. It minimizes equally weighted
training-ride distance errors on sustained pedalling blocks. Other riders'
fits use the same search over the first five days of **all other riders
in that source**, excluding the rider under test. Weight-only retains
the planner's posture and mass-dependent aerodynamics. No test-day power
or speed is used to select the fitted parameter. The annual GCclean
weight summary can include later weigh-ins, so the evaluation assumes
that rider mass is known.

Neither source documented the actual bike setup per ride. We assumed
an 8 kg bike and rolling coefficient 0.004. Raising bike mass to 11 kg
with the same fitted drag changed mean GCclean timing error to 5.84% and
GPS five-minute error to 6.51%. The [research abstract](https://github.com/scikit-cycling/research/blob/dde3c53504374d463d9d8293a9536ac51e7b60ff/power_regression/abstract.pdf)
uses 6.8 kg, Crr 0.0045 and CdA 0.32 as defaults. Applying those three
values with the historical weather gave 7.72% on the GPS blocks.

Unobserved wind, drafting, surface, position, braking and equipment changes
can all affect the effective area. Three GCclean riders hit the upper bound.
Avoid presenting these estimates as measured aerodynamics. A useful next
test would record bike identity, system weight, riding position and solo
versus group status, then validate separately by setup.

## Reproduction and selection

From the checkout root, use Node 22+, curl and uv. The pinned downloads
and generated tables belong outside the checkout. Only the first step
requires internet access after installing dependencies.

```sh
cache=$(mktemp -d)
uv run --with duckdb python tools/calibration/cohort.py "$cache"
node tools/calibration/cohort.mjs "$cache" gc > "$cache/gc.json"
node tools/calibration/cohort.mjs "$cache" zenodo > "$cache/zenodo.json"
python3 tools/calibration/summarize.py "$cache"
node --test tests/calibration.test.mjs
```

* Puchowicz and Rothschild, GCclean v1.0, derived from [GoldenCheetah
  OpenData](https://doi.org/10.17605/OSF.IO/6HFPZ), CC0. We used the first
  timeseries shard (25 athletes). The SQL requires Bike labels, original GPS,
  power, distance, cadence and altitude flags, 30–120 minutes of measured
  activity, 10–75 km, continuous one-second samples and signal quality
  checks. It excludes the common exact 75 kg default, selects the most
  eligible season and uses the first ten qualifying UTC days per athlete.
  Initial speed for local blocks uses trailing distance over two seconds.
  The uninterrupted simulation starts from rest and never resets.
* Lemaître and Lemaître, [Estimating Power without Measuring it](https://doi.org/10.5281/zenodo.1202440).
  The fetcher pins the archive checksum and selected FIT indices. We screened
  for 10–120 km, at least 1,200 samples, at least 80% joint channel coverage,
  at least 0.85 samples per elapsed second and distinct dates. We replaced
  one all-zero power stream and three stationary or inconsistent GPS tracks
  with the next qualifying days. The fixed manifest uses no personal input.
* Both sources use the [30 s replay and pedalling rules](PLANNER_CALIBRATION.md)
  for fitting. The longer GPS blocks are non-overlapping, require continuous
  recorded power and positive distance, and start at least 7.5 km from the
  end to leave room for faster predictions. There is no gap filling.
* The two source JSON files contain training loss curves and individual
  test results. The summarizer produces `holdouts.csv` and `summary.json`.
  Percentages in the CSV are already multiplied by 100. Positive timing
  errors mean late, positive distance biases mean too far. Missing finish
  times remain empty. Bootstrap intervals use 10,000 paired resamples of
  whole riders with replacement and seed 42. They describe uncertainty in
  this selected sample. These were convenience samples of training rides,
  without controlled race tactics or a representative pro field.

The [resistance study](RESISTANCE_VALIDATION.md) tests whether fitting
rolling resistance and modeling braking and shelter improve these results.
It repeats the comparison on a second sample of 11 riders.
