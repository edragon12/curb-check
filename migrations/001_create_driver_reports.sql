create table if not exists driver_reports (
  id text primary key,
  camera_id text not null,
  status text not null,
  note text not null default '',
  created_at timestamptz not null default now(),
  client_key text not null
);

create index if not exists driver_reports_created_idx
  on driver_reports (created_at desc);

create index if not exists driver_reports_camera_client_idx
  on driver_reports (camera_id, client_key, created_at desc);
