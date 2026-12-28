"""Digitize only aggregate power from Boillet et al. Fig 3A, Sci Rep (2024).
Usage and exact source in docs/GROUP_VALIDATION.md.
"""
import hashlib
import io
import sys
from pathlib import Path

import numpy as np
import pymupdf
from PIL import Image

pdf = Path(sys.argv[1]).read_bytes()
if hashlib.sha256(pdf).hexdigest() != '2e60ef7d6aef06c45081948bdaa8a003a58389a53623018142cdf66ab881240d':
    raise ValueError("Use the specified PMC PDF. The image coordinates are edition specific.")
doc = pymupdf.open(stream=pdf, filetype="pdf")
image = doc.extract_image(doc[4].get_images()[0][0])
rgb = np.array(Image.open(io.BytesIO(image["image"])).convert("RGB"), float)
assert rgb.shape == (894, 2007, 3)

# Axes x = 133..735 for 0..250 s, y = 794..95 for 0..1500 W.
# Normalize colours against the white background. Reject red relay
# separators, black speed, grey labels and uncertain antialiased pixels.
colors = np.array([[126, 47, 142], [0, 114, 189], [237, 177, 32], [217, 83, 25]])
def chroma(a):
    return (a - a.min(-1, keepdims=True)) / np.maximum(1, np.ptp(a, axis=-1, keepdims=True))

chart = rgb[95:794, 135:678]
delta = np.linalg.norm(chroma(chart)[:, :, None] - chroma(colors), axis=-1)
valid = (np.ptp(chart, axis=-1) > 65) & (delta.min(-1) < .23)
# Omit the last ~5 s of end taper and interpolate brief obscured crossings.
series = []
for rider in range(4):
    ys, xs = np.where(valid & (delta.argmin(-1) == rider))
    x = np.unique(xs)
    watts = [(699 - np.median(ys[xs == i])) * 1500 / 699 for i in x]
    series.append(np.interp(np.arange(135, 678), x + 135, watts))

# Split the first turn for the start transient. Last turn excludes dropped rider C.
cuts = [135, 157, 181, 205, 236, 303, 370, 440, 487, 589, 678]
print("bin,A,B,C,D")
for i, (a, b) in enumerate(zip(cuts, cuts[1:])):
    values = [str(round(np.mean(s[a - 135:b - 135]))) for s in series]
    if i == len(cuts) - 2:
        values[2] = ""
    print(",".join([str(i), *values]))
