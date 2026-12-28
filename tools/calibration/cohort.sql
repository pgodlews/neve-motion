create temp table eligible as
with rows as (
select athlete_id,activity_id,year,median_body_mass_kg as kg,start_time_utc,time_s,distance_m,altitude_m,cadence_rpm,power_w,is_gap,
distance_m-lag(distance_m) over w as ds, altitude_m-lag(altitude_m) over w as dz
from 'part-00000.parquet' join 'activities.parquet' using (athlete_id,activity_id,year)
join 'athlete_years.parquet' using(athlete_id,year)
where sport='Bike' and data_flags like 'TDSP_C_AG%' and active_measured_s between 1800 and 7200
and median_body_mass_kg between 40 and 130 and median_body_mass_kg<>75
window w as (partition by athlete_id,activity_id order by time_s)
)
select athlete_id,activity_id,year,kg,start_time_utc,count(*) n from rows
group by 1,2,3,4,5
having sum(is_gap)=0 and count(distance_m)=n and count(altitude_m)=n and count(power_w)=n
and max(time_s)-min(time_s)=n-1 and min(ds)>=0 and max(ds)<=30 and max(abs(dz))<=6
and max(distance_m)-min(distance_m) between 10000 and 75000 and max(altitude_m)-min(altitude_m)>=10
and min(power_w)>=0 and max(power_w)<=2000 and avg((coalesce(cadence_rpm,0) between 20 and 180)::int)>=0.5
qualify row_number() over(partition by athlete_id,cast(start_time_utc as date) order by start_time_utc,activity_id)=1;

-- Require at least ten usable half minutes before choosing the split.
create temp table usable as
with samples as (
  select athlete_id, activity_id, time_s, distance_m, power_w, cadence_rpm,
    row_number() over w - 1 as i,
    (distance_m-lag(distance_m,2) over w)/2 as v,
    max(distance_m) over(partition by athlete_id,activity_id) as total
  from 'part-00000.parquet' join eligible using(athlete_id,activity_id)
  window w as (partition by athlete_id,activity_id order by time_s)
), speeds as (
  select *, v-lag(v) over w as dv, lead(v) over w as next_v
  from samples window w as (partition by athlete_id,activity_id order by time_s)
), blocks as (
  select athlete_id, activity_id, floor(i/30) as block_number
  from speeds group by 1,2,3
  having count(*)=30 and min(v)>=4 and min(next_v)>=4 and count(next_v)=30
    and min(dv)>=-1.5 and min(distance_m)<max(total)-751
    and count(*) filter(where power_w>0 and cadence_rpm>0 and cadence_rpm<=200)>=24
)
select athlete_id,activity_id from blocks group by 1,2 having count(*)>=10;

-- Pick one season per rider without looking at any simulation errors.
create temp table selection as
with seasons as (
  select athlete_id,year from eligible join usable using(athlete_id,activity_id) group by 1,2 having count(*)>=10
  qualify row_number() over(partition by athlete_id order by count(*) desc,year)=1
)
select athlete_id,activity_id,year,kg,
  dense_rank() over(order by athlete_id) as rider,
  row_number() over(partition by athlete_id order by start_time_utc) as seq
from eligible join usable using(athlete_id,activity_id) join seasons using(athlete_id,year)
qualify seq<=10;

copy (
  select rider,seq,kg,year,
    list([distance_m,altitude_m,power_w,cadence_rpm] order by time_s) as samples
  from 'part-00000.parquet' join selection using(athlete_id,activity_id,year)
  group by 1,2,3,4 order by rider,seq
) to 'cohort.ndjson' (format json);
