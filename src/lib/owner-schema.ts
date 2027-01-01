import { sql } from "@/lib/db";

let ready: Promise<void> | null = null;

/** Preview skips migrate.mjs, and preview shares the production database. */
export function ensureOwnerColumns(): Promise<void> {
  ready ??= (async () => {
    await sql("alter table usage_events add column if not exists owner boolean not null default false");
    await sql("alter table parking_history add column if not exists owner boolean not null default false");
    await sql("alter table written_feedback add column if not exists owner boolean not null default false");
    await sql("alter table camera_view_votes add column if not exists owner boolean not null default false");
  })().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  return ready;
}
