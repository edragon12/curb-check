alter table parking_history add column if not exists is_test boolean not null default false;
alter table driver_reports add column if not exists is_test boolean not null default false;

update parking_history set is_test = true;
update driver_reports set is_test = true;

create index if not exists parking_history_public_idx
  on parking_history (camera_id, is_test, kind);
