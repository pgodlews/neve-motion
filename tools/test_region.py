"""Offline checks. Run with the dependencies of make_region.py."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import numpy as np
import rasterio
from rasterio.transform import from_origin

from fields import inspect
from make_region import classify, grid, raster, track, valhalla


class RegionTests(unittest.TestCase):
    def test_field_evidence(self):
        pasture = dict(landuse="meadow", meadow="pasture", animal="cattle")
        self.assertEqual(classify(pasture,True)[1]["field"]["animal"],"cattle")
        self.assertIsNone(classify(pasture,False))
        self.assertNotIn("field",classify(dict(landuse="farmland"),True)[1])
        with tempfile.TemporaryDirectory() as d:
            src = Path(d)/"test.osm"
            src.write_text("""<osm version="0.6"><node id="1" lat="1" lon="1"/>
                <node id="2" lat="2" lon="1"/><node id="3" lat="2" lon="2"/>
                <way id="123"><nd ref="1"/><nd ref="2"/><nd ref="3"/><nd ref="1"/>
                <tag k="landuse" v="animal_keeping"/><tag k="animal_keeping" v="sheep"/></way></osm>""")
            dst = Path(d)/"test.geojson"
            with dst.open("w") as out:
                _, animals = inspect(src,[0,0,3,3],out)
            self.assertEqual(animals,{"sheep":1})
            self.assertEqual(json.loads(dst.read_text())["features"][0]["id"],123)
            self.assertFalse(inspect(src,[4,4,5,5],None)[0])

    def test_metric_valhalla_leg_and_feet_guard(self):
        # Polyline6 from (0,0) to (0,0.001), longitude then latitude in Névé Motion.
        leg = {"shape": "???o}@", "elevation_interval":30, "elevation":[100,102,104,106,108]}
        line,p = valhalla({"units":"kilometers","legs":[leg]})
        self.assertEqual(line, [[0,0],[.001,0]])
        self.assertEqual(p[3],[90,106])
        self.assertAlmostEqual(p[-1][0],111.32)
        with self.assertRaises(ValueError):
            valhalla({"units":"miles","legs":[leg]})
        with self.assertRaises(ValueError):
            valhalla({"units":"kilometers","legs":[dict(leg,elevation=[None]*5)]})

    def test_gpx_and_missing_raster(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d)/"track.gpx"
            f.write_text('<gpx><trk><trkseg><trkpt lat="47" lon="9"/><trkpt lat="47" lon="9.01"/></trkseg></trk></gpx>')
            line,_ = track(f)
            self.assertEqual(line[-1],[9.01,47])
            with self.assertRaisesRegex(ValueError,"Incomplete"):
                raster(grid(line,2500,30),[])

    def test_build_and_keep_catalogue(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            tif = root/"dem.tif"
            with rasterio.open(tif,"w",driver="GTiff",width=100,height=100,count=1,
                               dtype="float32",crs="EPSG:4326",transform=from_origin(9,48,.01,.01)) as ds:
                ds.write(np.full((100,100),-9.5,dtype="float32"),1)
            f = root/"road.geojson"
            f.write_text('{"type":"LineString","coordinates":[[9.4,47.5],[9.5,47.5]]}')
            args = [sys.executable, str(Path(__file__).with_name("make_region.py")),
                    "--track",str(f),"--name","Test","--region","Demo","--credit","Synthetic",
                    "--dem",str(tif),"--output",str(root),"--id"]
            subprocess.run([*args,"local","--open-sheep","100","500"],check=True,capture_output=True)
            doc = json.loads((root/"region-local/route.json").read_text())
            self.assertEqual(doc["openSheep"],[[100,500]])
            self.assertNotEqual(subprocess.run([*args,"bad","--open-sheep","500","100"],capture_output=True).returncode,0)
            for key in ["abc","xyz"]:
                subprocess.run([*args,key],check=True,capture_output=True)
            self.assertNotEqual(subprocess.run([*args,key],capture_output=True).returncode,0)
            self.assertEqual(len(json.loads((root/"index.json").read_text())),3)
            self.assertTrue((np.fromfile(root/"region-abc/ground.bin",dtype="<i4")==-950).all())


if __name__ == "__main__":
    unittest.main()
