"""Paired, per-rider comparisons and diagnostics for the component experiment."""
from collections import Counter
import csv
import json
from pathlib import Path
from random import Random
from statistics import mean, median
from sys import argv


def summarize(group, metric, model):
    # Pair within rider and day. If a simulated checkpoint is unavailable,
    # count it explicitly and compare only paired observations.
    diffs, values = [], []
    for r in group:
        paired = []
        for t in r['tests']:
            a, b = (t['models'][k][metric] for k in ('previous', model))
            if a is not None and b is not None:
                paired.append(abs(a)-abs(b))
                values.append(abs(b))
        if paired:
            diffs.append(mean(paired))
    rng = Random(42)
    n = len(diffs)
    draws = sorted(sum(rng.choices(diffs,k=n))/n for _ in range(10000))
    return dict(n=len(values), mean=mean(values), median=median(values),
                within5=sum(v<=5 for v in values), reduction_pp=mean(diffs),
                better=sum(d>1e-8 for d in diffs), worse=sum(d< -1e-8 for d in diffs),
                ci95=[draws[249], draws[9749]])


def collect(path, source, prefix, output, profiles):
    cache = path / 'components'
    source_rows = (json.loads((path/'zenodo-index.json').read_text()) if source=='zenodo'
                   else [json.loads(line) for line in (path/'cohort.ndjson').read_text().splitlines()])
    ids = sorted({row['rider'] for row in source_rows})
    rows = []
    energy = Counter()
    original = path / (source+'.json')
    prior = {r['rider']:r for r in json.loads(original.read_text())} if original.exists() else {}
    for rider in ids:
        key = f'{source}-{rider}'
        r = json.loads((cache/(key+'.test.json')).read_text())
        if r['rider'] != rider or len(r['tests']) != 5:
            raise ValueError(key)
        rows.append(r)
        alias = f'{prefix}{rider:02}' if isinstance(rider,int) else rider
        profiles[alias] = r
        for day in json.loads((cache/(key+'.audit.json')).read_text()):
            energy.update(day)
        for t in r['tests']:
            if prior:
                old = prior[rider]['tests'][t['seq']-6]['models']['personal']
                if old != t['models']['previous']:
                    raise ValueError(f'Baseline changed for {alias}')
            for model, result in t['models'].items():
                output.writerow([alias,t['seq'],model,t['windows'],t['blocks'],result['error'],
                                 result['bias'],result.get('time75'),result.get('error300'),
                                 result.get('finish'),result.get('remaining')])
    metrics = ['error', 'time75' if source=='gc' else 'error300']
    scores = {m:{key:summarize(rows,m,key) for key in rows[0]['tests'][0]['models']} for m in metrics}
    return dict(riders=len(rows), scores=scores, energy=energy,
                boundary=sum(r['best']['crr'] in (.002,.012) for r in rows),
                ambiguous=sum(sum(c['error']<=r['best']['error']+.10 for c in r['curve'])>=2 for r in rows),
                unstable=sum(any(c['crr']!=r['best']['crr'] for c in r['leaveOneOut']) for r in rows),
                train_previous=mean(r['baseline']['error'] for r in rows),
                train_joint=mean(r['best']['error'] for r in rows))


if __name__ == '__main__':
    cache = Path(argv[1])
    profiles, results = {}, {}
    with (cache/'component-tests.csv').open('w',newline='') as f:
        output = csv.writer(f)
        output.writerow(['rider','day','model','windows30','blocks300','error30_pct','bias30_pct',
                         'time75_signed_pct','error300_pct','finish_signed_pct','remaining_m'])
        results['gc'] = collect(cache,'gc','G',output,profiles)
        results['zenodo'] = collect(cache,'zenodo','Z',output,profiles)
        if (cache/'replication').is_dir():
            results['replication'] = collect(cache/'replication','gc','R',output,profiles)
    gc = [r for name,r in profiles.items() if name.startswith(('G','R'))]
    results['continuous'] = {model:summarize(gc,'time75',model)
                             for model in gc[0]['tests'][0]['models']}
    for key,value in [('summary',results),('profiles',profiles)]:
        (cache/('component-'+key+'.json')).write_text(json.dumps(value,indent=2))
