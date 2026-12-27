alter table driver_reports add column if not exists curb_side text not null default '';
alter table driver_reports add column if not exists block_label text not null default '';

create table if not exists parking_history (
  id text primary key,
  camera_id text,
  garage_id text,
  curb_side text not null default '',
  block_label text not null default '',
  weekday smallint not null,
  hour_bucket smallint not null,
  kind text not null,
  status text not null,
  created_at timestamptz not null default now()
);

create index if not exists parking_history_created_idx
  on parking_history (created_at desc);

create index if not exists parking_history_camera_idx
  on parking_history (camera_id, weekday, hour_bucket);
