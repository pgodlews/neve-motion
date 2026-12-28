#!/usr/bin/env python3
"""Build route files from the OpenStreetMap services on a configured SSH host.

    python3 tools/make_route.py struggle      one route (or several ids)
    python3 tools/make_route.py --all         every route in the table
    python3 tools/make_route.py --text        only names, words and segments, in the files already there

Asks the OSRM router for the road line through the waypoints. OSRM here only knows cars, so walks
(and one closed road) use a small shortest-path search over the OpenStreetMap ways instead. Then
asks the PostGIS copy of OpenStreetMap for what stands beside the line: walls, fences, hedges,
cattle grids, gates, streams, bridges and named places. Writes web/routes/<id>.json in longitude,
latitude; the page converts to the National Grid itself, with the same code that places the map
tiles. web/routes/index.json is rebuilt from the files present.

Standard library only. Set NEVE_MOTION_OSM_HOST to an SSH alias configured for batch access."""
from __future__ import annotations

import heapq
import json
import math
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

HOST = os.environ.get("NEVE_MOTION_OSM_HOST")
OSRM = "osm-routing-1"                      # container names on the host
GIS = "osm-gis-1"
OUT = Path(__file__).resolve().parent.parent / "web" / "routes"
LIDAR = "https://huggingface.co/api/datasets/pgodlews/neve-england-lidar-1m/tree/main/compact/dtm?limit=1000"

