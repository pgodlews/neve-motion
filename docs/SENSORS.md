# Sensors: power, cadence, speed, heart rate and trainer control

`web/js/sensors/hub.js` manages connections, readings and trainer commands. It works in **Chrome and Edge** only
(Safari and Firefox have neither Web Bluetooth nor WebUSB), and only over **https or on localhost**.
Device names, numbers and saved trainer profiles stay in this browser's `localStorage`
(`neve-motion.sensors`).

## What is supported

| | Bluetooth | ANT+ (USB stick 0FCF:1008 or 0FCF:1009) |
|---|---|---|
| Trainer readings | FTMS 0x1826, Indoor Bike Data 0x2AD2; Cycling Power where FTMS lacks power or cadence | FE-C, type 17: pages 16, 17, 25, 54, 71 |
| Trainer slope | control point 0x2AD9, op 0x11 (op 0x03 if the trainer only knows inclines) | page 51, and 50 for wind and drafting |
| Trainer fixed power | op 0x05 | page 49 |
| Power meter | Cycling Power 0x1818, crank and wheel turns included | type 11, page 0x10 |
| Heart rate | 0x180D, 8 and 16 bit, beat times | type 120, all pages, beat times |
| Speed, cadence | 0x1816 | types 121, 122, 123: `addAnt({ kinds: ["cadence"] })`, `"speed"`, `"both"` |
| Battery | 0x180F | HR page 7; common page 82 as low or not low |

| File | |
|---|---|
| `parse.js` | bytes to numbers and back; no browser calls |
| `source.js` | what all devices share, the clock, the one-at-a-time queue |
| `ble.js` | Web Bluetooth: connect, reconnect, FTMS control |
| `antusb.js`, `ant.js` | the USB stick; ANT messages, channels, ANT+ sensors |
| `sim.js` | a pretend trainer and strap |
| `road.js` | wind, drafting and resistance filtering |
| `calibration.js`, `../trainer-setup.js` | slope test, saved profiles and setup dialog |

## Use

```js
const sensors = new Sensors();
await sensors.addBluetooth("trainer");        // "trainer" | "power" | "heart" | "cadence", from a click
await sensors.addAnt({ key });                // key from the password field, on a click
sensors.live                                  // power, power3 (3 s mean), cadence, speed, heart, rr, at, sources; NaN = no reading
sensors.setSlope({ grade: 0.08, crr: 0.004, wind: 3, cw: 0.51 });
sensors.setErg(200); sensors.setErg(null);
sensors.setRider({ mass: 75, bike: 9 });      // ANT+ trainers work out the pull of the slope from this
sensors.on("problem", (e) => show(e.message)); // trouble that no click is waiting for
await sensors.close();                        // flat road, hang up, but remember the devices
```

Units: speed m/s, `rr` ms, `at` in `performance.now()` ms, grade as a fraction, **wind in m/s with a
headwind positive** (`rider.js` counts a tailwind positive, so change the sign). `cw` is the wind
resistance coefficient in kg/m: air density x drag area (0.51 is the protocols' default rider; a road
rider at sea level is about 0.44).

## ANT+ network key

