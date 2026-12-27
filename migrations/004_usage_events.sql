create table if not exists usage_events (
  id text primary key,
  event_type text not null,
  visitor_id text not null,
  query text not null default '',
  camera_id text,
  local_date text not null,
  created_at timestamptz not null default now(),
  is_test boolean not null default false
);

create index if not exists usage_events_public_date_idx
  on usage_events (is_test, local_date, event_type);

create index if not exists usage_events_visitor_idx
  on usage_events (visitor_id, local_date);

create index if not exists usage_events_search_idx
  on usage_events (event_type, local_date, query);
