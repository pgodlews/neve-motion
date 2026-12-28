# /// script
# requires-python = ">=3.11"
# dependencies = ["rasterio>=1.4,<2", "numpy>=1.26", "osmium>=4,<5"]
# ///
"""Build one local Névé Motion landscape from a DEM and OSM ways, GPX, GeoJSON or Valhalla."""
import argparse
import json
import math
import re
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import osmium
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject

from fields import field

ROOT = Path(__file__).resolve().parents[1] / "web/regions"


def polyline6(text):
    it = iter(text)
    def delta(first):
        value = shift = 0
        c = first
        while True:
            x = ord(c)-63
            if not 0 <= x <= 63 or shift > 30:
                raise ValueError("Invalid Valhalla polyline")
            value |= (x & 31) << shift
            if x < 32:
                return (value >> 1) ^ -(value & 1)
            c = next(it)
            shift += 5
    lat = lon = 0
    out = []
    for first in it:
        lat += delta(first)
        lon += delta(next(it))
        out.append([lon/1e6,lat/1e6])
    return out


def distance(a,b):
    return math.hypot((a[0]-b[0])*111320*math.cos(math.radians((a[1]+b[1])/2)),
                      (a[1]-b[1])*111132)


def length(line):
    return sum(distance(a,b) for a,b in zip(line,line[1:]))


def valhalla(trip):
    if trip.get("units") != "kilometers":
        raise ValueError("Request Valhalla units=kilometers, shape_format=polyline6")
    line, profile, start = [], [], 0
    for leg in trip["legs"]:
        points = polyline6(leg["shape"])
        if line and distance(line[-1],points[0]) > 5:
            raise ValueError("Disconnected Valhalla legs")
        line.extend(points if not line else points[1:])
        step, heights = leg.get("elevation_interval",0), leg.get("elevation",[])
        size = length(points)
        if not step or len(heights)<2 or abs((len(heights)-1)*step-size)>max(2*step,size*.03):
            raise ValueError("Request elevation_interval on an elevation-enabled Valhalla graph")
        for i,z in enumerate(heights):
            if not isinstance(z,(int,float)) or not -500 < z < 9000:
                raise ValueError("Missing or implausible Valhalla elevation")
            if i==0 and profile:
                continue
            # Valhalla also returns the endpoint of a partial final interval.
            at = size if i==len(heights)-1 else min(i*step, size)
            if profile and start+at <= profile[-1][0]:
                profile[-1][1] = z
            else:
                profile.append([start+at,z])
        start += size
    return line, profile


def track(path):
    if path.suffix.lower() == ".gpx":
        root = ET.parse(path)
        parts = root.findall(".//{*}trkseg") or root.findall(".//{*}rte")
        if len(parts) != 1:
            raise ValueError("Use a single GPX track segment or route")
        return [[float(p.get("lon")),float(p.get("lat"))] for p in parts[0]
                if p.tag.split("}")[-1] in ("trkpt","rtept")], None
    data = json.loads(path.read_text())
    if "trip" in data:
        return valhalla(data["trip"])
    shape = data.get("geometry",data)
    if shape.get("type") != "LineString":
        raise ValueError("Expected a GeoJSON LineString, GPX or Valhalla trip")
    return [p[:2] for p in shape["coordinates"]], None


def ways(path):
    return osmium.FileProcessor(path).with_locations().with_filter(
        osmium.filter.EntityFilter(osmium.osm.WAY))


def road(path, ids):
    found = {}
    for w in ways(path):
        if w.id in ids and w.tags.get("highway"):
            found[w.id] = [[n.lon,n.lat] for n in w.nodes]
    line = []
    for num,key in enumerate(ids):
        if key not in found:
            raise ValueError(f"Missing OSM highway {key}")
        segment = found[key]
        if line and line[-1] != segment[0]:
            if line[-1] == segment[-1]:
                segment = segment[::-1]
            elif line[0] in (segment[0],segment[-1]) and num==1:
                line.reverse()
                if line[-1] == segment[-1]:
                    segment = segment[::-1]
            else:
                raise ValueError(f"OSM way {key} does not join the previous endpoint")
        line.extend(segment[1:] if line else segment)
    return line


