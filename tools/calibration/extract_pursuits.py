"""Read eight official Tissot team pursuit split sheets. Requires pdftotext."""
import re
import subprocess
import sys
from pathlib import Path

cache = Path(sys.argv[1])
cache.mkdir(exist_ok=True, parents=True)
print("meet,category,round,team,heat,k1,k2,k3,k4")
for meet, prefix, event in (("Milton", "00031701030", "06"), ("Worlds", "00031801010", "0A")):
    for sex, category in enumerate(("M", "W"), 1):
        for stage, name in enumerate(("Q", "R1"), 1):
            code = f"{prefix}{sex}{event}0{stage}FFFFFFFFFFFFFF02"
            pdf = cache / f"{code}.pdf"
            if not pdf.exists():
                subprocess.run(["curl", "-fsSL", "--retry", "2",
                                "https://prod.server.tissottiming.com/file/" + code,
                                "-o", str(pdf)], check=True)
            text = subprocess.check_output(["pdftotext", "-layout", str(pdf), "-"], text=True)
            assert "Team Pursuit" in text and ("Qualifying" if stage == 1 else "First Round") in text
            heat = ""
            for line in text.splitlines():
                row = re.match(r'^ +(\d+ +)?\d+ +([A-Z]{3}) - (.*?)(?:  +)(.*)', line)
                if not row:
                    continue
                group, team, label, data = row.groups()
                if label.endswith((" A", " B")):
                    team += "-" + label[-1]
                if group:
                    heat = group.strip()
                split = re.findall(r'(\d):(\d\d\.\d{3})', data)
                assert len(split) == 4, line
                values = [f"{60*int(m)+float(s):.3f}" for m, s in split]
                print(",".join([meet, category, name, team, heat, *values]))
