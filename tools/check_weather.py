# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["duckdb>=1.2,<2", "neve[fast]==0.7.0", "neve-rs==0.5.0", "numpy", "pyzstd", "huggingface_hub", "pyproj"]
# ///
"""Compare an English ride with nearby observations at a UTC timestamp."""
import argparse
from datetime import datetime, timezone
import math
from pathlib import Path
import tempfile
from urllib.request import urlopen
from shutil import copyfileobj

import duckdb
import neve
from pyproj import Transformer


def local(cache, repo, name):
    path = cache/repo/name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        url = f"https://huggingface.co/datasets/pgodlews/{repo}/resolve/main/{name}"
        with urlopen(url,timeout=60) as response, tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as tmp:
            copyfileobj(response,tmp)
        Path(tmp.name).replace(path)
    return str(path)


def haduk(cache,at,e,n):
    if not 1891<=at.year<=2025:
        return "Outside HadUK rainfall archive"
    x,y = math.floor((e+200000)/1000), math.floor((n+200000)/1000)
    if not (0<=x<900 and 0<=y<1450):
        return "Outside HadUK grid"
    path=local(cache,"neve-haduk-grid",f"rainfall/{at:%Y%m}.nvpk")
    v = float(neve.open_pack(path)[at.day-1,y,x])
    if not math.isfinite(v):
        return "Missing grid cell"
    return f"{v:.2f} mm, 24 hours from {at.date()} 09:00 UTC"


def wind(cache,at,lat,lon):
    if not 1949<=at.year<=2025:
        return "Outside MIDAS archive"
    repo="midas-open-uk-wind"
    obs=local(cache,repo,f"hourly/{at.year}.parquet")
    sites=local(cache,repo,"stations.parquet")
    stamp=at.replace(minute=0,second=0,microsecond=0,tzinfo=None)
    match=duckdb.execute("""
        select station_name,111.2*sqrt(pow(latitude-?,2)+pow((longitude-?)*?,2)) as km,
               mean_wind_speed*.514444,mean_wind_dir,mean_from
        from read_parquet(?) join read_parquet(?) using(src_id)
        where time=? and mean_wind_speed>=0 and (mean_wind_speed_q // 100)%10<>1
        order by km limit 1
    """,[lat,lon,math.cos(math.radians(lat)),obs,sites,stamp]).fetchone()
    if not match:
        return "No usable hourly wind"
    name,km,speed,direction,source=match
    bearing=f"from {direction}°" if direction is not None else "direction unavailable"
    return f"{name}, {km:.1f} km away, {stamp:%H:%M} UTC ({source}), {speed:.1f} m/s {bearing}"


def gauge(cache,at,e,n):
    repo="ea-rainfall-15min"
    sites=local(cache,repo,"stations.parquet")
    matches=duckdb.execute("""
        select id,label,sqrt(pow(easting-?,2)+pow(northing-?,2))/1000 as km
        from read_parquet(?) where easting is not null and northing is not null
        order by km limit 4
    """,[e,n,sites]).fetchall()
    stamp=at.replace(minute=at.minute//15*15,second=0,microsecond=0)
    for key,name,km in matches:
        if km>50:
            break
        path=local(cache,repo,f"readings/{key}.parquet")
        row=duckdb.execute("""
            select mm,quality,completeness,qcode from read_parquet(?) where time=?
        """,[path,stamp]).fetchone()
        if row and row[0] is not None and math.isfinite(row[0]) and row[1] not in ("Suspect","Missing"):
            flags=", ".join(str(v) for v in row[1:] if v)
            return f"{name}, {km:.1f} km away, 15 min ending {stamp:%H:%M} UTC, {row[0]:.2f} mm ({flags})"
    return "No usable reading among the nearest four gauges within 50 km"


if __name__ == "__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("lat",type=float)
    ap.add_argument("lon",type=float)
    ap.add_argument("utc",type=datetime.fromisoformat)
    ap.add_argument("--cache",type=Path,required=True)
    args=ap.parse_args()
    at=args.utc
    at=at.astimezone(timezone.utc) if at.tzinfo else at.replace(tzinfo=timezone.utc)
    e,n=Transformer.from_crs(4326,27700,always_xy=True).transform(args.lon,args.lat)
    failed=False
    for name,fn,coords in [("HadUK-Grid",haduk,(e,n)),("MIDAS wind",wind,(args.lat,args.lon)),
                           ("EA gauge",gauge,(e,n))]:
        try:
            print(name,fn(args.cache,at,*coords),flush=True)
        except Exception as exc:
            print(name,"unavailable",exc,flush=True)
            failed=True
    raise SystemExit(int(failed))