def grid(line, margin, step):
    xs,ys = zip(*line)
    lon,lat = (min(xs)+max(xs))/2, (min(ys)+max(ys))/2
    if not all(-180<=x<=180 and -85<=y<=85 for x,y in line) or max(xs)-min(xs)>5:
        raise ValueError("Check coordinates, use a local region within ±85° without a date-line crossing")
    # WGS84 radii of curvature give local metres per degree.
    a = math.radians(lat)
    d = 1-.00669437999*math.sin(a)**2
    dx = math.radians(6378137)*math.cos(a)/math.sqrt(d)
    dy = math.radians(6378137)*(1-.00669437999)/d**1.5
    w,h = (max(xs)-min(xs))*dx, (max(ys)-min(ys))*dy
    if max(w,h)>80000 or length(line)>200000 or length(line)<20:
        raise ValueError("Use a 20 m to 200 km track within an 80 km region")
    width,height = (math.ceil((span+2*margin)/step)+1 for span in (w,h))
    if width*height > 5000000:
        raise ValueError("Split this region or increase --step (maximum 5 million cells)")
    return dict(lat=lat,lon=lon,dx=dx,dy=dy,step=step,width=width,height=height,
                west=320000-(width-1)*step/2, north=512000+(height-1)*step/2)


def raster(spec, paths):
    w,h = spec["width"],spec["height"]
    x,y = spec["step"]/spec["dx"],spec["step"]/spec["dy"]
    transform = from_origin(spec["lon"]-w*x/2,spec["lat"]+h*y/2,x,y)
    z = np.full((h,w),np.nan,dtype=np.float32)
    for path in paths:
        with rasterio.open(path) as src:
            if not src.crs:
                raise ValueError(f"Missing CRS in {path}")
            reproject(rasterio.band(src,1),z,dst_transform=transform,dst_crs="EPSG:4326",
                      resampling=Resampling.bilinear,init_dest_nodata=False,dst_nodata=np.nan)
    if not np.isfinite(z).all() or z.min() < -500 or z.max() > 9000:
        raise ValueError("Incomplete DEM coverage or invalid elevations. Add adjacent rasters or reduce --margin")
    return np.rint(z*100).astype("<i4")


def classify(tags, closed):
    if closed and tags.get("building") not in (None,"no"):
        p = dict(kind="building")
        if re.fullmatch(r"[0-9]+(?:\.[0-9]+)?", tags.get("height","")):
            p["height"] = float(tags["height"])
        return "buildings",p,3
    if tags.get("highway"):
        h = tags["highway"]
        kind = ("path" if h in ("path","footway","cycleway","steps","bridleway") else
                "highway" if h in ("motorway","trunk") else
                "major_road" if h in ("primary","secondary") else "minor_road")
        return "roads",dict(kind=kind,is_tunnel=tags.get("tunnel")=="yes"),2
    if tags.get("waterway") or (closed and tags.get("natural")=="water"):
        return "water",dict(kind=tags.get("waterway","water")),3 if closed else 2
    if closed:
        k = tags.get("natural") or tags.get("landuse") or tags.get("leisure")
        if k:
            cover = {"wood":12,"forest":12,"grass":1,"grassland":1,"meadow":1,"farmland":2,"orchard":12,
                     "scrub":10,"heath":14,"residential":15,"bare_rock":14}.get(k)
            properties = dict(kind=k,cover=cover,leaf=tags.get("leaf_type"))
            evidence = field(tags)
            if evidence:
                properties["field"] = evidence
            return "landuse",properties,3
    return None


