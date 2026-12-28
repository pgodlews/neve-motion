"""Re-run the archived personal profiles using controlled-study parameters."""
import csv
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from subprocess import run
from sys import argv

from compare_components import summarize

cache = Path(argv[1])
sets = [('G',cache,'gc',5), ('R',cache/'replication','gc',3), ('Z',cache,'zenodo',4)]


def worker(job):
    path, source, i, count = job
    run(['node',str(Path(__file__).with_name('controlled_runs.mjs')),str(path),
         source,str(i),str(count)], check=True)


if __name__ == '__main__':
    if '--summarize' not in argv:
        jobs = [(path,source,i,n) for _,path,source,n in sets for i in range(n)]
        with ThreadPoolExecutor(max_workers=5) as pool:
            list(pool.map(worker,jobs))
    profiles = {}
    summary = json.loads((cache/'controlled/gc-lab.json').read_text())
    with (cache/'controlled-tests.csv').open('w',newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['rider','day','model','distance30_pct','distance30_bias_pct',
                         'time75_signed_pct','distance300_pct','remaining_m'])
        for prefix, path, source, _ in sets:
            for file in sorted((path/'controlled').glob(source+'-*.json')):
                if file.name.endswith('-lab.json'):
                    continue
                r = json.loads(file.read_text())
                key = prefix + str(r['rider']).zfill(2) if prefix!='Z' else r['rider']
                profiles[key] = r
                for t in r['tests']:
                    for model, x in t['models'].items():
                        writer.writerow([key,t['day'],model,x['error'],x['bias'],
                                         x.get('time75'),x.get('error300'),x.get('remaining')])
    for prefixes,n in [('G',18),('R',11),('Z',4),('GR',29)]:
        riders = [v for k,v in profiles.items() if k[0] in prefixes]
        if len(riders)!=n or any(len(r['tests'])!=5 for r in riders):
            raise ValueError('Incomplete cohort '+prefixes)
        summary[prefixes] = {metric:{k:summarize(riders,metric,k)
            for k in riders[0]['tests'][0]['models']} for metric in
            ['error','error300' if prefixes=='Z' else 'time75']}
    for key, data in [('profiles',profiles),('summary',summary)]:
        (cache/f'controlled-{key}.json').write_text(json.dumps(data,indent=2))
