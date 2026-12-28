"""Select days 11–15. Confirm that the first ten days are unchanged."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from subprocess import run
from sys import argv
import csv
import json
import os

import duckdb
from compare_components import summarize

root = Path(__file__).resolve().parent
cache = Path(argv[1]).resolve()
paths = [cache, cache/'replication']
for part, path in enumerate(paths):
    os.chdir(path)
    sql = (root/'cohort.sql').read_text()
    sql = sql.replace('part-00000', f'part-{part:05}').replace('qualify seq<=10;', 'qualify seq<=15;')
    sql = sql.replace("'cohort.ndjson'", "'first15.ndjson'")
    with duckdb.connect() as con:
        con.execute("set timezone='UTC'; set threads=4; set memory_limit='3GB'")
        con.execute(sql)
    with open('first15.ndjson') as data, open('cohort.ndjson') as previous, open('later.ndjson','w') as out:
        for line in data:
            row = json.loads(line)
            if row['seq']<=10:
                if row!=json.loads(next(previous)):
                    raise ValueError('Changed cohort or ordering')
            else:
                out.write(line)
        if next(previous,None):
            raise ValueError('Missing previous days')


def task(job):
    path,i = job
    run(['node',str(root/'controlled_runs.mjs'),str(path),'later',str(i),'3'],check=True)


with ThreadPoolExecutor(max_workers=5) as pool:
    list(pool.map(task,[(p,i) for p in paths for i in range(3)]))

# Results are separate from the previously examined days 6–10.

rows = {}
for prefix,path in zip(['G','R'],paths):
    for file in sorted((path/'later').glob('gc-*.json')):
        r = json.loads(file.read_text())
        rows[prefix+str(r['rider']).zfill(2)] = r
with (cache/'later-tests.csv').open('w',newline='') as f:
    writer = csv.writer(f)
    writer.writerow(['rider','day','model','distance30_pct','time75_signed_pct','remaining_m'])
    for rider,r in rows.items():
        for day in r['tests']:
            for model,x in day['models'].items():
                writer.writerow([rider,day['day'],model,x['error'],x['time75'],x['remaining']])
if len(rows)!=23 or any([day['day'] for day in r['tests']]!=[11,12,13,14,15] for r in rows.values()):
    raise ValueError("Unexpected late-day selection")
group = list(rows.values())
report = {m:{k:summarize(group,m,k) for k in group[0]['tests'][0]['models']}
          for m in ('time75','error')}
(cache/'later-summary.json').write_text(json.dumps(report,indent=2))
