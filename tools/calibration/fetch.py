"""Fetch the public calibration fixtures. No user files or GPS traces are read."""
import csv
import json
from hashlib import sha256
from io import BytesIO, StringIO
from pathlib import Path
from subprocess import check_output
from sys import argv
from urllib.parse import urlencode
from zipfile import ZipFile

VECTOR = "https://www.dropbox.com/sh/qaf3kjqz6carv2x/AAD4Xhe8DgUszB5ntSNuIGtPa/DCRFullVectorDataSet.zip?dl=1"
GC = "https://raw.githubusercontent.com/GoldenCheetah/GoldenCheetah/a0240cb57821655a468b0ec7e592f388069290c2/test/"
FILES = {
    'G0': 'aerolab/helmet%20testing/2018-10-03-07-45-28.fit',
    'G1': 'aerolab/helmet%20testing/2018-10-03-08-05-11.fit',
    'G33': 'rides/Garmin1000_withFirstbeat.fit',
    'G37': 'rides/Karoo-Botley_BW_Swanmore_Wickham-2025-05-09-1238.fit',
    'G41': 'rides/SigmaRox11_1.fit',
    'G43': 'rides/Weather_XDATA_2016_02_06_13_01_22.fit',
}
# UTC ride day, airport and approximate area for independent ERA5 comparison.
RIDES = {
    'D3': ('2013-08-06', 'BDU', 40, -105.25),
    'D4': ('2013-08-08', 'OKV', 38.85, -78.2),
    'D5': ('2013-08-12', 'CYYT', 47.6, -52.85),
    'D6': ('2013-08-13', 'CYYT', 47.65, -52.8),
    'D7': ('2013-08-16', 'CYYT', 47.65, -52.8),
    'D8': ('2013-08-18', 'CYYT', 47.6, -52.7),
    'D12': ('2013-09-01', 'LFPO', 48.8, 2.2),
    'D15': ('2013-09-08', 'LFPO', 48.85, 2.35),
    'G0': ('2018-10-03', 'TYR', 32.2, -95.6),
    'G1': ('2018-10-03', 'TYR', 32.2, -95.6),
    'G33': ('2018-12-31', 'LSGG', 46.15, 6.1),
    'G37': ('2025-05-09', 'EGHI', 50.95, -1.2),
    'G41': ('2024-09-19', 'EDLP', 51.65, 8.15),
    'G43': ('2016-02-06', 'LSGG', 46.1, 6.15),
}


def fetch(url, name, digest=None):
    path = cache / name
    data = path.read_bytes() if path.exists() else check_output(
        ['curl', '-fsSL', '--retry', '3', '--connect-timeout', '8', '--max-time', '120', url])
    if digest and sha256(data).hexdigest() != digest:
        raise ValueError(f'Unexpected checksum for {name}')
    if not path.exists():
        path.write_bytes(data)
    return data


STATIONS = {
    'BDU': '72053300160', 'OKV': '72405303717', 'CYYT': '71801099999',
    'LFPO': '07149099999', 'TYR': '72244813972', 'LSGG': '06700099999',
    'EGHI': '03865099999', 'EDLP': '10426099999',
}


def observations(data, day):
    rows = {}
    for row in csv.DictReader(StringIO(data.decode('utf8'))):
        if not row['DATE'].startswith(day) or row['REPORT_TYPE'] not in ('FM-15', 'FM-12'):
            continue
        direction, dq, kind, speed, sq = row['WND'].split(',')
        temp, tq = row['TMP'].split(',')
        if sq in ('2', '3', '6', '7') or tq in ('2', '3', '6', '7'):
            continue
        if int(speed) == 9999 or int(temp) == 9999:
            continue
        if int(speed) and (int(direction) == 999 or dq in ('2', '3', '6', '7')):
            continue  # Missing or variable bearing is not a calm wind.
        if row['DATE'] not in rows or row['REPORT_TYPE'] == 'FM-15':
            rows[row['DATE']] = [row['DATE'] + 'Z', int(temp)/10, int(speed)/10,
                                 int(direction) if int(speed) else 0]
    return sorted(rows.values())


def weather(key, day, station, lat, lon):
    station_id = STATIONS[station]
    year = day[:4]
    data = fetch(f'https://noaa-global-hourly-pds.s3.amazonaws.com/{year}/{station_id}.csv',
                 f'{station_id}-{year}.csv')
    rows = observations(data, day)
    if not rows:
        raise ValueError(f'No observations from {station} on {day}')
    (cache / (key + '.station.json')).write_text(json.dumps(rows))
    params = dict(latitude=lat, longitude=lon, start_date=day, end_date=day,
                  hourly='temperature_2m,wind_speed_10m,wind_direction_10m,pressure_msl',
                  wind_speed_unit='ms', models='era5')
    fetch('https://archive-api.open-meteo.com/v1/archive?' + urlencode(params), key + '.json')


if __name__ == '__main__':
    cache = Path(argv[1]).resolve()
    if cache.is_relative_to(Path(__file__).resolve().parents[2]):
        raise ValueError('Choose a cache outside the checkout')
    cache.mkdir(parents=True, exist_ok=True)
    archive = ZipFile(BytesIO(fetch(VECTOR, 'vector.zip',
        'cf37241ad6ff122b1ee9bbc8326a3aa13c6a7caf4fd1833625db7c33c53e64a6')))
    for key, meta in RIDES.items():
        print(key, flush=True)
        if key in FILES:
            fetch(GC + FILES[key], key + '.fit')
        else:
            for meter in (['Vector', 'Stages', 'PowerTap', 'Quarq'] if key == 'D7' else ['Vector']):
                name, = [s for s in archive.namelist() if s.startswith(f'Ride {key[1:]} -')
                         and '/Edge' in s and meter in s and s.endswith('.fit')]
                suffix = '' if meter == 'Vector' else '-' + meter
                (cache / (key + suffix + '.fit')).write_bytes(archive.read(name))
        weather(key, *meta)