# kind: ride or hike. via: waypoints, longitude then latitude. router: "ways" searches the map's own
# ways instead of asking OSRM (always so for a hike). half: half the width of the tarmac or path, metres.
# fixed: --all leaves the line and what stands beside it alone. segments: name, foot, top, a line of fact;
# the ends are moved onto the route line.
ROUTES = {
    "hardknott": {
        "name": "Hardknott and Wrynose", "where": "Eskdale to Little Langdale, Cumbria", "kind": "ride", "region": "Lake District", "difficulty": 5,
        "fixed": True,                                         # its line stays as it is: --all refreshes only the words
        # Rider reports of free-ranging sheep on both passes. Approximate
        # extent between mapped cattle grids, in metres from Eskdale.
        "openSheep": [[4202, 13854]],
        "blurb": "England's steepest road. From Eskdale over Hardknott Pass, down to Cockley Beck, "
                 "then over Wrynose Pass to Fell Foot.",
        "via": [(-3.2760, 54.3952), (-3.1853, 54.4030), (-3.1608, 54.4072), (-3.1150, 54.4165), (-3.0760, 54.4195)],
        "segments": [("Hardknott Pass, from Eskdale", (-3.21481, 54.39968), (-3.184886, 54.402812), "2.2 km at 13%, with hairpins signed at 1 in 3"),
                     ("Wrynose Pass, from Cockley Beck", (-3.16127, 54.40521), (-3.116341, 54.414256), "3.2 km at 5%: a gentle valley floor, then a steep last half kilometre")],
    },
    "struggle": {
        "name": "The Struggle and Kirkstone Pass", "where": "Ambleside to Patterdale, Cumbria", "kind": "ride", "region": "Lake District", "difficulty": 4,
        "blurb": "The back road out of Ambleside, known simply as The Struggle, climbs from the middle of town to the inn at the "
                 "top of Kirkstone Pass. At 454 m it is the highest pass in the Lake District open to motor traffic, and the far "
                 "side drops past Brothers Water to Patterdale.", "half": 2.4,
        "via": [(-2.96339, 54.43385), (-2.9369, 54.4523), (-2.92426, 54.51665), (-2.93188, 54.53364)],
        "segments": [("Kirkstone Pass, by The Struggle", (-2.96339, 54.43385), (-2.924834, 54.466062), "4.9 km at 8%, with the steepest ramps at the bottom and near the top"),
                     ("The Struggle, 2023 championship course", (-2.959073, 54.434018), (-2.925526, 54.464015), "The National Hill Climb of 2023: 2.7 miles, from Kirkstone Close to just short of the main road")],
    },
    "honister": {
        "name": "Honister Pass", "where": "Rosthwaite to Buttermere, Cumbria", "kind": "ride", "region": "Lake District", "difficulty": 4,
        "blurb": "A flat run through Borrowdale, then a wall out of Seatoller with ramps of 1 in 4 up to the slate mine at "
                 "Honister Hause. The far side falls down a boulder-strewn valley to Gatesgarth and along Buttermere.", "half": 2.4,
        "via": [(-3.14969, 54.52584), (-3.19896, 54.51148), (-3.25508, 54.53057), (-3.27668, 54.54138)],
        "segments": [("Honister Pass, from Seatoller", (-3.16858, 54.51419), (-3.198308, 54.511453), "2.1 km at 11%, with ramps of 1 in 4")],
    },
    "great-dun-fell": {
        "name": "Great Dun Fell", "where": "Knock to the radar station, Cumbria", "kind": "ride", "region": "Pennines", "difficulty": 5,
        "blurb": "The highest surfaced road in England, a private service road to the radar station at the top of the Pennines. "
                 "It is shut to public motor traffic but open to bikes until just below the dome, and it gains over 600 m from "
                 "the village of Knock.", "router": "ways",
        "via": [(-2.4995, 54.6436), (-2.48909, 54.6532), (-2.45869, 54.66375), (-2.4441, 54.6726), (-2.4506328, 54.6833401)],
        "segments": [("Great Dun Fell, from Knock", (-2.49952, 54.6436), (-2.450633, 54.68334), "7.1 km at 9%, to the end of the highest road in England")],
    },
    "buttertubs": {
        "name": "Buttertubs Pass", "where": "Hawes to Muker, North Yorkshire", "kind": "ride", "region": "Yorkshire Dales", "difficulty": 4,
        "blurb": "The high road from Wensleydale to Swaledale, named after the deep limestone potholes beside it near the top. "
                 "The first stage of the 2014 Tour de France went over it from the Hawes side.", "half": 2.2,
        "via": [(-2.20025, 54.30421), (-2.19447, 54.31416), (-2.20758, 54.33084), (-2.20486, 54.35513), (-2.1663, 54.37737), (-2.142179, 54.376048)],
        "segments": [("Buttertubs Pass, from Hawes", (-2.19051, 54.31102), (-2.204786, 54.355229), "5.5 km at 5%, with a steep pitch above Simonstone")],
    },
    "fleet-moss": {
        "name": "Fleet Moss", "where": "Hawes to Hubberholme, North Yorkshire", "kind": "ride", "region": "Yorkshire Dales", "difficulty": 4,
        "blurb": "Often called the highest road in Yorkshire, 589 m at the top. The way up from Hawes through Gayle saves its "
                 "steepest ramps for the last two kilometres, and then the road runs down Langstrothdale beside the young River "
                 "Wharfe.", "half": 1.9,
        "via": [(-2.201, 54.30422), (-2.21287, 54.27805), (-2.21831, 54.24796), (-2.19377, 54.22404), (-2.11475, 54.19951)],
        "segments": [("Fleet Moss, from Gayle", (-2.1996, 54.29777), (-2.213433, 54.253762), "5.4 km at 6%, but far steeper than that near the top")],
    },
    "rosedale": {
        "name": "Rosedale Chimney Bank", "where": "Rosedale Abbey to Hutton-le-Hole, North Yorkshire", "kind": "ride", "region": "North York Moors", "difficulty": 4,
        "blurb": "Signed at 1 in 3, Chimney Bank shares the title of England's steepest road with Hardknott. It climbs straight "
                 "out of Rosedale Abbey, takes its name from a mine chimney pulled down in 1972, and then crosses open moor to "
                 "Hutton-le-Hole.", "half": 2.0,
        "via": [(-0.87396, 54.3488), (-0.89304, 54.34174), (-0.90668, 54.31062), (-0.918244, 54.30228)],
        "segments": [("Rosedale Chimney Bank", (-0.8872, 54.3511), (-0.893217, 54.341578), "1.3 km at 13%, signed at 1 in 3")],
    },
    "winnats": {
        "name": "Winnats Pass and Mam Nick", "where": "Hope to Edale, Derbyshire", "kind": "ride", "region": "Peak District", "difficulty": 4,
        "blurb": "A narrow limestone gorge above Castleton that has carried the through traffic since landslips closed the main "
                 "road under Mam Tor in 1979. From the top the route goes on over Mam Nick, with all of Edale below.", "half": 2.4,
        "via": [(-1.748, 53.3478), (-1.801, 53.3414), (-1.8137, 53.34727), (-1.8161, 53.3638)],
        "segments": [("Winnats Pass", (-1.79156, 53.34155), (-1.81, 53.34132), "1.4 km at 12%, and close to 20% in the gorge"),
                     ("Winnats Pass, 2021 championship course", (-1.792977, 53.341343), (-1.804826, 53.342556), "The National Hill Climb of 2021: 985 yards, from the lower cattle grid to the upper one")],
    },
    "holme-moss": {
        "name": "Holme Moss", "where": "Holmfirth to Woodhead, West Yorkshire", "kind": "ride", "region": "Peak District", "difficulty": 4,
        "blurb": "The A6024 from the Holme Valley to the moor-top transmitter mast, with the last bends in full view on the way "
                 "up. The second stage of the 2014 Tour de France climbed it, and the far side drops fast to Woodhead.", "half": 3.0,
        "via": [(-1.79252, 53.56825), (-1.83588, 53.55066), (-1.85321, 53.53586), (-1.85996, 53.50007)],
        "segments": [("Holme Moss, from Holmbridge", (-1.81947, 53.55732), (-1.856454, 53.529522), "4.8 km at 7%, to the transmitter mast")],
    },
    "cragg-vale": {
        "name": "Cragg Vale", "where": "Mytholmroyd to Littleborough, West Yorkshire", "kind": "ride", "region": "Pennines", "difficulty": 2,
        "blurb": "Billed as the longest continuous gradient in England: 968 feet of climbing in five and a half miles. It is "
                 "never steep, only relentless, from Mytholmroyd to the reservoirs of Blackstone Edge.", "half": 3.0,
        "via": [(-1.9833, 53.7287), (-2.0263, 53.67473), (-2.08944, 53.645)],
        "segments": [("Cragg Vale, from Mytholmroyd", (-1.98331, 53.7287), (-2.039222, 53.659197), "9.2 km at 3%, with hardly a flat metre")],
    },
    "cat-and-fiddle": {
        "name": "Cat and Fiddle", "where": "Macclesfield to Buxton, Cheshire and Derbyshire", "kind": "ride", "region": "Peak District", "difficulty": 3,
        "blurb": "The A537 over the moors from Macclesfield to Buxton, named after the old inn at the top, long known as the "
                 "second highest in England. The climb is long and steady rather than steep, with a succession of sweeping bends.", "half": 3.3,
        "via": [(-2.11203, 53.25814), (-2.0488, 53.25872), (-2.01785, 53.25875), (-1.98756, 53.23899), (-1.95152, 53.24514), (-1.923185, 53.257536)],
        "segments": [("Cat and Fiddle, from Macclesfield", (-2.11203, 53.25814), (-1.999779, 53.243905), "10.6 km at 3%, with a short dip halfway")],
    },
    "mow-cop": {
        "name": "Mow Cop Killer Mile", "where": "Scholar Green to Mow Cop, Cheshire and Staffordshire", "kind": "ride", "region": "Cheshire and Staffordshire", "difficulty": 4,
        "blurb": "A mile of road from the railway crossing to the mock castle on the hilltop, known as the Killer Mile. It starts "
                 "gently and gets harder all the way, with the worst of it, signed at 1 in 4, just before the top.", "half": 2.4,
        "via": [(-2.25256, 53.11173), (-2.23511, 53.11931), (-2.22011, 53.11372), (-2.20887, 53.11465), (-2.19842, 53.12519)],
        "segments": [("The Killer Mile", (-2.23448, 53.11902), (-2.21439, 53.11428), "1.6 km at 11%, signed at 1 in 4 near the top")],
    },
    "cheddar": {
        "name": "Cheddar Gorge", "where": "Cheddar to Priddy, Somerset", "kind": "ride", "region": "Mendips", "difficulty": 2,
        "blurb": "The road through England's largest gorge, with limestone cliffs on both sides of the bends. The steep part is "
                 "short and low down; after that it is a gentle pull onto the Mendip plateau and across to Priddy.", "half": 3.0,
        "via": [(-2.7767, 51.2753), (-2.755, 51.28724), (-2.72515, 51.27685), (-2.70984, 51.27002), (-2.6795, 51.2561)],
        "segments": [("Cheddar Gorge", (-2.76915, 51.28173), (-2.73566, 51.27804), "4.0 km at 5%, steepest in the second kilometre")],
    },
    "porlock": {
        "name": "Porlock Hill", "where": "Porlock to Lynmouth, Somerset and Devon", "kind": "ride", "region": "Exmoor", "difficulty": 5,
        "blurb": "Widely called the steepest A road in Britain, signed at 1 in 4 as it leaves the village through two tight "
                 "bends. Beyond the top the A39 runs along the edge of Exmoor above the sea and drops down Countisbury Hill to "
                 "Lynmouth.", "half": 3.0,
        "via": [(-3.57637, 51.20844), (-3.60473, 51.20588), (-3.69221, 51.21515), (-3.82758, 51.23066)],
        "segments": [("Porlock Hill", (-3.59915, 51.20893), (-3.64492, 51.20457), "3.8 km at 10%, signed at 1 in 4 on the first bends")],
    },
    "box-hill": {
        "name": "Box Hill", "where": "Burford Bridge to Headley, Surrey", "kind": "ride", "region": "Surrey Hills", "difficulty": 2,
        "blurb": "The Zig Zag Road is one of the most ridden climbs in the country, gentle, smooth and hairpinned. In 2012 the "
                 "Olympic road races came up it, nine times for the men and twice for the women.", "half": 2.3, "router": "ways",
        "via": [(-0.32371, 51.27015), (-0.32283, 51.25786), (-0.31465, 51.25404), (-0.31111, 51.24784), (-0.29973, 51.24814), (-0.27561, 51.25509), (-0.26589, 51.26296), (-0.272948, 51.277239)],
        "segments": [("Box Hill, Zig Zag Road", (-0.32283, 51.25786), (-0.31111, 51.24784), "2.7 km at 5%, to the viewpoint")],
    },
    "ditchling": {
        "name": "Ditchling Beacon", "where": "Ditchling to Brighton, East Sussex", "kind": "ride", "region": "South Downs", "difficulty": 3,
        "blurb": "The last big climb of the London to Brighton ride, straight up the north face of the South Downs. The 1994 Tour "
                 "de France also came over it on the way to Brighton, and the sea is in sight from the top.", "half": 2.4,
        "via": [(-0.114065, 50.927654), (-0.10909, 50.90422), (-0.10461, 50.90074), (-0.11913, 50.86972)],
        "segments": [("Ditchling Beacon", (-0.11549, 50.90813), (-0.104666, 50.9007), "1.4 km at 10%, with ramps of about 1 in 7")],
    },
    "haytor": {
        "name": "Haytor", "where": "Bovey Tracey to Widecombe-in-the-Moor, Devon", "kind": "ride", "region": "Dartmoor", "difficulty": 4,
        "blurb": "From Bovey Tracey up to the granite of Haytor Rocks, a summit finish in the Tour of Britain in 2013 and 2016. "
                 "The road then crosses the open moor and drops steeply to Widecombe.", "half": 2.6,
        "via": [(-3.67628, 50.591639), (-3.74243, 50.58236), (-3.78492, 50.57542), (-3.811, 50.577)],
        "segments": [("Haytor, from Bovey Tracey", (-3.69004, 50.59211), (-3.75425, 50.57709), "5.4 km at 6%, a Tour of Britain finish")],
    },
    "scafell-pike": {
        "name": "Scafell Pike", "where": "Wasdale Head to the summit, Cumbria", "kind": "hike", "region": "Lake District", "difficulty": 4,
        "blurb": "The shortest of the usual ways up England's highest mountain, 978 m. From Wasdale Head it follows Lingmell Gill "
                 "and Brown Tongue to Hollow Stones, then swings round by Lingmell Col to the boulder field at the top.", "half": 0.6,
        "via": [(-3.2706, 54.45509), (-3.2474, 54.4549), (-3.2329, 54.4542), (-3.2189, 54.4584), (-3.2117, 54.4543)],
        "segments": [("Scafell Pike, from Wasdale Head", (-3.26569, 54.45714), (-3.211718, 54.454258), "4.4 km and 910 m of climbing, by Brown Tongue and Lingmell Col")],
    },
    "helvellyn": {
        "name": "Helvellyn by Striding Edge", "where": "Glenridding, over the summit and down by Swirral Edge, Cumbria", "kind": "hike", "region": "Lake District", "difficulty": 5,
        "blurb": "England's best known ridge walk: up from Glenridding to the Hole-in-the-Wall, then along the rock crest of "
                 "Striding Edge to the 950 m summit. The way down is by Swirral Edge, past Red Tarn and the old Greenside lead "
                 "mine.", "half": 0.6,
        "via": [(-2.9499, 54.5443), (-2.9799, 54.5382), (-2.9914, 54.5309), (-3.00453, 54.52552), (-3.01079, 54.52572), (-3.01754, 54.52697), (-3.0179, 54.5292), (-3.00508, 54.53052), (-2.98399, 54.54788), (-2.96058, 54.54549)],
        "segments": [("Helvellyn, from Glenridding", (-2.9501, 54.54425), (-3.017539, 54.52697), "6.1 km and about 800 m of climbing, by Striding Edge"),
                     ("Striding Edge, from the Hole-in-the-Wall", (-2.99136, 54.53097), (-3.017539, 54.52697), "2.1 km: the crest, with some easy scrambling, and the last pull to the summit")],
    },
    "mam-tor": {
        "name": "Mam Tor and the Great Ridge", "where": "Castleton to Hope, Derbyshire", "kind": "hike", "region": "Peak District", "difficulty": 2,
        "blurb": "Up the broken tarmac of the old main road, closed for good by landslips in 1979, to the hillfort on Mam Tor. "
                 "Then the paved ridge path over Hollins Cross and Back Tor to Lose Hill, and down to Hope.", "half": 0.8,
        "via": [(-1.7765, 53.343), (-1.79248, 53.34272), (-1.80061, 53.35079), (-1.80257, 53.35183), (-1.80338, 53.35091), (-1.80387, 53.34707), (-1.81073, 53.34631), (-1.8096, 53.3493), (-1.7973, 53.3574), (-1.77142, 53.3649), (-1.74308, 53.35056)],
        "segments": [("Mam Tor, from Castleton", (-1.77629, 53.34303), (-1.809719, 53.349175), "4.4 km at 7%, by the old road and Mam Nick"),
                     ("The Great Ridge, Mam Tor to Lose Hill", (-1.809719, 53.349175), (-1.771418, 53.36489), "3.3 km along the crest")],
    },
}


