# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=1.26", "rasterio>=1.4"]
# ///
"""Rebuild 20 m forest-type cells within the 10 km squares around English rides."""
import argparse
import gzip
import struct
import json
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from rasterio.features import rasterize
from rasterio.transform import from_origin

ROOT = Path(__file__).resolve().parents[1]
SERVICE = ("https://services2.arcgis.com/mHXjwgl3OARRqqD4/arcgis/rest/services/"
           "National_Forest_Inventory_England_2024/FeatureServer/0/query")
TYPES = {"Broadleaved": 1, "Conifer": 2, "Mixed mainly broadleaved": 3,
         "Mixed mainly conifer": 4, "Coppice": 5, "Coppice with standards": 5,
         "Shrub": 6, "Young trees": 7, "Felled": 8, "Windblow": 8, "Ground prep": 8}


def squares():
    # Use the exact same grid and road line as the game.
    script = """
    import fs from 'node:fs';
    import {Route} from './web/js/route.js';
    const read = id => JSON.parse(fs.readFileSync('web/routes/'+id+'.json'));
    const ids = new Set();
    for (const {id} of read('index')) {
      const r = new Route(read(id));
      for (let i=0; i<r.n; i+=800) for (const x of [-1000,1000]) for (const y of [-1000,1000])
        ids.add(Math.floor((r.E[i]+x)/10000)+','+Math.floor((r.N[i]+y)/10000));
    }
    console.log(JSON.stringify([...ids].sort()));
    """
    return json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script], cwd=ROOT))


def fetch(x, y):
    offset = 0
    while True:
        q = urllib.parse.urlencode(dict(geometry=f"{x},{y},{x+10000},{y+10000}",
            geometryType="esriGeometryEnvelope", spatialRel="esriSpatialRelIntersects",
            inSR=27700, outSR=27700, outFields="IFT_IOA", orderByFields="FID",
            resultOffset=offset, f="json", maxAllowableOffset=6, geometryPrecision=0))
        for attempt in range(4):
            try:
                with urllib.request.urlopen(SERVICE + "?" + q, timeout=60) as r:
                    page = json.load(r)
                if "features" not in page:
                    raise ValueError(str(page.get("error")))
                break
            except (OSError, ValueError):
                if attempt == 3:
                    raise
                time.sleep(3**(attempt+1))
        for feature in page["features"]:
            kind = TYPES.get(feature["attributes"]["IFT_IOA"])
            if kind:
                # ArcGIS rings use the even-odd rule. Burn each polygon with its holes.
                yield {"type": "Polygon", "coordinates": feature["geometry"]["rings"]}, kind
        if not page.get("exceededTransferLimit"):
            break
        if not page["features"]:
            raise ValueError("Empty NFI page with more results")
        offset += len(page["features"])


def build(cache, key):
    path = cache / (key + ".bin")
    if not path.exists():
        x, y = (int(i)*10000 for i in key.split(","))
        shapes = list(fetch(x, y))
        a = rasterize(shapes, out_shape=(500,500), transform=from_origin(x,y+10000,20,20),
                      dtype="uint8") if shapes else np.zeros((500,500),dtype="uint8")
        path.write_bytes(a.tobytes())
        time.sleep(.2)
    data = path.read_bytes()
    if len(data) != 250000:
        raise ValueError(path)
    return gzip.compress(data, compresslevel=6, mtime=0)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--cache", type=Path, required=True)
    args = ap.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    keys = squares()
    slots = [b""] * (70*130)
    for n, key in enumerate(keys):
        x,y = map(int,key.split(","))
        print(f"{n+1}/{len(keys)} {key}", flush=True)
        slots[x+70*y] = build(args.cache, key)
    # Absolute byte offsets to independent gzip streams, plus the end offset.
    offsets = [4*(len(slots)+1)]
    for slot in slots:
        offsets.append(offsets[-1]+len(slot))
    (ROOT/"web/data/woodland.bin").write_bytes(
        struct.pack(f"<{len(offsets)}I",*offsets)+b"".join(slots))
