# How well do we predict team pursuits and crosswind shelter?

**Keep the current planner defaults.** We can estimate the finish of a 4 km pursuit at halfway to about 1.8 seconds on average in one held-out championship. A simple timing model does just as well. The strongest gain in predicting drag applies to one four-rider echelon. It would be premature to apply that correction to other formations.

This study uses three kinds of evidence. Wind tunnels measure forces, track trials measure the watts needed to hold a wheel, and race timing measures the finish. Only one public race figure we found contains simultaneous power for all four riders. No usable controlled road race dataset we found has synchronized power, formation, rider gaps, local wind and elapsed time. The timed tests below cover track team pursuit. Road TTT and crosswind results are for aerodynamic drag.

## Forecasting a different competition

We used all 41 team rides from the 2024 Milton Nations Cup qualifying and first rounds to estimate pacing. We kept all 45 rides from the equivalent rounds at the 2025 World Championships for evaluation. There were 29 qualifying teams and 16 returning teams in eight head-to-head heats at Worlds, across both categories. Individual athletes may change between rounds and national programs recur between years. All model comparisons use the same rides within each forecast horizon.

| Forecast horizon | Inputs and method | Mean absolute finish error | Winners correct |
|---|---|---:|---:|
| Before first round, 16 rides | Repeat qualifying time | **1.55 s** | 6/8 |
| Before first round | Qualifying splits + fitted changes in power between rounds | 1.81 s | 6/8 |
| At 2 km, 45 rides | Hold second kilometre speed | 2.54 s | 5/8 |
| At 2 km | Hold inferred power, drop to three riders at 3 km | 1.82 s | 5/8 |
| At 2 km | Apply historical split ratios to the second kilometre | **1.80 s** | 5/8 |
| At 2 km | Fitted changes in power with existing planner wake | 1.80 s | 5/8 |
| At 2 km | Fitted changes in power with calibrated track wake | 1.80 s | 5/8 |

Only first-round rides have head-to-head winners. At halfway the calibrated model finished **0.93 s early** on average. Its 90th percentile absolute miss was 4.41 s and its largest miss was 8.45 s. The 0.74 s gain over constant speed had a paired bootstrap 95% interval of 0.33 to 1.13 s. Against historical split ratios, the interval was −0.006 to +0.006 s. The pre-race gain against repeating qualification was −0.26 s (−0.85 to +0.37 s). We resampled country and category together 5,000 times, holding the training meet fixed. These intervals describe this test event only.

**What the clock tells us.** For each flying kilometre we invert the steady power balance, with four 250 m pulls, 2 m lost per handover and 2.7 s outside the draft per returning leader. We assume four riders through 3 km and three thereafter. The faster or slower legs could reflect changing effort, order, drag, line choice or a rider leaving early. The fitted power ratios absorb all of these effects. Replacing the wake changes mean error by under 0.001 s because inverting and reapplying the same drag model largely cancels its effect.

Before round one we add Milton's median change in opening time and apply its median power ratios between rounds to the three flying kilometres of each team's qualifying ride. At halfway we use the two observed splits and Milton's median power ratios for kilometres three and four relative to kilometre two, separately by round. The timing-only control uses median duration ratios. The planner comparison uses the same forecasting code and pacing fit with the current raceWake function. The browser has no built-in velodrome race mode.

Official UCI / Tissot sheets give cumulative splits and identify the two teams in each first-round heat.

