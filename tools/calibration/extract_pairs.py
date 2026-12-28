"""Read Spoelstra et al., 4TU 14828544.v1 Fig 13. No MATLAB execution."""
import csv
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from sys import argv, stdout
from zipfile import ZipFile

import numpy as np
from scipy.io import loadmat

archive = Path(argv[1])
with archive.open("rb") as stream:
    digest = sha256()
    for block in iter(lambda: stream.read(1024*1024), b""):
        digest.update(block)
if digest.hexdigest() != "84df7b7bbc63d22a8890cc3c882d6238633bbea547e58a72037e87b524fbe1b2":
    raise ValueError("Expected version 1 of the 4TU archive")
with ZipFile(archive) as z:
    fig = loadmat(BytesIO(z.read("DATA/Figure 13/DR.fig")), simplify_cells=True)
items = fig["hgS_070000"]["children"][1]["children"]
writer = csv.writer(stdout, lineterminator="\n")
writer.writerow(["pair", "wheel_gap_m", "offset_m", "saving_fraction"])
for item in items:
    if item["type"] != "specgraph.scattergroup":
        continue
    p = item["properties"]
    label, = [m["properties"]["DisplayName"] for m in items
              if m["type"] == "graph2d.lineseries"
              and np.array_equal(p["XData"], m["properties"]["XData"])
              and np.array_equal(p["YData"], m["properties"]["YData"])]
    for x,y,c in zip(p["XData"],p["YData"],p["CData"]):
        writer.writerow([label.replace(" ", ""), f"{x:.6f}", f"{y:.6f}", f"{c/100:.9f}"])
