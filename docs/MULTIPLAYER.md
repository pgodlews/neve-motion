# Riding together

`server/server.mjs` serves `web/` and runs a small relay at `/ws`. `web/js/room.js` is its client.
The relay passes numbers between the riders of a room. It does not simulate or judge anything.

    cd server && npm install && cd ..
    node server/server.mjs                 # http://localhost:7860/, or $PORT
    node --test tests/room.test.mjs

`GET /healthz` answers `{ ok, relay: "neve-motion", v: 1, rooms, riders }`. `Room.available()` reads it to
tell this server from a plain file server such as `serve.py`.

## Wire protocol, version 1

JSON text frames. `t` is the kind of message. Times on the wire are milliseconds of the server's own
clock, which starts at an arbitrary zero.

### From a rider

| Message | Fields |
|---|---|
| `hello` | `v: 1`, `room` (code, or null to make one), `name`, `look` (the appearance settings in the [look format](../.agents/skills/photo-to-rider/SKILL.md#write-and-check-the-file), without the file wrapper), `route` id, optional `kit` id. To come back: `key` from the last welcome, and `again: true` to have a forgotten room made anew under its old code |
| `state` | `s` metres along the route, `v` m/s, `g` lean in radians or 0, optional `w` watts, `c` cadence, `k` for sender clock in ms, `lag` for estimated one-way delay in ms and `lane` in metres left of centre |
| `hide` | Booleans `w` and `c`. A true flag clears that cached reading even while stopped |
| `bell`, `wave` | none |
| `say` | `i`: which of the fixed cheers (`CHEERS` in `room.js`) |
| `start` | `in`: seconds until everyone sets off. Host only |
| `finish` | `time` in seconds, optional `segment` id |
| `ping` | none; answered by `pong { at }` |

### From the server

| Message | Fields |
|---|---|
| `welcome` | `v`, `you` (id), `key` (secret, for coming back), `room`, `route`, `host` (id), `at` (clock now), `go` if a countdown is running, `riders` (the others) |
| `join` | `rider`, `host` |
| `leave` | `id`, `host` |
| `riders` | `at`, `r`: rows of `[id, s, v, w, c, 0, g, age, lane]`, one for each rider with news since the last frame. The row held true at `at - age` |
| `bell`, `wave`, `say`, `finish` | as sent, with the rider's `id`; to the others only |
| `start` | `id`, `in`, `go` (clock time to set off); to everyone, the host too |
| `error` | `reason` |

A rider in `welcome` and `join` is `{ id, name, look, kit?, st }`, where `st` is `[s, v, w, c, 0, g, age, lane]` or
null. A hidden or unavailable reading is null. A measured zero remains zero. The fixed zero
preserves the layout for version 1 clients. The relay discards legacy heart rates, and new
clients ignore that slot even on older relays. Lane may be null or absent. Remote bikes
use the standard drag area locally.
A row can belong to the receiver and should then be skipped.

Reasons after which the socket is closed: `version`, `bad-hello`, `bad-code`, `no-room`, `full`,
`server-full`, `too-many` (address limits), `no-hello`, `replaced` (the same key connected again),
`flood`. The socket stays open after `not-host`, and after `bad-message` until there have been eight.

### Rooms

* Codes are 5 characters of `23456789ABCDEFGHJKMNPQRSTUVWXYZ`. Case, spaces and dashes are ignored.
* A room keeps the route of the rider who made it. Others are told that route and switch to it.
  Changing roads leaves the room, including when importing a file or choosing a saved track.
  Personal route IDs beginning with `my-` are refused. **Leave** clears the invitation from
  the address so refreshing the page keeps you out of the room.
* The host is whoever of those present joined first: the creator, until they leave.
* A dropped rider's number and place in the order are kept for 60 s for whoever holds their key. Closing
  with code 1000 gives them up at once. An empty room lasts 60 s.

## Limits

| | |
|---|---|
| Riders in a room | 16 |
| Rooms | 2000 |
| Sockets | 4000 in all; 8 per address (an IPv6 /64 counts as one) |
| New sockets | 60 a minute per address |
| Message | 1 KB; a larger one closes the socket (1009) |
| Messages | 12 a second per socket; more are dropped, and 60 dropped in a burst closes it |
| Position frames | one per room every 250 ms |
| Silence | `hello` within 10 s; a ping every 20 s, and no answer by the next one ends the socket |

Every field's type and range is checked, and a message that fails is not relayed. Ranges: `s` 0 to
1 000 000, `v` 0 to 50, `w` 0 to 3000, `c` 0 to 250, `g` -1.6 to 1.6, `in` 0 to 120, `time` 0 to
360 000, `lane` −20 to 20, `lag` 0 to 300. Ids of routes, segments and kits use letters, digits, `_`, `-` and `.`, up to 64 characters.

The address is the first entry of `X-Forwarded-For` when there is one. A client can forge that, so the
per-address limits hold back accidents and lazy abuse only; the totals hold regardless.

## Privacy

* Anyone with the room code can join. Members receive your display name, built-in look,
  optional kit ID, position, lean, speed and finish results. Lane and distance on the
  shared route place your rider in the scene. GPS coordinates stay local.
* **Share power** and **Share cadence** start enabled under **Friends**. Each switch is
  saved separately in this browser. Turning one off omits the reading from outgoing
  updates and clears its last value on the relay. Reconnecting clears both cached readings.
* Heart rate is never sent to the room. It remains available on your dashboard and in
  local history and [files you export](FILES.md#what-is-written).
* There is no free chat. The display name is the one piece of free text: control and invisible characters
  are removed and it is cut to 20 characters, but it is not escaped. **Show it with `textContent`, never `innerHTML`.**
* Nothing is written to disk and there are no accounts, cookies or analytics. The server logs no rides,
  names or addresses. Rooms are in memory until 60 s after the last rider leaves, and addresses are
  counted in memory for as long as they are connected, or about a minute. The host (Hugging Face) keeps its own logs.
* The page keeps the room code and its key in `sessionStorage` over a reload, for that tab only.

## Client

```js
import { Room, CHEERS, REASONS } from "./room.js";
if (await Room.available()) { /* show the multiplayer part of the menu */ }
const room = new Room();                                        // one per page; new Room({ url }) for a relay elsewhere
const { code, you, route } = await room.join({ code, name, look, route, kit });   // rejects with an Error that has .reason
```

* Use `room.setSharing({ power: false, cadence: true })` to share cadence alone.
* Call `room.send({ s, v, w, c, g, lane })` every frame. The client estimates one-way
  latency from half a ping round trip on join and roughly every 30 seconds.
* `room.predict(id, performance.now())` estimates the current wheel position for drafting
  from the last two reports, with bounded acceleration and sideways speed. It stops
  extrapolating at 600 ms. Shelter fades from there to zero at 1.5 s.
* `room.at(id, performance.now())` gives the metres at which to draw a rider, easing
  corrections toward the prediction. Both methods return `null` before the first
  report. Use the performance clock for these calls.
* `room.bell()`, `wave()`, `say(i)`, `start(seconds)`, `finish({ time, segment })` return false when not connected.
* Also: `room.you`, `route`, `host`, `isHost`, `connected`, `others`, `code`, `link`, `leave()`.
* `room.on(kind, fn)` returns a function that removes the handler. Register before `join`.

| Event | Handler gets |
|---|---|
| `join`, `leave`, `bell`, `wave` | the rider from `others`. Those already in the room when you join are in `others` and get no `join`; your own `leave()` gives a `leave` for each |
| `say` | rider, text, index |
| `finish` | rider, `{ time, segment }` |
| `start` | `{ at, in, by }`: `at` is the `performance.now()` to set off at. May come again for the same start after a reconnection, or during `join` |
| `state` | ids that have news |
| `close` | `{ reason, retry }`: the line dropped. With `retry: true` it is already trying again (0.5 s, doubling to 15 s), and this comes again for each failed try |
| `open` | `{ code, you, route }`: back in the room. `you` may have changed |
| `error` | `{ reason, text }`, for example `not-host` |