# Races and other long courses are described one to a file in tools/races/<id>.json (see tools/README.md), so that
# several can be worked on at once. A file holds the same keys as an entry above, with lists for the pairs, and may add:
#   "parts":      [{"via": [[lon, lat], ...], "times": 3, "router": "road" | "ways", "relation": "South Downs Way"}, ...]
#                 the course in pieces, each routed once and laid end to end `times` times: laps of a circuit
#   "race":       {"event", "date", "start", "winner", "time", "laps", ...}: what is known of the real race
#   "collection": the heading it is listed under
#   "sources":    where the course was read from (kept in the definition, not copied to the route file)
RACES = Path(__file__).resolve().parent / "races"
for _f in sorted(RACES.glob("*.json")):
    _d = json.loads(_f.read_text())
    if _d.get("id") != _f.stem:
        sys.exit(f"{_f.name}: its id must be {_f.stem}")
    if _d["id"] in ROUTES:
        sys.exit(f"{_f.name}: {_d['id']} is already in the table")
    _d["name"] = "Unofficial · " + _d["name"]
    _d.setdefault("segments", []); _d.setdefault("fixed", True); _d["slim"] = True
    _d["segments"] = [(s[0], tuple(s[1]), tuple(s[2]), s[3] if len(s) > 3 else "") for s in _d["segments"]]
    ROUTES[_d["id"]] = _d


