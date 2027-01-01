alter table usage_events add column if not exists owner boolean not null default false;
alter table parking_history add column if not exists owner boolean not null default false;
alter table written_feedback add column if not exists owner boolean not null default false;
alter table camera_view_votes add column if not exists owner boolean not null default false;

create index if not exists usage_events_owner_idx
  on usage_events (owner, is_test, local_date, event_type);

create index if not exists parking_history_owner_idx
  on parking_history (owner, is_test, kind);
