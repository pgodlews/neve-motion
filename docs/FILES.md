# Ride files: reading and writing

The app reads a ride or a planned course from a file the rider drops in (`web/js/import.js`) and writes the ride just done as a file for other services (`web/js/export.js`). `web/js/fit.js` holds the FIT format for both. Everything happens in the browser; no file leaves it.

## What is read

| Format | What is taken from it |
|---|---|
| GPX 1.0, 1.1 | Tracks, or planned routes if there is no track, including the shaping points Garmin's planners add. Named waypoints. |
| TCX | Activities and courses. Named course points, without turn instructions. |
| FIT | Activities and course files, in either byte order, with compressed timestamps, developer fields and several files joined end to end. Named course points. |
| KML | Drawn lines and timed `gx:Track`s. Named places. If a file has both a track and a line, the track is used. |

Any of these may be gzipped (`.gpx.gz`, `.fit.gz`). The format is told from the content, not the name. KMZ files have to be unzipped first.

Heights in the file are not used: the app takes them from the LiDAR terrain.

`read(file)` gives a route document like those in `web/routes`, with `own: true`, a `source` (format, number of points, km, when it was recorded) and a list of `warnings` to show the rider. `points` is there only if the file had named places.

## How a track is cleaned

In this order:

1. Points with no position, or at 0,0, are dropped, and so are exact repeats.
2. Segments are joined in order. Separate tracks are joined if one starts within 1 km of the last one's end; otherwise the longest is used. A warning says so, and another tells of gaps filled with a straight line (over 200 m between segments, over 500 m within a recording).
3. Times are ignored if the file is a planned course, or if a fifth or more of its steps would need over 40 m/s: such times are made up.
4. Spikes go: points that would need over 40 m/s to reach, and a lone point more than 60 m to the side of a line that carries on without it.
5. A stop becomes one point: at least 30 seconds within about 12 m, not moving on. Walking slowly round a hairpin does not count as a stop.
6. Wobble is smoothed by fitting a small curve through each point's neighbours (12 to 30 m either way with times, 8 m without). A plain average would cut hairpins.
7. Points that change the line by less than 0.75 m are left out, and some are kept 5 m or more apart on both sides of each bend, so that the curve the app draws through them stays on the road.
8. Dead ends shorter than 60 m, ridden there and back, are trimmed.

On a made-up road of 8 m hairpins without GPS error, the app's curve ends up within 1 m of the road. With 1.5 m of GPS wobble added, it is about 1.5 m off on average, which is the wobble itself: smoothing removes the shaking, not a slow drift.

## Roads used twice

The app needs a route that does not run along itself. `read` warns where a later part lies within 12 m of an earlier one, in either direction, for more than 60 m, and says at what distance. Crossings are fine. `split(doc)` cuts such a route into parts that do not overlap, one for the way out and one for the way back, or one for each lap. Parts shorter than 300 m are left out, with a note. Two switchbacks less than 12 m apart for a long way would also be reported.

## Limits

- At least 10 usable points and 300 m; at most 200 km.
- The terrain covers England only. `inEngland(lon, lat)` is a hand-drawn outline, good to a few kilometres and generous at the edges. A warning says how much of the route is outside it.
- A route is a `hike` if the file says walking, hiking or running, or if it does not name a sport and the median speed is under 9 km/h. If the file says cycling, it is a `ride` however slow.
- Routes are kept in IndexedDB, database `neve-motion`, store `routes`. The database is opened at the version it has, so other parts of the app can add stores of their own, as long as they do not ask for a fixed version either.

## What is written

`Recorder` keeps one sample a second. The distance starts at 0 and never goes back. The active ride clock
drives replay, **Race it**, moving time and work, so a short pause adds no riding time.
File timestamps and total elapsed time still include pauses. FIT timer events and GPX
segment breaks use the difference between the two clocks. Older saves without the ride
clock use a gap of more than 10 seconds to identify a pause.

The power and cadence switches under **Friends** apply only to rooms. Your local
history and downloads still include available readings, including heart rate.

- **FIT** is the best one to upload: it is the only one of the three here that marks the ride as virtual. It has the records, timer stops for pauses, laps, and a session with all totals and normalized power. FIT has no place for the ride's name.
- **TCX** has heart rate, cadence, speed and power, laps and the name, as a note.
- **GPX** has heart rate, cadence and temperature in Garmin's TrackPointExtension v1, and power in a plain `<power>` element.

In `summary()`, times are in seconds and speeds in m/s. Average speed is over moving time. Average cadence leaves out freewheeling. Climb counts height changes once they reach 1 m. Normalized power needs 30 seconds. The files give the work in kJ as calories, the usual approximation for cycling.

## Photos and replays

Press **P** or use the camera button to download a PNG of the next rendered frame. This works
during a ride, while paused and in replay. The photo uses the current rendering resolution and
leaves out instruments, controls and rider names.

Choose **Replay** at the finish or under **Rides**. Drag the timeline to find a moment,
press **Space** to pause or play, and use **V** to cycle through the cameras. **Esc** exits.
Only your rider appears, wearing your current kit. The same route must still be available.
The game reloads scenery and weather, so give the landscape time to load after a big jump.

The browser stores the simulated start date and four extra numbers with each activity sample.
Active seconds, lane offset, lean and crank angle add about 58 kB per hour. Playback interpolates
the rider’s motion along the road and skips pauses. Older rides use the selected day, the default
lane and an estimate of pedal position from cadence. Replay leaves ride totals and timing records alone.

Where the browser supports canvas video recording, seek to a starting point and choose
**Record video**. The replay plays at the selected speed. **Save video**, pausing, leaving
replay or reaching the end downloads the silent clip in the browser's native format (usually
WebM or MP4). Keep the tab visible. Each clip stops after five minutes to limit memory use.
Photos and clips download locally. They are separate from the activity exports.

## What was checked, and with what

- `node --test tests/files.test.mjs`: every rule above, on invented rides. `tests/fixtures/make.mjs` makes the fixture files. Its big-endian FIT file is put together by hand, not with `fit.js`.
- Garmin's own FIT SDK for Python (21.217.0) and the `fit-file-parser` package read an exported 14.5 km ride with a pause and two laps. The SDK found the checksums right and reported no errors; both gave the expected totals.
- `xmllint` found the TCX and GPX well-formed. They were not checked against Garmin's schemas.
- In a real browser: reading `File`s, gzip, storing, listing and removing, also from a worker.

Not checked: uploading to Strava, Garmin Connect or intervals.icu, and files from real devices.