def parts_of(r) -> list[dict]:
    """The pieces a course is routed in. Without "parts" it is one piece through "via"."""
    return [{"via": [tuple(p) for p in q["via"]], "times": int(q.get("times", 1)), "router": q.get("router") or r.get("router"), "relation": q.get("relation"), "as": q.get("as") or r.get("as") or r["kind"]}
            for q in (r.get("parts") or [{"via": r["via"]}])]


def ssh(command: str, stdin: str | None = None) -> str:
    if not HOST:
        sys.exit("Set NEVE_MOTION_OSM_HOST to the SSH host running OSRM and PostGIS.")
    r = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", HOST, command],
                       input=stdin, capture_output=True, text=True, timeout=300)
    if r.returncode:
        sys.exit(f"{command.split()[0]} on {HOST} failed: {r.stderr.strip()[:400]}")
    return r.stdout


def metres(a, b) -> float:
    """Distance between two lon/lat points, on the ellipsoid, for short legs."""
    f = math.radians((a[1] + b[1]) / 2); w = 1 - 0.00669438 * math.sin(f) ** 2
    return math.hypot(math.radians(b[0] - a[0]) * 6378137 / math.sqrt(w) * math.cos(f),
                      math.radians(b[1] - a[1]) * 6378137 * (1 - 0.00669438) / w ** 1.5)