Under **Devices → ANT+ stick**, enter your authorised 8-byte network key as
16 hexadecimal digits and choose **Connect stick**. See [Garmin’s ANT+ downloads](https://developer.garmin.com/ant-program/downloads/)
and [licence terms](https://developer.garmin.com/ant-program/licensing/shared-source-license/).
The app keeps the key in memory for this page only. Reloading clears it. The app
can remember device numbers but cannot reopen ANT+ without the key. Never put
a key in source, a URL, a room message or a saved profile. Bluetooth, keyboard
controls and the device simulator work without a key.

## Trainer calibration

Connect a slope-capable trainer under **Devices** and choose **Calibrate trainer**.
Start pedalling in one gear and keep your cadence steady. The test holds each slope
for six seconds, skips the first 2.5 seconds of readings and uses only the selected
trainer's own data. The ramp respects reported limits and skips duplicate commands.

* **Quick** takes about 30 seconds. It tries flat, 0.25%, 0.5%, 1% and 1.5% in your
  usual gear. Tap **I felt a step** at the first noticeable increase to finish early.
* **Pro** takes about 96 seconds per gear. Enter the chainring and rear cog tooth
  counts, then ride from flat to 1.5% in 0.1 percentage point increments. Repeat for
  other gears. Choose the matching **Active profile** before riding. Metres per
  crank turn use trainer speed, which can be virtual, so gear selection is manual.

When the trainer reports stable resistance levels, the test records the slope of the
first increase. With at least three regularly spaced increases, Pro estimates the
distance between them. Otherwise, if level data are unusable, the app looks for a
power rise above the noise on two successive slopes within 3 rpm of the flat baseline.
The first detectable change can differ from the spacing of physical brake steps.
**No clear step** leaves the current settings alone.

**Save and use** adjusts the threshold for changing slope, including drafting sent
through slope. It respects the trainer's reported increment and preserves command
precision. Virtual speed, native wind commands and target power are unchanged.
Profiles are separate for each Bluetooth ID or ANT+ device number. Select
**Automatic** to use the reported increment or default filter again.

Stopping, hiding the tab, losing readings or losing control ends the ramp. The app
requests flat when slope control is available again. A disconnected trainer cannot
receive that command until it reconnects. Check the response on real hardware before
relying on a profile. The pretend trainer exercises the workflow and has a smooth load.

## Wind and drafting

The two-channel wake model in `web/js/peloton.js` follows section 6 of *Cycling Peloton
Physics and Simulation*. It uses bike-centre distances and lateral positions in the
apparent wind. A half-metre wheel gap means 2.25 m between centres. Wakes taper over the
last 10 m of the 25 m search range. The ride smooths the drag saving over 0.4 s and applies
it only to aerodynamic force. The HUD shows that saving. A 40% saving has a much smaller
effect on total effort when most of the power is going into climbing.

The trainer follows the same raw saving with separate time constants of 1.2 s entering
shelter and 2 s leaving it. **Devices → Wind and drafting feel** scales wind and draft
from 0% (solo in still air) to 100%, with a default of 50%. The hill control is independent.
The trainer's flywheel speed, control limits and firmware affect what you feel.

* `roadLoad()` in `web/js/sensors/road.js` turns the headwind and crosswind into an equivalent
  headwind. `factor` is the fraction of drag remaining after applying the feel setting.
* Bluetooth FTMS simulation multiplies the wind coefficient by that fraction, with a
  minimum of 0.04 kg/m. ANT+ FE-C sends it in the drafting field on page 50.
  A passing penalty above 100% goes into the coefficient instead.
* **Simulate wind and drafting through slope** sends still air and the solo coefficient.
  It adds the change in aerodynamic force divided by bike and rider weight to the scaled
  road grade, limited to ±4 percentage points and then to the trainer's grade range.
  Incline-only Bluetooth trainers use this automatically. For example, at 45 km/h with
  78 kg total mass, 0.30 m² drag area, 1.225 kg/m³ air density and no wind, 70% shelter
  at half feel eases the slope by 1.31 percentage points.
* Target-power mode keeps its watt target. Runs and walks do not use the drafting model.

## How it behaves

* A reading older than 3 s, or from a lost device, is `NaN`. `has.power` and `has.heart` mean "there is a
  reading now"; `has.trainer` means a trainer is connected.
* Power comes from a power meter before a trainer. Many trainers also broadcast as an ANT+ power meter
  under the same number; that copy is not counted as a separate meter.
* The hub sends at most one simulation update per second and waits for acknowledgement.
  Each field holds its last accepted value separately, even if another field changes.
  The usual minimum changes are 0.1 percentage points of slope, 0.3 m/s of wind,
  0.01 kg/m of air resistance or 0.03 of the FE-C drafting factor.
* When the trainer reports a coarse incline increment, the hub uses 70% of a step as
  the switching threshold in either direction. With 0.5% steps, the change from 5%
  to 5.5% happens at 5.35% and the return at 5.15%. Small changes must stay beyond
  their threshold for 650 ms. Changes of twice the threshold or more need no extra wait.
* With no usable incline increment or active profile, including ANT+ FE-C, the hub holds the last
  acknowledged grade until the request differs by at least 0.35 percentage points
  for 650 ms. Changes of 0.5 points or more skip that wait. The radio keeps its
  normal precision. Returning to flat or clearing the final drafting correction
  can still release a smaller residual load.
* A command that fails is tried again after 2, 4, 8 and then 16 s.
* Grade is held to the trainer's own range (0x2AD5) if it gives a sensible one, otherwise to ±25%.
* **Bluetooth takes priority** when the same trainer appears on both radios. If Bluetooth
  takes over during ANT+ calibration, the ramp stops and the hub requests flat on the
  new slope control. The original link can still complete its pending reset to flat,
  since the two radios may belong to different trainers. Subsequent road commands
  use Bluetooth until it disconnects.
* FTMS: indications on, Request Control, Start, then commands, each waiting for its reply. Reset is never
  sent. If another program takes control, we ask for it back four times and then stop.
* Bluetooth reconnects by itself, with pauses growing from 1 to 30 s, until the device is removed.
* ANT+ searches at low priority only, so a missing strap does not disturb the trainer. A search that
  runs out (30 s) is started again. Once found, a sensor's number is remembered and only that one is
  used. Pressing the ANT+ button again searches for any device for whatever is still missing.
* ANT+ repeats messages. A repeated heart beat is not a new reading; a trainer whose measurement
  counter stands still for 2.5 s is read as 0 W.

## Limits

* ThinkRider's own service (0xFD00: calibration, smoothing, power scale, gears) is not touched.
* Bringing back Bluetooth devices at page load needs `getDevices()`, which Chrome may keep behind
  `chrome://flags/#enable-web-bluetooth-new-permissions-backend`. Without it, choose the device again.
* ANT+ power meters that send only torque pages (0x11, 0x12, 0x20) are not read.
* A power meter that goes silent when coasting reads as "no reading", not 0 W.
* Closing the tab cannot be relied on to flatten the trainer. Remove it, or call `close()`, first.
* Use the manufacturer's tools for spin-down calibration. Shift gears yourself.
  The ANT stick can be used by one program at a time.

## Not certain without hardware

* Whether this ThinkRider replies to Start (0x07) with success, and how it feels in simulation mode. Its
  feature bits (`82400000 0C600000`) promise simulation and target power; an earlier project read them,
  but never sent a command.
* Whether it answers FE-C page 54 and 71 requests. Without an answer it is assumed to accept slope and
  target power.
* The sign and use of wind in op 0x11 and page 50. The FTMS text was not at hand; headwind positive is the
  usual reading, and the FE-C byte layout was checked against GoldenCheetah.
* What a trainer does with the wind resistance coefficient. FE-C states force = coefficient / 2 x air
  speed squared x drafting factor, so the coefficient is density x drag area; FTMS has the same field and
  default and is taken to mean the same. Some trainers may ignore the field. Try the slope option above if so.
* Resistance level in 0x2AD2 is read as 16 bits signed, as GoldenCheetah does.

## Test with real devices (about 15 minutes)

1. Quit Garmin Express, Zwift, ThinkRider and other ANT+ or trainer programs, on the phone too, and
   turn off trainer control on the bike computer. Garmin Express may stay in the menu bar.
2. `python3 serve.py`, open http://127.0.0.1:8790/ in Chrome. Wet the strap and put it on; turn the
   pedals to wake the trainer.
3. **Strap, Bluetooth:** add heart rate, choose `1320-1` or `H303-…`. Compare with a watch. Take the strap
   off: the number must disappear, and return when it is worn again.
4. **Trainer, Bluetooth:** add the trainer. Check power and cadence (count turns for 30 s).
5. **Slope:** in the console (⌥⌘J) type `setInterval(() => ride.sensors.setSlope({ grade: 0.06 }), 200)` in
   the menu, not while riding. It must get heavier in a second or two. Try -0.03, then 0. Reload after.
6. **Fixed power:** `ride.sensors.setErg(150)`, change cadence, watts should settle near 150;
   `ride.sensors.setErg(null)` ends it.
7. **Dropout:** switch the trainer off for 20 s and on again. It must show lost, then connect by itself
   within about half a minute, and follow the hill again.
8. **ANT+:** remove the Bluetooth devices, plug in the stick, add ANT+. Strap and trainer must appear with
   their numbers. Repeat 4 to 6. Pull the stick out and put it back: both must return.
9. **Both ways at once:** add the trainer over Bluetooth as well. Power must not jump about, and the slope
   must still be followed.
10. Ride Hardknott for ten minutes and look for errors in the console.

**Windows:** Chrome can open the stick only with the WinUSB driver. Install it with
[Zadig](https://zadig.akeo.ie/) (choose the ANT stick, WinUSB, Replace Driver). Garmin Express will not see
the stick until its own driver is put back. **macOS:** no driver needed, but only one program can hold the
stick. **Linux:** a udev rule must let you write to `0fcf:1008` or `0fcf:1009`.