def features(path, g, line):
    if not path:
        return []
    def project(x,y):
        return [round(320000+(x-g["lon"])*g["dx"],1), round(512000+(y-g["lat"])*g["dy"],1)]
    xs,ys = zip(*(project(*p) for p in line))
    x0,x1,y0,y1 = min(xs)-1500,max(xs)+1500,min(ys)-1500,max(ys)+1500
    out = []
    for w in ways(path):
        result = classify(w.tags,w.is_closed())
        if not result or len(w.nodes)<2 or not all(n.location.valid() for n in w.nodes):
            continue
        layer,p,t = result
        pts = [project(n.lon,n.lat) for n in w.nodes]
        xx,yy = zip(*pts)
        box = [min(xx),min(yy),max(xx),max(yy)]
        if box[2]<x0 or box[0]>x1 or box[3]<y0 or box[1]>y1:
            continue
        if layer=="buildings" and sum(a*d-b*c for (a,b),(c,d) in zip(pts,pts[1:]))>0:
            pts.reverse()
        out.append([layer,p,t,box,pts])
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    for key in ["id","name","region","credit"]:
        ap.add_argument("--"+key,required=True)
    ap.add_argument("--dem",nargs="+",type=Path,required=True)
    ap.add_argument("--osm",type=Path)
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--track",type=Path)
    src.add_argument("--ways",nargs="+",type=int)
    ap.add_argument("--open-sheep", nargs=2, type=int, action="append", metavar=("START","END"),
                    help="Local reports of free-ranging sheep, metres along the final route")
    ap.add_argument("--reverse",action="store_true")
    ap.add_argument("--margin",type=int,default=8000)
    ap.add_argument("--step",type=int,default=30)
    ap.add_argument("--traffic",choices=["left","right"],default="right")
    ap.add_argument("--kind",choices=["ride","hike","run"],default="ride")
    ap.add_argument("--output",type=Path,default=ROOT)
    ap.add_argument("--replace",action="store_true")
    a = ap.parse_args()
    if not re.fullmatch("[a-z0-9][a-z0-9-]{0,55}",a.id) or (a.ways and not a.osm):
        ap.error("Use a lowercase slug of at most 56 characters and supply --osm with --ways")
    if not 1<=a.step<=100 or not 2000<=a.margin<=30000:
        ap.error("Set --step to 1–100 and --margin to 2000–30000 metres")
    key = "region-"+a.id
    root = a.output
    dest,index = root/key,root/"index.json"
    if dest.exists() and not a.replace:
        ap.error(f"{dest} exists. Use --replace to update its generated files")
    entries = json.loads(index.read_text()) if index.exists() else []
    line,profile = track(a.track) if a.track else (road(a.osm,a.ways),None)
    if a.reverse:
        line.reverse()
        if profile:
            profile = [[profile[-1][0]-s,z] for s,z in reversed(profile)]
    for start,end in a.open_sheep or []:
        if not 0 <= start < end <= math.ceil(length(line)):
            ap.error("Use --open-sheep START END in metres within the final route")
    g = grid(line,a.margin,a.step)
    g["credit"] = a.credit
    z = raster(g,a.dem)
    osm = features(a.osm,g,line)
    entry = dict(id=key,name=a.name,region=a.region,kind=a.kind,km=round(length(line)/1000,3))
    doc = dict(**entry,where=a.region,line=line,terrain=g,traffic=a.traffic,halfWidth=.85 if a.kind=="hike" else 2.25,
               blurb=f"Regional terrain on a {a.step} m grid. " +
                     ("Road profile from Valhalla." if profile else "Road heights sampled from the landscape."))
    if a.open_sheep:
        doc["openSheep"] = a.open_sheep
    if profile:
        doc["profile"] = profile
    entries = sorted([r for r in entries if r["id"]!=key]+[entry],key=lambda r:r["id"])
    root.mkdir(exist_ok=True,parents=True)
    with tempfile.TemporaryDirectory(dir=root) as temp:
        tmp = Path(temp)
        z.tofile(tmp/"ground.bin")
        for name,obj in [("osm",osm),("route",doc),("index",entries)]:
            (tmp/(name+".json")).write_text(json.dumps(obj,allow_nan=False,ensure_ascii=False,
                                                     separators=(",",":"))+"\n")
        dest.mkdir(exist_ok=True)
        for name in ["ground.bin","osm.json","route.json"]:
            (tmp/name).replace(dest/name)
        (tmp/"index.json").replace(index)
    print(f"{entry['km']} km, {len(osm)} OSM ways, {g['width']} x {g['height']} cells. Open ?route={key}")


if __name__ == "__main__":
    main()