def length(line) -> float:
    return sum(metres(a, b) for a, b in zip(line, line[1:]))


def tidy(line) -> list[list[float]]:
    out: list[list[float]] = []
    for lon, lat in line:
        p = [round(lon, 6), round(lat, 6)]
        if not out or p != out[-1]:
            out.append(p)
    return out


def road(via) -> tuple[list[list[float]], list[str]]:
    """The way by car through the waypoints, from OSRM, and the names of the roads it takes."""
    ip = ssh("docker inspect %s --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}'" % OSRM).split()[0]
    pts = ";".join(f"{lon},{lat}" for lon, lat in via)
    d = json.loads(ssh(f"curl -s 'http://{ip}:5000/route/v1/driving/{pts}?overview=full&geometries=geojson&continue_straight=true&steps=true'"))
    if d.get("code") != "Ok":
        sys.exit(f"router: {d.get('code')} {d.get('message')}")
    for p, w in zip(via, d["waypoints"]):
        if w["distance"] > 60:
            print(f"   waypoint {p} is {w['distance']:.0f} m from the road it was moved to")
    r = d["routes"][0]
    return tidy(r["geometry"]["coordinates"]), [f"{s.get('ref') or ''} {s['name']}".strip() + f" {s['distance'] / 1000:.1f}"
                                                for leg in r["legs"] for s in leg["steps"] if s["distance"] > 0]


FOOT = ("path", "footway", "bridleway", "track", "steps", "pedestrian", "service", "unclassified", "residential", "tertiary")
WHEEL = ("service", "unclassified", "residential", "tertiary", "secondary", "primary")
RUN = FOOT + ("living_street", "cycleway", "secondary", "primary", "trunk")       # a road race is run on closed main roads

WAYS = """
select json_build_array(coalesce(highway, route), name, ST_AsGeoJSON(d.geom, 7)::json->'coordinates')
from uk_osm_line, lateral ST_Dump(way) d
where way && ST_MakeEnvelope({box}, 4326) and {which};
"""


def paths(via, kind, relation=None) -> tuple[list[list[float]], list[str]]:
    """The shortest way through the waypoints along the map's own ways: paths and lanes on foot, roads for a ride.
    With `relation`, only along the ways of the route relation of that name (a national trail, say)."""
    foot = kind in ("hike", "run"); own = "foot" if foot else "bicycle"; pad = 0.02
    box = ",".join(str(round(v, 5)) for v in (min(p[0] for p in via) - pad, min(p[1] for p in via) - pad, max(p[0] for p in via) + pad, max(p[1] for p in via) + pad))
    kinds = ",".join(f"'{k}'" for k in (RUN if kind == "run" else FOOT if foot else WHEEL))
    which = ("osm_id < 0 and route is not null and name = '%s'" % relation.replace("'", "''") if relation else
             f"highway in ({kinds}) and coalesce({own}, '') not in ('no', 'private') and (coalesce(access, '') not in ('no', 'private') or {own} in ('yes', 'designated', 'permissive'))")
    out = ssh(f"docker exec -i {GIS} psql -U postgres -d osm_gis -At", WAYS.format(box=box, which=which))
    graph: dict[tuple, dict[tuple, tuple[float, str]]] = {}
    for row in out.splitlines():
        highway, name, pts = json.loads(row)
        for a, b in zip(pts, pts[1:]):
            a, b, w = tuple(a), tuple(b), metres(a, b)
            for p, q in ((a, b), (b, a)):
                if w < graph.setdefault(p, {}).get(q, (1e18,))[0]:
                    graph[p][q] = (w, name or highway)
    if not graph:
        sys.exit("no ways here")
    seen: set[tuple] = set(); core: set[tuple] = set()          # the joined-up network, without ways that touch nothing
    for p in graph:
        if p not in seen:
            seen.add(p); part, todo = {p}, [p]
            while todo:
                for q in graph[todo.pop()]:
                    if q not in part:
                        part.add(q); todo.append(q)
            seen |= part; core = max(core, part, key=len)
    stops = [min(core, key=lambda q: metres(p, q)) for p in via]
    for p, q in zip(via, stops):
        if metres(p, q) > 60:
            print(f"   waypoint {p} is {metres(p, q):.0f} m from the way it was moved to")
    line, names = [stops[0]], []
    for a, b in zip(stops, stops[1:]):
        best, back, heap = {a: 0.0}, {}, [(0.0, a)]
        while heap:
            d, p = heapq.heappop(heap)
            if p == b:
                break
            if d > best[p]:
                continue
            for q, (w, _) in graph[p].items():
                if d + w < best.get(q, 1e18):
                    best[q] = d + w; back[q] = p; heapq.heappush(heap, (d + w, q))
        if b not in best:
            sys.exit(f"no way from {a} to {b}")
        leg = [b]
        while leg[-1] != a:
            leg.append(back[leg[-1]])
        leg.reverse(); line += leg[1:]
        for p, q in zip(leg, leg[1:]):
            w, name = graph[p][q]
            if names and names[-1][0] == name:
                names[-1][1] += w
            else:
                names.append([name, w])
    line = tidy(line); i = 0
    while i < len(line):                                       # a waypoint a little off the way leaves a short spur, out and back
        j = max((j for j in range(i + 1, len(line)) if line[j] == line[i] and length(line[i:j + 1]) < 150), default=i)
        del line[i:j]; i += 1
    return line, [f"{n} {w / 1000:.1f}" for n, w in names if w > 60]


