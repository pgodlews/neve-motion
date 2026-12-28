"""Download and prepare two fixed public samples outside the checkout."""
from hashlib import sha256
import json
import os
from pathlib import Path
from subprocess import check_call
from sys import argv
from urllib.parse import urlencode
from zipfile import ZipFile

import duckdb

GC = 'https://huggingface.co/datasets/GoldenCheetah/gcclean/resolve/80d60bc2873159ea7afa24f4af948ead4a521989/data/'
PARQUET = {
    'activities/activities': '5bf3fc1cb9827fe1285bc669a90226584c53d36b1a3ef8c1d910836d7febd14b',
    'athlete_years/athlete_years': '65e10e78d6dc3712cc487d7a27975d0764552237dac4d3f81cc0aab21ae75cd4',
    'timeseries/part-00000': '89b6a9f494dc35453696c008a2f0972965d148514382830a3f5d4b6c455143ea',
}
ZENODO = 'https://zenodo.org/records/1202440/files/power_regression.zip'
# Within each user's sorted FIT files, zero based. First five distinct days
# for training, next five for testing. The region letters are weather queries.
AREAS = {'G': (42, 2.75), 'B': (46.75, 4.5), 'A': (45, 5.75)}
RIDERS = {
    1: (86, [13,14,15,16,17,18,21,24,25,26], 'BBBBBBBGGG'),
    2: (72, list(range(10)), 'BGGGGGGGGG'),
    3: (61, [2,3,5,6,9,12,14,21,24,28], 'AAAAAAAAAA'),
    5: (72, [10,14,17,20,21,22,24,25,27,29], 'BBBBBBBBBB'),
}


def download(url, name, checksum=None):
    path = Path(name)
    if not path.exists():
        tmp = path.with_suffix(path.suffix + '.partial')
        check_call(['curl', '-fsSL', '--retry', '3', '--max-time', '360', url, '-o', str(tmp)])
        tmp.replace(path)
    if checksum:
        digest = sha256()
        with path.open('rb') as stream:
            for block in iter(lambda: stream.read(1024*1024), b''):
                digest.update(block)
        if digest.hexdigest() != checksum:
            raise ValueError(f'Unexpected checksum for {name}')
    return path


def zenodo():
    path = download(ZENODO, 'power.zip',
                    'bb566e25d38ba078d58a789131be052e8cb96c4130b89d624fe149a97cd8973b')
    rides = []
    with ZipFile(path) as archive:
        for rider, (kg, indices, regions) in RIDERS.items():
            names = sorted(n for n in archive.namelist()
                           if n.startswith(f'user_{rider}/') and n.endswith('.fit'))
            for seq, (i, region) in enumerate(zip(indices, regions), 1):
                key = f'Z{rider}_{i:03}'
                day = Path(names[i]).name[:10]
                Path(key + '.fit').write_bytes(archive.read(names[i]))
                lat, lon = AREAS[region]
                params = dict(latitude=lat, longitude=lon, start_date=day, end_date=day,
                              hourly='temperature_2m,wind_speed_10m,wind_direction_10m,pressure_msl',
                              wind_speed_unit='ms', models='era5')
                download('https://archive-api.open-meteo.com/v1/archive?' + urlencode(params),
                         key + '.json')
                rides.append(dict(rider=f'Z{rider}', seq=seq, kg=kg, key=key))
    Path('zenodo-index.json').write_text(json.dumps(rides))


if __name__ == '__main__':
    repeat = argv[2:] == ['--replication']
    if argv[2:] and not repeat:
        raise ValueError('Optional argument is --replication')
    cache = Path(argv[1]).resolve()
    if repeat:
        cache = cache / 'replication'
        del PARQUET['timeseries/part-00000']
        PARQUET['timeseries/part-00001'] = 'f9e5e495f2ec1d33d43e0294a525fce975f80e5d49bf61a3ca1eaa7a4127d0d0'
    root = Path(__file__).resolve().parent
    if cache.is_relative_to(root.parents[1]):
        raise ValueError('Choose a dedicated cache outside the checkout')
    cache.mkdir(parents=True, exist_ok=True)
    os.chdir(cache)
    for part, digest in PARQUET.items():
        download(GC + part + '.parquet', Path(part).name + '.parquet', digest)
    duckdb.execute("set timezone='UTC'; set threads=4; set memory_limit='3GB'")
    sql = (root / 'cohort.sql').read_text()
    duckdb.execute(sql.replace('part-00000', 'part-00001') if repeat else sql)
    if not repeat:
        zenodo()
