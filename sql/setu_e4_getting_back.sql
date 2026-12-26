-- Setu E4: the way home for each day trip. Additive only; nothing existing changes. NOT APPLIED until the user approves.
-- Shape (every time needs src = the operator's own page + checked = the date it was seen):
-- { "main":"train"|"bus", "walk_min":15,
--   "train":{"status":"runs"|"suspended"|"replacement","from":"Otaki","prev":"19:10","last":"20:25","days":"daily"|"weekday"|"holiday","src":"https://…","checked":"2026-12-26"},
--   "bus":{…same}, "taxi":{"phone":"…","fare_yen":6000,"src":"https://…","checked":"2026-12-26"} }
alter table setu_day_trips
  add column if not exists getting_back jsonb check (getting_back is null or jsonb_typeof(getting_back) = 'object');
