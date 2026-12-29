create table if not exists written_feedback (
  id text primary key,
  created_at timestamptz not null default now(),
  city text not null,
  camera_id text,
  camera_name text,
  category text not null,
  message text not null,
  contact text,
  client_key text not null,
  is_test boolean not null default false
);

create index if not exists written_feedback_created_idx
  on written_feedback (created_at desc);

create index if not exists written_feedback_client_idx
  on written_feedback (client_key, created_at desc);

create table if not exists camera_view_votes (
  id text primary key,
  created_at timestamptz not null default now(),
  city text not null,
  camera_id text not null,
  vote text not null,
  client_key text not null,
  is_test boolean not null default false
);

create unique index if not exists camera_view_votes_client_camera_idx
  on camera_view_votes (client_key, camera_id);

create index if not exists camera_view_votes_camera_idx
  on camera_view_votes (camera_id, vote);
