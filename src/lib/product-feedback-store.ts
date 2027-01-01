import { cameraCityId } from "@/cities";
import { sql } from "@/lib/db";
import { ensureOwnerColumns } from "@/lib/owner-schema";
import {
  WRITTEN_FEEDBACK_RATE_LIMIT,
  WRITTEN_FEEDBACK_RATE_WINDOW_MS,
  newFeedbackId,
  type CameraViewCountRow,
  type CameraViewVote,
  type WrittenFeedbackCategory,
  type WrittenFeedbackItem,
} from "@/lib/product-feedback";
import type { CityId } from "@/cities";

type WrittenRow = {
  id: string;
  created_at: string | Date;
  city: string;
  camera_id: string | null;
  camera_name: string | null;
  category: string;
  message: string;
  contact: string | null;
};

type VoteRow = {
  camera_id: string;
  vote: string;
  count: string | number;
};

function asIso(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
}

function asCity(value: string): CityId {
  return value === "seattle" ? "seattle" : "austin";
}

function asCategory(value: string): WrittenFeedbackCategory {
  if (value === "Idea" || value === "Bug" || value === "Missing area") return value;
  return "General";
}

export async function countRecentWrittenFeedback(clientKey: string): Promise<number> {
  const rows = await sql<{ count: string | number }>(
    `select count(*)::int as count
     from written_feedback
     where client_key = $1
       and created_at >= now() - ($2::int * interval '1 millisecond')`,
    [clientKey, WRITTEN_FEEDBACK_RATE_WINDOW_MS],
  );
  return Number(rows[0]?.count) || 0;
}

export async function insertWrittenFeedback(input: {
  city: CityId;
  cameraId: string | null;
  cameraName: string | null;
  category: WrittenFeedbackCategory;
  message: string;
  contact: string | null;
  clientKey: string;
  isTest: boolean;
  owner: boolean;
}): Promise<WrittenFeedbackItem> {
  await ensureOwnerColumns();
  const id = newFeedbackId();
  const rows = await sql<WrittenRow>(
    `insert into written_feedback
      (id, created_at, city, camera_id, camera_name, category, message, contact, client_key, is_test, owner)
     values ($1, now(), $2, $3, $4, $5, $6, $7, $8, $9, $10)
     returning id, created_at, city, camera_id, camera_name, category, message, contact`,
    [
      id,
      input.city,
      input.cameraId,
      input.cameraName,
      input.category,
      input.message,
      input.contact,
      input.clientKey,
      input.isTest,
      input.owner,
    ],
  );
  const row = rows[0];
  if (!row) throw new Error("Feedback was not saved");
  return {
    id: row.id,
    createdAt: asIso(row.created_at),
    city: asCity(row.city),
    cameraId: row.camera_id,
    cameraName: row.camera_name,
    category: asCategory(row.category),
    message: row.message,
    hasContact: Boolean(row.contact),
    contact: row.contact,
  };
}

export async function upsertCameraViewVote(input: {
  cameraId: string;
  vote: CameraViewVote;
  clientKey: string;
  isTest: boolean;
  owner: boolean;
}): Promise<{ id: string; createdAt: string; vote: CameraViewVote; updated: boolean }> {
  await ensureOwnerColumns();
  const existing = await sql<{ id: string; vote: string; created_at: string | Date }>(
    `select id, vote, created_at
     from camera_view_votes
     where client_key = $1 and camera_id = $2
     limit 1`,
    [input.clientKey, input.cameraId],
  );
  if (existing[0]) {
    return {
      id: existing[0].id,
      createdAt: asIso(existing[0].created_at),
      vote: existing[0].vote === "down" ? "down" : "up",
      updated: false,
    };
  }

  const id = newFeedbackId();
  try {
    const rows = await sql<{ id: string; created_at: string | Date; vote: string }>(
      `insert into camera_view_votes (id, created_at, city, camera_id, vote, client_key, is_test, owner)
       values ($1, now(), $2, $3, $4, $5, $6, $7)
       returning id, created_at, vote`,
      [id, cameraCityId(input.cameraId), input.cameraId, input.vote, input.clientKey, input.isTest, input.owner],
    );
    const row = rows[0];
    if (!row) throw new Error("Vote was not saved");
    return {
      id: row.id,
      createdAt: asIso(row.created_at),
      vote: row.vote === "down" ? "down" : "up",
      updated: true,
    };
  } catch (error) {
    const raced = await sql<{ id: string; vote: string; created_at: string | Date }>(
      `select id, vote, created_at
       from camera_view_votes
       where client_key = $1 and camera_id = $2
       limit 1`,
      [input.clientKey, input.cameraId],
    );
    if (raced[0]) {
      return {
        id: raced[0].id,
        createdAt: asIso(raced[0].created_at),
        vote: raced[0].vote === "down" ? "down" : "up",
        updated: false,
      };
    }
    throw error;
  }
}

