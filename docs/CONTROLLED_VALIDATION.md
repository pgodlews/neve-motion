# Transferring controlled cycling experiments to ride predictions

**Keep the rider-specific drag estimate.** Applying measured changes in
rolling resistance with speed and drag with riding position reduced mean
timing error from 5.91% to 5.67% on the original 145 continuous rides,
and from 4.50% to 4.30% on 115 previously unused rides. The second result
is small enough to be consistent with no improvement across riders.
The same two corrections increased five-minute distance error on the
GPS sample from 6.73% to 6.89%. Browser settings are unchanged.

## Independent inputs

We used one downloadable experiment archive and three publicly reported
measurement tables. The tables contain summaries. No individual trials were
imputed from their averages. All four physical calibrations below were made
without using the historical ride errors.

### Rolling resistance

The [Bicycle Rolling Resistance speed test](https://www.bicyclerollingresistance.com/specials/crr-speed-test)
reports means for six tires at four drum speeds. We fitted a straight line to
the four means. Crr = 0.003204 + 0.000068 × speed in m/s. Use the endpoint
values outside 4–10 m/s. This test mixes tire types at controlled pressures.
It supplies a speed trend, with no information about the pavement, tires,
temperature or pressure on each recorded ride.

### Aerodynamics

[Barry et al., Table 3](https://www.flair.monash.edu/publications/pdfs/BaBuShThBr_jset_2019.pdf#page=5)
reported nine positions for one pedalling athlete in a wind tunnel at zero
yaw. We used the three road positions most closely matching the planner.
CdA was 0.343 m² on the hoods, 0.332 in the drops and 0.306 in a crouch.
We mapped the deep descending posture to the crouch and retained the
hoods reference for upright riding. The planner selects posture from speed
and grade. No actual posture sensor is available.

The absolute laboratory profile uses those numbers directly. The relative
version uses the previous personal CdA as the hoods value and scales it by
0.332/0.343 or 0.306/0.343 with posture. This is a transfer assumption
because the previous CdA was an average over unknown riding positions.
A separate variant refits just the reference area on the first five rides
with the laboratory curves frozen. It changed 11 of 33 riders' estimates.

### Drafting

We extracted 25 measured positions and drag reductions across four rider
orders from Figure 13 of [Spoelstra et al., 4TU dataset version 1](https://doi.org/10.4121/14828544.v1).
The [experiment](https://repository.tudelft.nl/file/File_460cc4e2-7e1e-45b2-a58e-cf91c92dde08#page=10)
involved three professional riders in time-trial posture at approximately
45 km/h. We regressed fractional drag reduction on wheel gap and absolute
lateral offset, both in metres.

```text
saving = 0.68093 − 0.29939 × gap − 0.70073 × |offset|
```

This is a local description of the sampled region, gaps of 0.34–0.85 m
and offsets of 0.004–0.186 m. No inference to crosswinds, large gaps or
several rows of riders is justified. At a 0.60 m gap and 0.06 m offset
the fitted reduction in aerodynamic drag is 45.9%. It is not a reduction
of 45.9% in total required power.

For each row below we withheld that entire rider order, fitted on the
other orders and evaluated absolute error in percentage points of drag
saving. The same three people recur across orders. The comparison uses
the planner's default 0.30 m² leader and zero crosswind, converting
wheel gaps to center spacing by adding 1.75 m.

| Held-out order | Passes | Training mean | Planner | Gap and offset |
|---|---:|---:|---:|---:|
| A–C | 7 | 14.93 | 16.50 | 11.55 |
| C–A | 7 | 6.09 | 6.67 | 5.25 |
| B–A | 8 | 8.75 | 4.00 | 3.98 |
| C–B | 3 | 4.21 | 5.64 | 14.09 |
| **All passes** | **25** | **9.19** | **8.44** | **7.67** |

Using the three reported solo CdAs for the leader instead of the
planner default gave 13.29 points of error with its current wake formula.
The simple regression was particularly weak for C–B, the closest group.
The main solo replays never invent a leader. The following scenarios
assume the example geometry during the [prior light-pedalling trigger](RESISTANCE_VALIDATION.md).
The presence and position of other riders were unobserved, so these are
sensitivity tests only.

### Braking

[Lee et al., Table 2](https://research.chalmers.se/publication/517791/file/517791_Fulltext.pdf#page=6)
reports comfortable obstacle-avoidance stops on an instrumented urban
bicycle. Fitting the mean decelerations at 12, 17 and 22 km/h gave
0.81933 + 0.042 × approach speed in km/h, expressed in m/s² and clamped
to the tested speed range. The study informs braking strength. Using it
on race-bike corner approaches is an assumption.

During zero-power approaches at 12 km/h or above, use the simulated speed
and the existing curve speed limit to anticipate where slowing must begin.
Subtract rolling resistance, aerodynamic drag and gravity to obtain the
additional braking demand. Preserve the stronger of this demand and the
planner's existing automatic braking. The elevation-only courses have
no bends, so this change affects only the GPS sample. On the GPS rides it
reduced distance error from 6.89% to 6.83% relative to the same tire and
posture model. We could not validate the instant of braking against lever
measurements.

## Rerun

The first five eligible days per rider remain the calibration set. Days
6–10 reproduce the [previous split](RESISTANCE_VALIDATION.md) with 29
GCclean riders and four GPS riders. Each saved personal baseline score
was checked during replay. The later validation used days 11–15 for all
23 GCclean riders with five more eligible days. We verified the original
ten records per rider were unchanged and loaded the frozen profiles.
The later sample is separate in time but shares riders with the first.

The first two columns report mean absolute **time error at 75% of the
route**. The last column reports mean absolute **distance error over
five-minute blocks** (358 blocks grouped by ride). A ride receives equal
weight within each column. The GPS sample uses ERA5 historical weather.
GCclean lacks GPS, so wind and turns are unavailable. All models take
recorded power as input. This evaluates motion conditional on that effort.

| Model | Original 145 | Later 115 | GPS 20 |
|---|---:|---:|---:|
| Weight and planner defaults | 8.06% | 7.72% | 8.31% |
| Absolute laboratory profile, solo | 8.72% | 8.39%* | 7.29% |
| Absolute profile, assumed following | 8.70% | 8.55% | 8.17% |
| Previous personal CdA | 5.91% | 4.50% | 6.73% |
| Personal + tire curve only | 5.74% | 4.39% | 6.81% |
| Personal + posture ratios only | 5.84% | 4.40% | 6.80% |
| Personal + tire and posture | 5.67% | 4.30% | 6.89% |
| Above + corner braking | 5.67% | 4.30% | 6.83% |
| Refit personal area with all solo corrections | 5.87% | 4.53% | 6.67% |
| Refit + assumed following | 5.75% | 4.35% | 7.02% |

\* The absolute laboratory profile reached the checkpoint on 114 of 115
later rides. We report the observed subset and do not extend the watts.
All other timing comparisons have full coverage.

On the original continuous rides, adding tire and posture curves improved
mean timing by 0.235 percentage points (95% paired rider bootstrap interval
0.068–0.406). On the later rides the gain was 0.203 points (−0.006 to
0.412). Sixteen riders improved and seven worsened. The number within 5%
rose from 85 to 88 of 115. On GPS rides the refitted solo model improved
by 0.056 points (−0.060 to 0.204) relative to the previous personal model.
Intervals use 10,000 resamples of riders with replacement and seed 42.
The original comparison is exploratory, with several alternatives tested.
The later validation tests transfer to additional days for known riders.

## Reproduction

Prepare the external cache through the fit and test stages in the
[resistance study](RESISTANCE_VALIDATION.md), including its second shard.
The controlled measurements are included in the offline code. To rerun
the predictions use the following commands from the checkout root.

```sh
python3 -B tools/calibration/controlled.py "$cache"
uv run --with duckdb python -B tools/calibration/later.py "$cache"
node --test tests/controlled.test.mjs tests/calibration.test.mjs tests/components.test.mjs
```

The cache receives controlled-tests.csv, controlled-profiles.json,
controlled-summary.json, later-tests.csv and later-summary.json. Signed
checkpoint error is positive for late riders. In the summaries, a positive
reduction means lower absolute error than the previous personal model.
G and R denote the original and replication shards, GR pools them and Z
denotes the GPS sample. The output keys for the table rows, in order, are
`weight`, `lab`, `labFollowing`, `previous`, `tire`, `pose`, `road`, `corner`,
`refit`, and `following`.

### Data credit and independent extraction

[The pairs CSV](../tools/calibration/pairs.csv) is adapted from Alexander
Spoelstra, Andrea Sciacchitano, Fulvio Scarano and Nikhil Mahalingesh,
[4TU.ResearchData, v1](https://doi.org/10.4121/14828544.v1),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
We extracted Figure 13 scatter coordinates and color values, matched the
pair labels, rounded coordinates and converted percent to fractional saving.
The upstream data retains its license. To verify this extraction separately
with the public 276 MB archive, run

```sh
curl -fLsS https://data.4tu.nl/file/8be1f268-4c3e-4d7c-a4c0-6b6279ffd2d4/7ee91cce-8546-4886-a0a0-94499dce128d -o "$cache/pairs.zip"
uv run --with scipy python tools/calibration/extract_pairs.py "$cache/pairs.zip" > "$cache/pairs.csv"
cmp "$cache/pairs.csv" tools/calibration/pairs.csv
```