| Meet | Men's qualifying | Men's first round | Women's qualifying | Women's first round |
|---|---|---|---|---|
| Milton 2024 | [53](https://prod.server.tissottiming.com/file/0003170103010601FFFFFFFFFFFFFF02) | [55](https://prod.server.tissottiming.com/file/0003170103010602FFFFFFFFFFFFFF02) | [125](https://prod.server.tissottiming.com/file/0003170103020601FFFFFFFFFFFFFF02) | [127](https://prod.server.tissottiming.com/file/0003170103020602FFFFFFFFFFFFFF02) |
| Worlds 2025 | [48](https://prod.server.tissottiming.com/file/0003180101010A01FFFFFFFFFFFFFF02) | [50](https://prod.server.tissottiming.com/file/0003180101010A02FFFFFFFFFFFFFF02) | [131](https://prod.server.tissottiming.com/file/0003180101020A01FFFFFFFFFFFFFF02) | [133](https://prod.server.tissottiming.com/file/0003180101020A02FFFFFFFFFFFFFF02) |

## What changes when we know the riders or power?

The offline simulation advances the shared Rider physics at 50 ms with a prescribed order and a common speed. During exchanges it temporarily removes the returning rider from the wake and restores them at the tail. It assumes no shelter over the first 125 m, 0.003 rolling resistance, 1.2 kg/m³ air, 97.5% efficiency and a 12 cm wheel gap. We use 87.4 kg including equipment and 0.210 m² from the Dutch trial as proxies when unavailable. That area was measured at the front of a line. Treating it as solo drag adds uncertainty. The team-average calculation pools power across the line, an optimistic assumption if one rider cannot hold a wheel. It omits banking, gear constraints and fatigue.

| 4 km ride | Observed | Planner wake | Tunnel fit | Track fit |
|---|---:|---:|---:|---:|
| Sydney 2000 Germany qualifying | 245.7 s | 239.0 s | 236.2 s | 240.1 s |
| Sydney 2000 Germany final | 239.7 s | 236.1 s | 233.4 s | 237.2 s |
| 2023 UCI Nations Cup, approximate all-rider power replay | 230.4 s | 248.9 s | 245.8 s | 250.2 s |

**Sydney.** We solved for constant solo power from each athlete's individual pursuit best and body mass plus 7 kg, then used the team's mean power with equal one-lap turns. We inferred the qualifier lineup as riders 3, 2, 4, 5 and used 3, 1, 2, 4 in the final. The common area and equal pulls make this sensitive to the roster but insensitive to order. We predicted 2.9 s of the observed 6.0 s improvement. The calibrated model started the final about 5.1 s late at 1 km and finished 2.5 s early, so the finish hides a pacing error. These are retrospective comparisons using season-best times, including one from 1999. [Schumacher and Mueller, Table 1 and Figures 3–5](https://www.edzo.info.hu/images/Modelling4000m.pdf)

**Nations Cup.** [Boillet et al., Figure 3A](https://pmc.ncbi.nlm.nih.gov/articles/PMC11512064/#Fig3) shows measured signals. The authors keep the original athlete dataset private. We read approximate mean power from the coloured traces, with four bins for the initial turn, linear interpolation through obscured pixels and exclusion of the last roughly five seconds of chart taper. We inferred 5, 4, 4, 4, 3, 6 and 6 half-laps. After B's second turn C drops out and D leads A and B home. The full replay uses the observed effort plan, turns and departure. Changing assumed area from 0.17 to 0.25 m² moves the track result from 237.6 to 261.5 s.

A second run used only leader power and predicted followers' requirements. Across 17 following positions after launch, mean absolute error fell from 52.2 to 47.7 W. The track finish was still 252.8 s. Errors at individual wheels can be large even at the right team speed.

A third run used the opening flying kilometre to infer effective team drag (0.146 m²) and reused the average watts by position from turns two and three. With the remaining schedule supplied and subsequent powers hidden, the predicted finish was 231.2 s versus 230.6 s from constant flying pace. Moving the two chart markers by one pixel each in opposing directions gives forecasts of 228.5 to 233.8 s. Subsecond differences here are below the chart's useful precision. The team estimate includes assumptions about mass, track geometry and losses.

## Controlled tests

All errors below are mean absolute errors. A drag point means one percentage point of solo drag at the same apparent wind. Quantities read from published plots are approximate. Counts are position means, not independent subjects.

| Evaluation | Values | Planner | Fitted |
|---|---:|---:|---:|
| Three and four riders in line, 2018 | 7 | 1.79 points | 3.98 points |
| Three and four riders in line, later preprint | 7 | 3.42 points | 6.33 points |
| US track, positions 2–4 at 60 km/h | 3 | 43.3 W | 33.8 W |
| Echelon, two positions at five held-out yaw angles | 10 | 18.08 points | 4.52 points |
| Guttered rider, two held-out gaps at 30° | 2 | 11.21 points | 3.75 points |

**Single line.** [Barry et al., Table 1 and Figure 3](https://www.flair.monash.edu/publications/pdfs/BaBuThShBr_SpEn_2015.pdf) measured four pedalling riders in four cyclic sequences at an 18 m/s airflow. We fit one multiplier per wheel by least squares on 16 drag savings. The values were 0.975, 1.050, 1.099 and 1.117. The tunnel held the positions fixed during each measurement. The rear-wheel gains gave excessive shelter on the scale models at 15 and 50 cm gaps. We used measured bars only, divided by solo forces of 33.43 N and 40.36 N. The two series come from related research and similar setups. [Blocken et al., Figure 7](https://orbi.uliege.be/bitstream/2268/229846/1/2018_JWEIAh.pdf) and [Blocken et al., preprint Figure 13](https://www.urbanphysics.net/2025_Formation_Paper_Preprint_v1.pdf)

**Track.** [Heimans et al., Tables 1–2](https://jsc-journal.com/index.php/JSC/article/download/212/275) report 39 trials of 3 km in different teams of four from eight athletes. We used the three mean drag fractions relative to the leader to fit one multiplier of 0.871 on extra shelter after the tunnel fit. As a check, the training-set power error rose from 3.9 to 7.1 W. The fitting target was relative drag. For an external check we gave both models the 607 W lead demand from [Broker et al.](https://pubmed.ncbi.nlm.nih.gov/10589873/) and held out the three follower means. Both underestimated every follower. The fitted predictions were 406, 357 and 343 W versus 430, 389 and 389 W observed. Absolute drag and exact gaps were unavailable for those trials.

**Crosswinds.** [Kraemer et al., Figures 8–9 and Table 1](https://doi.org/10.1007/s42452-021-04233-z) used 1:32 models. We approximated the photographed echelon with 1.12 m steps longitudinally and laterally, followed by a fourth rider directly behind the third. Changing both steps to 0.96 or 1.28 m shifts planner error to 16.54 or 20.22 points. The existing planner already used the 50° result as a tuning target.

The new lookup interpolates each position's drag at 10°, 20°, 30°, 40° and 50° of apparent yaw. It holds 10° constant at 5°. Both models picked the better wheel at all five test angles. At 25° the fourth rider still had lower drag. At 35° the third rider was much better sheltered and the lookup still underestimated fourth-wheel drag by 14.25 points. A separate 30° gap sweep used the 0.10 and 1.06 m endpoints to predict 0.42 and 0.74 m. Its shortest-gap measurement differs from the yaw sweep, so the two curves stay separate. These checks are within one apparatus and formation. They do not validate a general crosswind law or forecast when a group splits.

## Reproduce

The offline tests use synthetic timing and power data. Run them from the repository root with Node 22 or newer.

```sh
node --test tests/groups.test.mjs
```

The optional research analysis requires separately obtained tables. Only extract and use these inputs if the source terms permit your use. Its output includes before.csv, halfway.csv, formations.csv, followers.csv and summary.json. Times are cumulative seconds, angles are degrees, gaps are metres and all power is in watts. NL_fit labels the calibration check. The drag figures were read manually from the cited panels in groups.mjs. To regenerate the split and power inputs, use Poppler's pdftotext, Python 3, curl and uv.

```sh
mkdir -p /tmp/neve-groups
python3 tools/calibration/extract_pursuits.py /tmp/neve-groups/pdf > /tmp/neve-groups/pursuits.csv
curl -fsSL https://pmc-oa-opendata.s3.amazonaws.com/PMC11512064.1/PMC11512064.1.pdf -o /tmp/neve-groups/boillet.pdf
uv run --with numpy --with pymupdf --with pillow python tools/calibration/extract_relays.py /tmp/neve-groups/boillet.pdf > /tmp/neve-groups/relays.csv
node tools/calibration/group_runs.mjs /tmp/neve-groups/results /tmp/neve-groups
```

The repository code licence applies to code. The original research, timing sheets and figures remain subject to their respective terms. No private telemetry or source PDFs are bundled.
