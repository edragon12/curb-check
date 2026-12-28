alter table usage_events add column if not exists city text;

create index if not exists usage_events_city_idx
  on usage_events (city, local_date);
