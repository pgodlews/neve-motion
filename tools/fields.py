# /// script
# requires-python = ">=3.11"
# dependencies = ["osmium>=4,<5"]
# ///
"""Inspect mapped grazing evidence in closed OSM ways and optionally save GeoJSON."""
import argparse
from collections import Counter
import json
from pathlib import Path

import osmium


def field(tags):
    """Keep recorded animals separate from land use. A meadow can be cut for hay."""
    use = tags.get("landuse")
    if use not in ("meadow", "animal_keeping", "farmland"):
        return None
    animal = tags.get("animal") or tags.get("animal_keeping")
    if use == "farmland" and not animal:
        return None
    return dict(use=use, meadow=tags.get("meadow"), animal=animal)


def inspect(path, bbox, output):
    counts, animals = Counter(), Counter()
    ways = osmium.FileProcessor(path).with_locations().with_filter(
        osmium.filter.EntityFilter(osmium.osm.WAY))
    if output:
        output.write('{"type":"FeatureCollection","features":[')
    for w in ways:
        data = field(w.tags)
        if not data or not w.is_closed() or len(w.nodes) < 4:
            continue
        if not all(n.location.valid() for n in w.nodes):
            continue
        points = [[n.lon,n.lat] for n in w.nodes]
        if bbox:
            west,south,east,north = bbox
            x,y = zip(*points)
            if max(x)<west or min(x)>east or max(y)<south or min(y)>north:
                continue
        if output:
            if counts:
                output.write(",")
            json.dump(dict(type="Feature", id=w.id, properties=data,
                           geometry=dict(type="Polygon", coordinates=[points])),output)
        counts[data["meadow"] or data["use"]] += 1
        if data["animal"]:
            animals[data["animal"]] += 1
    if output:
        output.write("]}\n")
    return counts, animals


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("osm",type=Path)
    ap.add_argument("--bbox",nargs=4,type=float,metavar=("WEST","SOUTH","EAST","NORTH"))
    ap.add_argument("--geojson",type=Path,help="New output file for QGIS")
    a = ap.parse_args()
    if a.geojson:
        with a.geojson.open("x") as out:
            try:
                counts,animals = inspect(a.osm,a.bbox,out)
            except Exception:
                a.geojson.unlink()
                raise
    else:
        counts,animals = inspect(a.osm,a.bbox,None)
    print("Closed ways by use",dict(counts))
    print("Ways with animal tags",animals.total(),"of",counts.total(),dict(animals))