def to_bng(lon, lat) -> tuple[float, float]:
    """WGS84 to the British National Grid (Helmert, a few metres), as in web/js/geo.js."""
    D = math.pi / 180
    f, l, a, b = lat * D, lon * D, 6378137, 6356752.314245
    e = 1 - b * b / (a * a); v = a / math.sqrt(1 - e * math.sin(f) ** 2)
    x, y, z = v * math.cos(f) * math.cos(l), v * math.cos(f) * math.sin(l), v * (1 - e) * math.sin(f)
    s, rx, ry, rz = 1 + 20.4894e-6, *(r * D / 3600 for r in (-0.1502, -0.247, -0.8421))
    x, y, z = -446.448 + s * x - rz * y + ry * z, 125.157 + rz * x + s * y - rx * z, -542.06 - ry * x + rx * y + s * z
    a, b = 6377563.396, 6356256.909; e = 1 - b * b / (a * a); p = math.hypot(x, y); f = math.atan2(z, p * (1 - e))
    for _ in range(6):
        f = math.atan2(z + e * a / math.sqrt(1 - e * math.sin(f) ** 2) * math.sin(f), p)
    F, f0, l = 0.9996012717, 49 * D, math.atan2(y, x) + 2 * D
    n = (a - b) / (a + b); d, t = f - f0, f + f0
    arc = b * F * ((1 + n + 1.25 * n * n + 1.25 * n ** 3) * d - (3 * n + 3 * n * n + 2.625 * n ** 3) * math.sin(d) * math.cos(t)
                   + (1.875 * n * n + 1.875 * n ** 3) * math.sin(2 * d) * math.cos(2 * t) - 35 / 24 * n ** 3 * math.sin(3 * d) * math.cos(3 * t))
    s, c, t = math.sin(f), math.cos(f), math.tan(f); q = 1 - e * s * s
    v = a * F / math.sqrt(q); r = a * F * (1 - e) / q ** 1.5; h = v / r - 1
    N = arc - 100000 + v / 2 * s * c * l ** 2 + v / 24 * s * c ** 3 * (5 - t * t + 9 * h) * l ** 4 + v / 720 * s * c ** 5 * (61 - 58 * t * t + t ** 4) * l ** 6
    E = 400000 + v * c * l + v / 6 * c ** 3 * (v / r - t * t) * l ** 3 + v / 120 * c ** 5 * (5 - 18 * t * t + t ** 4 + 14 * h - 58 * t * t * h) * l ** 5
    return E, N


