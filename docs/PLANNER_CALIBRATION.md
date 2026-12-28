# Pro Race Planner · public ride calibration

A profile learned from four earlier rides reduced the original 41.3 km replay's
finish error from **553.8 s early to 44.3 s early**. The other same-tester
holdout with uninterrupted power finished 165.1 s early over 74.7 km. Applying
that profile to other recordings made some predictions worse. Keep it specific
to this experiment. The browser defaults are unchanged.

## Where did the 11.8% come from?

The [original fixture](https://github.com/dtcooper/python-fitparse/blob/d88bb6997138c38d0c578aeaaf4108df0711d1f6/tests/files/Edge810-Vector-2013-08-16-15-35-10.fit)
matches the Edge 810 Vector file from ride 7 of [DC Rainmaker's Vector review](https://www.dcrainmaker.com/2013/09/garmin-vector-review.html)
byte for byte. The corresponding SHA-256 starts with `e278d20809b1`.
The recording began on 16 August 2013 at 18:05:10 UTC near St John's,
Newfoundland. The route reconstructed from GPS was 41,378.5 m, only 41.0 m
longer than the FIT distance. The simulator starts at rest, requests the
recorded power each second and otherwise uses the solo planner.

| D7 replay | Time to finish (s) | Difference (s) | Time error |
|---|---:|---:|---:|
| Recorded | 4,699.0 | 0 | 0% |
| Reference rider, calm at 20 °C and 1013 hPa | 4,145.2 | −553.8 | −11.79% |
| ERA5 temperature and pressure, calm | 4,159.8 | −539.2 | −11.48% |
| ERA5 including wind | 4,228.4 | −470.6 | −10.01% |
| Airport wind and temperature, ERA5 pressure | 4,237.5 | −461.5 | −9.82% |
| Same weather, mass and CdA fitted at 60% exposure | 4,429.6 | −269.4 | −5.73% |
| Same weather, mass, CdA and exposure fitted together | 4,654.7 | −44.3 | −0.94% |

* **Weather accounted for about 92 s of the 554 s gap in this replay.**
  CYYT reported 16 °C and 3.6 m/s from 030° at 18:00, 15 °C and 4.1 m/s
  from 110° at 19:00, then 15 °C and 5.1 m/s from 110° at 20:00.
* **The reference profile mattered more.** Holding airport weather and default
  exposure fixed, applying only the fitted constant CdA gave 4,593.5 s. Changing
  only rider mass gave 4,483.7 s, including the planner's mass-dependent drag
  estimate. Changing only exposure gave 4,218.2 s. These effects overlap.
* **Power and integration checks.** The effort ceiling removed zero joules on
  D7. Bypassing it and supplying measured cadence left the station replay
  unchanged. Reducing the step from 200 to 20 ms moved the calibrated result
  by 1.4 s. At the same 4,684 timestamps the meters averaged 276.0 W (Vector),
  270.5 W (Quarq), 269.7 W (PowerTap hub) and 257.6 W (Stages). Scaling the
  Vector stream by each mean ratio gave 4,237, 4,281, 4,286 and 4,397 s
  respectively with the reference profile and airport weather. The instruments
  measure at different points in the drivetrain. This tests sensitivity to a
  scale difference without assuming which meter is right.
* **Rider decisions remain unobserved.** The rider spent 60 seconds below
  1 m/s. The model brakes for curves and steep descents but cannot infer stops
  from zero power. A faster replay also uses less of the recorded power stream.
  At 95% of the route, the recorded and calibrated times were 4,478.5 and
  4,440.9 s. Finish-time agreement alone can hide local errors.

## What carried over?

We fitted D3–D6, tested D7/D8/D12/D15, then froze the profile for six external
recordings. The original D7 error was already known. This is a retrospective
test with no D7 observations in the parameter search. The 14 rides cover
557.8 km and 21.0 hours, with 75,252 power and 73,486 cadence readings.
The number of distinct riders in the external files is unknown.

### Whole rides

Only seven files had uninterrupted one-second power. Replay stops at the
finish or at the last timestamp. Negative errors indicate an early finish.
For unfinished runs, the table gives the distance still to ride. The last
column compares times to 75% of the route, which every replay reached.

| Ride | Recorded (s) | Calm reference | Airport reference | Airport fit | Fitted time error at 75% |
|---|---:|---:|---:|---:|---:|
| D5 · training | 2,567 | −254 s | −137 s | −27 s | +0.45% |
| D6 · training | 1,971 | −270 s | −109 s | −16 s | −0.93% |
| D7 · holdout | 4,699 | −554 s | −462 s | −44 s | −1.21% |
| D12 · holdout | 9,686 | −1,070 s | −1,061 s | −165 s | −1.13% |
| G0 · external | 927 | 776 m left | 686 m left | 1,501 m left | +26.18% |
| G1 · external | 910 | −51 s | −39 s | 189 m left | +2.54% |
| G33 · external | 6,609 | −426 s | −402 s | 2,629 m left | +3.90% |

### Thirty-second distance errors

Reset to the recorded speed and position every 30 seconds and replay the
watts. Each percentage below is the sum of absolute distance errors divided
by the sum of recorded FIT distances for eligible windows on that ride.
These percentages describe distance over a fixed time. They cannot be read
as finish-time errors. The summary weights each ride equally.

| Ride | Airport | km | Windows | Calm reference | Airport reference | Airport fit |
|---|---|---:|---:|---:|---:|---:|
| D3 · Boulder | KBDU | 18.9 | 51 | 40.44% | 37.85% | 35.70% |
| D4 · Skyline Drive | KOKV | 50.0 | 146 | 19.58% | 18.69% | 15.99% |
| D5 · Newfoundland | CYYT | 22.2 | 72 | 11.12% | 9.53% | 5.11% |
| D6 · Newfoundland | CYYT | 16.0 | 54 | 15.81% | 7.55% | 3.90% |
| **Training** | | | **323** | **21.74%** | **18.40%** | **15.17%** |
| D7 · Newfoundland | CYYT | 41.3 | 137 | 11.10% | 9.42% | 4.80% |
| D8 · Newfoundland | CYYT | 75.9 | 221 | 12.83% | 10.47% | 6.79% |
| D12 · Paris | LFPO | 74.7 | 233 | 9.66% | 10.44% | 5.77% |
| D15 · Paris | LFPO | 45.6 | 137 | 6.12% | 6.29% | 4.78% |
| **Same-tester holdout** | | | **728** | **9.93%** | **9.16%** | **5.54%** |
| G0 · Texas | KTYR | 7.3 | 13 | 15.54% | 16.55% | 14.39% |
| G1 · Texas | KTYR | 7.2 | 13 | 15.88% | 18.80% | 19.46% |
| G33 · Geneva | LSGG | 50.9 | 205 | 10.07% | 8.81% | 6.77% |
| G37 · Hampshire | EGHI | 34.1 | 112 | 5.29% | 5.66% | 5.84% |
| G41 · Germany | EDLP | 54.3 | 228 | 9.11% | 8.64% | 5.18% |
| G43 · Geneva | LSGG | 59.4 | 209 | 7.85% | 8.32% | 8.64% |
| **External** | | | **780** | **10.62%** | **11.13%** | **10.05%** |

All four same-tester holdouts improved. Three of six external rides got
worse. G0 and G1 are short helmet tests with only 13 windows each. On D3
the observed speed sometimes stayed around 6 m/s on sustained zero-power
descents while the model accelerated. Braking, terrain, road surface,
posture and drafting are potential confounders. The data cannot separate them.
The next useful experiment is to record known system mass, posture, tyre
setup and braking on repeated out-and-back efforts for several riders.

## How to reproduce it

Use Python 3.9+, curl and Node 22+ from the checkout root. Choose a fresh
cache outside the repository. Only the fetch step needs the network.

```sh
cache=$(mktemp -d)
python3 tools/calibration/fetch.py "$cache"
node tools/calibration/run.mjs "$cache" > "$cache/results.json"
node --test tests/calibration.test.mjs
```

The fetcher uses a fixed public manifest. It sends no activity files or user
locations. It caches the [Vector archive](https://www.dropbox.com/sh/qaf3kjqz6carv2x/AAD4Xhe8DgUszB5ntSNuIGtPa/DCRFullVectorDataSet.zip?dl=1),
[GoldenCheetah ride fixtures](https://github.com/GoldenCheetah/GoldenCheetah/tree/a0240cb57821655a468b0ec7e592f388069290c2/test/rides)
and [helmet tests](https://github.com/GoldenCheetah/GoldenCheetah/tree/a0240cb57821655a468b0ec7e592f388069290c2/test/aerolab).
Read the ride notes in the Vector archive. Rides 1 and 2 had setup or
calibration issues. Indoor sessions and demos were excluded. The external
set is a convenience sample of outdoor FIT files with recorded power and
cadence. Raw data retains its original terms.

* **Weather.** Use [NOAA Integrated Surface Database](https://www.ncei.noaa.gov/products/land-based-station/integrated-surface-database)
  airport temperature and wind, preferring valid FM-15 observations over
  FM-12 at a shared timestamp. Interpolate east and north components in UTC.
  Use mean sea-level pressure from [ERA5 via Open-Meteo](https://open-meteo.com/en/docs/historical-weather-api)
  at one approximate location per ride, adjusted by the planner for elevation.
  Also run a separate ERA5 wind and temperature comparison. Airport exposure
  differs from the road. ERA5 is a gridded reconstruction. Neither measures
  the rider's actual headwind. Grip stays dry throughout.
* **Sampling.** Use non-overlapping blocks of 30 one-second intervals from
  the first record. Require GPS, altitude, speed, distance and power, at
  least 80% cadence coverage, minimum speed 4 m/s, no one-second speed drop
  over 1.5 m/s and at least 750 m of route remaining at the start. Use the
  cumulative GPS fraction for initial position and FIT distance for scoring.
  The 1,831 accepted blocks cover 72.6% of recorded time. Only the 261
  training blocks with positive power and cadence for at least 24 seconds
  enter the fit. Cadence identifies pedalling. The planner chooses gears.
* **Fitting.** Minimize mean per-ride absolute distance error on those
  blocks. Search rider mass 55–100 kg and constant CdA 0.220–0.520 m²,
  refining locally to 1 kg and 0.005 m², at 20%, 40%, 60% and 80% of
  station wind. Keep the 8 kg bike, Crr 0.004 and the planner's drivetrain.
  The best effective profile was **83 kg rider, 0.385 m² CdA, 40% wind**.
  These are fitted parameters. Raising Crr to 0.006 and refitting at 40%
  gave 80 kg and 0.360 m² with nearly identical training error (6.57% vs
  6.59%). The physical values cannot be uniquely recovered from these files.
* **Sensitivity.** Fitting instead with ERA5 at default 60% exposure gave
  92 kg and 0.400 m². Its same-tester window error was 5.49%, yet D7 was
  still 1,032 m short when the power ended. This illustrates why both
  whole rides and reset windows matter. The JSON includes every fit, the
  signed distance bias, pedalling-only errors, finish or remaining distance,
  checkpoint times, meter comparisons and the smaller time-step check.

The [individual rider study](RIDER_VALIDATION.md) extends this experiment
to 22 more riders, each with five training days and five later test days.