function writtenItem(row: WrittenRow): WrittenFeedbackItem {
  return {
    id: row.id,
    createdAt: asIso(row.created_at),
    city: asCity(row.city),
    cameraId: row.camera_id,
    cameraName: row.camera_name,
    category: asCategory(row.category),
    message: row.message,
    hasContact: Boolean(row.contact),
    contact: row.contact,
  };
}

function cityCounts(rows: Array<{ city: string; count: string | number }>): {
  writtenFeedbackCount: number;
  writtenByCity: Record<CityId, number>;
} {
  const writtenByCity: Record<CityId, number> = { austin: 0, seattle: 0 };
  let writtenFeedbackCount = 0;
  for (const row of rows) {
    const count = Number(row.count) || 0;
    writtenFeedbackCount += count;
    writtenByCity[asCity(row.city)] += count;
  }
  return { writtenFeedbackCount, writtenByCity };
}

export async function loadWrittenFeedbackStats(): Promise<{
  writtenFeedback: WrittenFeedbackItem[];
  writtenFeedbackCount: number;
  writtenByCity: Record<CityId, number>;
  ownerWrittenFeedback: WrittenFeedbackItem[];
  ownerWrittenFeedbackCount: number;
  ownerWrittenByCity: Record<CityId, number>;
}> {
  await ensureOwnerColumns();
  const [rows, countRows, ownerRows, ownerCountRows] = await Promise.all([
    sql<WrittenRow>(
      `select id, created_at, city, camera_id, camera_name, category, message, contact
       from written_feedback
       where is_test = false and owner = false
       order by created_at desc
       limit 50`,
    ),
    sql<{ city: string; count: string | number }>(
      `select city, count(*)::int as count
       from written_feedback
       where is_test = false and owner = false
       group by city`,
    ),
    sql<WrittenRow>(
      `select id, created_at, city, camera_id, camera_name, category, message, contact
       from written_feedback
       where is_test = false and owner = true
       order by created_at desc
       limit 50`,
    ),
    sql<{ city: string; count: string | number }>(
      `select city, count(*)::int as count
       from written_feedback
       where is_test = false and owner = true
       group by city`,
    ),
  ]);

  const publicCounts = cityCounts(countRows);
  const ownerCounts = cityCounts(ownerCountRows);
  return {
    writtenFeedback: rows.map(writtenItem),
    writtenFeedbackCount: publicCounts.writtenFeedbackCount,
    writtenByCity: publicCounts.writtenByCity,
    ownerWrittenFeedback: ownerRows.map(writtenItem),
    ownerWrittenFeedbackCount: ownerCounts.writtenFeedbackCount,
    ownerWrittenByCity: ownerCounts.writtenByCity,
  };
}

function voteCounts(rows: VoteRow[]): CameraViewCountRow[] {
  return rows.flatMap((row) => {
    if (row.vote !== "up" && row.vote !== "down") return [];
    return [{ cameraId: row.camera_id, vote: row.vote, count: Number(row.count) || 0 }];
  });
}

export async function loadCameraViewCounts(): Promise<{
  publicVotes: CameraViewCountRow[];
  ownerVotes: CameraViewCountRow[];
}> {
  await ensureOwnerColumns();
  const [publicRows, ownerRows] = await Promise.all([
    sql<VoteRow>(
      `select camera_id, vote, count(*)::int as count
       from camera_view_votes
       where is_test = false and owner = false
       group by camera_id, vote`,
    ),
    sql<VoteRow>(
      `select camera_id, vote, count(*)::int as count
       from camera_view_votes
       where is_test = false and owner = true
       group by camera_id, vote`,
    ),
  ]);
  return { publicVotes: voteCounts(publicRows), ownerVotes: voteCounts(ownerRows) };
}

export function writtenFeedbackRateLimited(recentCount: number): boolean {
  return recentCount >= WRITTEN_FEEDBACK_RATE_LIMIT;
}