def square(E, N) -> str:
    """Name of the 10 km square holding a point, e.g. NY20."""
    al = "ABCDEFGHJKLMNOPQRSTUVWXYZ"; i, j = int(E // 10000), int(N // 10000); row, col = 19 - j // 10, i // 10
    return al[row - row % 5 + (col + 10) // 5] + al[row % 5 * 5 + col % 5] + str(i % 10) + str(j % 10)


def surveyed() -> set[str]:
    """The 10 km squares that have LiDAR ground."""
    url, out = LIDAR, set()
    while url:
        with urllib.request.urlopen(url, timeout=60) as r:
            out |= {Path(f["path"]).stem for f in json.load(r) if f["path"].endswith(".nvpk")}
            more = re.search(r'<([^>]+)>; rel="next"', r.headers.get("Link") or "")
        url = more and more.group(1)
    return out


def check(line, via, tiles) -> tuple[list[str], list[str]]:
    """The 10 km squares under the line, and what looks wrong with it."""
    bad, km, legs = [], length(line) / 1000, length(via) / 1000
    if km > 1.6 * legs:
        bad.append(f"{km:.1f} km for {legs:.1f} km of straight legs: a detour?")
    gap = max(range(len(line) - 1), key=lambda i: metres(line[i], line[i + 1]))
    if metres(line[gap], line[gap + 1]) > 500:
        bad.append(f"a gap of {metres(line[gap], line[gap + 1]):.0f} m between two points, at {line[gap]}")
    # The page finds the nearest point of the road to anything, so the line must not run beside itself.
    dense, cells, at = [], {}, 0.0
    grid = [to_bng(*p) for p in line]; squares: list[str] = []
    for (x0, y0), (x1, y1) in zip(grid, grid[1:]):
        d = math.hypot(x1 - x0, y1 - y0); n = max(1, math.ceil(d / 4))
        for i in range(n):
            dense.append((x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, at + d * i / n))
        at += d
    twice = 0
    for x, y, s in dense + [(*grid[-1], at)]:
        q = square(x, y)
        if q not in squares:
            squares.append(q)
        c = (int(x // 8), int(y // 8))
        twice += any(s - t > 100 and math.hypot(x - u, y - v) < 6 for i in (-1, 0, 1) for j in (-1, 0, 1) for u, v, t in cells.get((c[0] + i, c[1] + j), ()))
        cells.setdefault(c, []).append((x, y, s))
    if twice:
        bad.append(f"about {twice * 4} m within 6 m of an earlier part of the line")
    bad += [f"no LiDAR for {q}" for q in squares if q not in tiles]
    return squares, bad


SQL = """
with r as (select ST_GeomFromText('{wkt}', 4326) as g),
     near as (select ST_Buffer(g::geography, {reach})::geometry as g from r)
select json_build_object(
  'lines', (select coalesce(json_agg(json_build_object(
      'kind', coalesce(l.barrier, l.waterway, case when l.bridge is not null and l.bridge <> 'no' then 'bridge' end, l.highway),
      'group', case when l.barrier is not null then 'barrier' when l.waterway is not null then 'water'
                    when l.bridge is not null and l.bridge <> 'no' then 'bridge' else 'way' end,
      'name', l.name, 'surface', l.surface,
      'pts', (select json_agg(json_build_array(round(ST_X(d.geom)::numeric, 6), round(ST_Y(d.geom)::numeric, 6)) order by d.path)
              from ST_DumpPoints(part.geom) d))), '[]'::json)
    from near, uk_osm_line l, lateral ST_Dump(ST_Intersection(l.way, near.g)) part      -- a way may leave the strip and come back
    where l.way && near.g and ST_Intersects(l.way, near.g)
      and (l.barrier in ('wall', 'fence', 'hedge', 'retaining_wall', 'guard_rail')
           or l.waterway in ('stream', 'river')
           or (l.bridge is not null and l.bridge <> 'no' and l.highway is not null)
           or ({ways} and l.highway in ('path', 'footway', 'bridleway', 'steps', 'track', 'unclassified', 'tertiary', 'secondary', 'primary', 'residential', 'service')))),
  'points', (select coalesce(json_agg(json_build_object(
      'kind', coalesce(p.barrier, p."natural", p.place, p.tourism, p.amenity, p.historic, p.highway, p.man_made),
      'name', p.name, 'ele', p.ele,
      'lon', round(ST_X(p.way)::numeric, 6), 'lat', round(ST_Y(p.way)::numeric, 6))), '[]'::json)
    from uk_osm_point p, near
    where p.way && near.g and ST_Intersects(p.way, near.g)
      and (p.barrier in ('cattle_grid', 'gate') or p."natural" in ('peak', 'saddle') or p.place is not null
           or p.tourism in ('viewpoint', 'information', 'attraction') or p.amenity in ('pub', 'cafe', 'parking', 'telephone')
           or p.historic is not null or p.highway in ('passing_place') or p.man_made in ('cairn'))),
  'far', (select coalesce(json_agg(json_build_object('kind', 'peak', 'name', p.name, 'ele', p.ele,
      'lon', round(ST_X(p.way)::numeric, 6), 'lat', round(ST_Y(p.way)::numeric, 6))), '[]'::json)
    from uk_osm_point p, r
    where p."natural" = 'peak' and p.name is not null and p.way && ST_Expand(r.g, 0.06) and ST_DWithin(p.way::geography, r.g::geography, 4000))
);
"""


def beside(line, reach=220, ways=True) -> dict:
    """What the map has beside a line. A long line is asked about a few kilometres at a time, to keep each question to the
    shared database small; what two pieces both see is kept once."""
    pieces, piece, run = [], [line[0]], 0.0
    for a, b in zip(line, line[1:]):
        piece.append(b); run += metres(a, b)
        if run > 6000:
            pieces.append(piece); piece, run = [b], 0.0
    if len(piece) > 1:
        pieces.append(piece)
    out: dict[str, list] = {"lines": [], "points": [], "far": []}; seen: set = set()
    for n, piece in enumerate(pieces):
        wkt = "LINESTRING(" + ",".join(f"{x} {y}" for x, y in piece) + ")"
        got = json.loads(ssh(f"docker exec -i {GIS} psql -U postgres -d osm_gis -At", SQL.format(wkt=wkt, reach=reach, ways="true" if ways else "false")))
        for k in out:
            for o in got[k]:
                key = (k, json.dumps(o, sort_keys=True))
                if key not in seen:
                    seen.add(key); out[k].append(o)
        if len(pieces) > 4 and n % 5 == 4:
            print(f"   beside the road: {n + 1} of {len(pieces)} pieces", flush=True)
    return out


CREDIT = ("Road line and roadside features © OpenStreetMap contributors, "
          "ODbL 1.0 https://opendatacommons.org/licenses/odbl/1-0/")


def words(doc, r) -> None:
    """What the table says about a route, put into its file."""
    doc["credit"] = CREDIT
    line = doc["line"]
    for k in ("name", "where", "blurb", "kind", "region", "difficulty"):
        doc[k] = r[k]
    for k in ("collection", "race", "openSheep"):
        if k in r:
            doc[k] = r[k]
        else:
            doc.pop(k, None)
    doc["km"] = round(length(line) / 1000, 1)
    if "half" in r:
        doc["halfWidth"] = r["half"]
    doc["segments"] = []
    for name, foot, top, note in r["segments"]:
        a, b = (min(range(len(line)), key=lambda i: metres(line[i], p)) for p in (foot, top))
        off = max(metres(line[a], foot), metres(line[b], top))
        if off > 60 or a >= b:
            print(f"   segment {name}: ends are {off:.0f} m off the line, points {a} to {b}")
        doc["segments"].append({"name": name, "from": line[a], "to": line[b], "note": note})


def build(rid, tiles) -> dict:
    r = ROUTES[rid]; line, names, once, via = [], [], [], []
    for n, q in enumerate(parts_of(r)):
        on_ways = q["relation"] or q["router"] == "ways" or (q["router"] != "road" and q["as"] in ("hike", "run"))
        leg, said = paths(q["via"], q["as"], q["relation"]) if on_ways else road(q["via"])
        if line and metres(line[-1], leg[0]) > 40:
            print(f"   CHECK: part {n + 1} starts {metres(line[-1], leg[0]):.0f} m from where part {n} ended")
        if q["times"] > 1 and metres(leg[0], leg[-1]) > 40:
            print(f"   CHECK: part {n + 1} is ridden {q['times']} times but ends {metres(leg[0], leg[-1]):.0f} m from where it starts")
        once.append(leg); names += said if q["times"] == 1 else [f"[{q['times']} times: " + ", ".join(said) + "]"]
        for _ in range(q["times"]):
            line += leg if not line or line[-1] != leg[0] else leg[1:]
            via += q["via"]
    far = length(line) > 40000                                  # a long course: a narrower strip beside it, and no side roads
    b: dict[str, list] = {"lines": [], "points": [], "far": []}; seen: set = set()
    for leg in once:                                             # a lap is asked about once, however often it is ridden
        got = beside(leg, 100 if far else 220, not r.get("slim"))
        for k in b:
            for o in got[k]:
                key = (k, json.dumps(o, sort_keys=True))
                if key not in seen:
                    seen.add(key); b[k].append(o)
    lines = [l for l in b["lines"] if l["pts"] and len(l["pts"]) > 1]
    doc = {"id": rid, "name": "", "where": "", "blurb": "", "kind": "", "line": line,
           "barriers": [{"kind": l["kind"], "pts": l["pts"]} for l in lines if l["group"] == "barrier"],
           "water": [{"kind": l["kind"], "name": l["name"], "pts": l["pts"]} for l in lines if l["group"] == "water"],
           "bridges": [{"pts": l["pts"]} for l in lines if l["group"] == "bridge"],
           "ways": [{"kind": l["kind"], "name": l["name"], "surface": l["surface"], "pts": l["pts"]} for l in lines if l["group"] == "way"],
           "points": [p for p in b["points"] if p["kind"]],
           "peaks": [p for p in b["far"] if p["name"]],
           "credit": CREDIT}
    kinds: dict[str, int] = {}
    for l in doc["barriers"]:
        kinds[l["kind"]] = kinds.get(l["kind"], 0) + 1
    if r.get("slim"):
        del doc["ways"]
    squares, bad = check(line, via, tiles)
    if r.get("race", {}).get("km"):
        off = length(line) / 1000 / float(r["race"]["km"]) - 1
        print(f"   {'CHECK: ' if abs(off) > 0.04 else ''}{length(line) / 1000:.1f} km built, {r['race']['km']} km in the race ({off:+.1%})")
    print(f"{rid}: {length(line) / 1000:.2f} km, {len(line)} points, squares {' '.join(squares)}, barriers {kinds}, {len(doc['water'])} waters, "
          f"{len(doc['bridges'])} bridges, {len(doc.get('ways', []))} ways, {len(doc['points'])} points, {len(doc['peaks'])} peaks")
    print("   by " + ", ".join(names))
    for b in bad:
        print("   CHECK: " + b)
    return doc


def index() -> None:
    """web/routes/index.json from the files present, in the order of the table."""
    order = list(ROUTES); docs = [json.loads(f.read_text()) for f in OUT.glob("*.json") if f.name != "index.json"]
    docs.sort(key=lambda d: (order.index(d["id"]) if d["id"] in order else len(order), d["id"]))
    (OUT / "index.json").write_text(json.dumps([{**{k: d.get(k) for k in ("id", "name", "where", "blurb", "kind", "km", "region", "difficulty", "collection", "race", "climb", "high", "steepest") if d.get(k) is not None},
                                                 "start": d["line"][0]} for d in docs], indent=1, ensure_ascii=False) + "\n")


def main() -> None:
    args = sys.argv[1:]; text = "--text" in args
    which = [a for a in args if not a.startswith("--")]
    if not which and not text and "--all" not in args:
        sys.exit(__doc__.split("\n\n")[1] + "\n\nroutes: " + " ".join(ROUTES))
    unknown = [w for w in which if w not in ROUTES]
    if unknown:
        sys.exit(f"not in the table: {' '.join(unknown)}")
    OUT.mkdir(parents=True, exist_ok=True); tiles = set() if text else surveyed()
    for rid in which or list(ROUTES):
        f = OUT / f"{rid}.json"
        if text and not f.exists():
            continue
        same = text or (f.exists() and ROUTES[rid].get("fixed") and rid not in which)
        doc = json.loads(f.read_text()) if same else build(rid, tiles)
        words(doc, ROUTES[rid])
        f.write_text(json.dumps(doc, separators=(",", ":")))
    index()


if __name__ == "__main__":
    main()
