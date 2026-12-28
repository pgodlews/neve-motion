"""Summarize paired comparisons. Resample riders so five tests stay together."""
import csv
import json
from pathlib import Path
from random import Random
from statistics import mean, median
from sys import argv


def average(rider, model, measure):
    return mean(abs(row['models'][model][measure]) for row in rider['tests'])


def compare(riders, measure, baseline):
    deltas = [average(r, baseline, measure) - average(r, 'personal', measure) for r in riders]
    rng = Random(42)
    draws = sorted(sum(rng.choices(deltas, k=len(deltas))) / len(deltas) for _ in range(10000))
    return dict(mean_reduction_pp=mean(deltas), riders_improved=sum(v>0 for v in deltas),
                bootstrap95_pp=[draws[249], draws[9749]])


def summary(riders, measure):
    tests = [row for r in riders for row in r['tests']]
    result = {}
    for key in tests[0]['models']:
        values = [abs(t['models'][key][measure]) for t in tests]
        result[key] = dict(mean=mean(values), median=median(values), within5=sum(v<=5 for v in values))
        if key != 'personal':
            result[key].update(compare(riders, measure, key))
    return result


def report(cache):
    combined = {}
    with (cache / 'holdouts.csv').open('w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['source','rider','rider_kg','ride','km','seconds','windows_30s','blocks_300s',
                         'model','fixed_cda_m2','distance_error_pct_30s','distance_bias_pct_30s',
                         'distance_error_pct_300s','signed_time_error_pct_at_75','signed_finish_error_pct',
                         'remaining_m'])
        for name, long_metric in [('gc','time75'), ('zenodo','error300')]:
            riders = json.loads((cache / (name + '.json')).read_text())
            combined[name] = dict(error=summary(riders,'error'), **{long_metric:summary(riders,long_metric)})
            for r in riders:
                for seq, t in enumerate(r['tests'], 6):
                    for model, x in t['models'].items():
                        area = {'first':r['first'], 'personal':r['personal'], 'pooled':r['pooled'],
                                'heavyBike':r['personal'], 'calm':r['personal'], 'studySetup':.32}.get(model)
                        writer.writerow([name,r['rider'],r['kg'],seq,t['metres']/1000,t['seconds'],
                                         t['windows'],t['blocks'],model,area,x['error'],x['bias'],
                                         x.get('error300'),x.get('time75'),x.get('finish'),x.get('remaining')])
    (cache / 'summary.json').write_text(json.dumps(combined,indent=2))


if __name__ == '__main__':
    report(Path(argv[1]))
