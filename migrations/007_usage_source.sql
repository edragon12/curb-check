alter table usage_events add column if not exists source text;

create index if not exists usage_events_source_idx
  on usage_events (event_type, local_date, source);
