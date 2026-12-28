"""Run the independent offline fits in a bounded number of Node processes."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from subprocess import run
from sys import argv


def worker(job):
    source, index, count = job
    run(['node', str(Path(__file__).with_suffix('.mjs')), argv[1], source, argv[2],
         str(index), str(count)], check=True)


if __name__ == '__main__':
    if len(argv)<3 or argv[2] not in ('fit','test') or argv[3:] not in ([],['gc']):
        raise SystemExit('Usage: components.py CACHE fit|test [gc]')
    sources = [('gc', 6), ('zenodo', 4)]
    if argv[3:] == ['gc']:
        if len(argv)<3 or argv[2] not in ('fit','test') or argv[3:] not in ([],['gc']):
        raise SystemExit('Usage: components.py CACHE fit|test [gc]')
    sources = [('gc', 6)]
    jobs = [(source, i, n) for source, n in sources for i in range(n)]
    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(worker, jobs))
