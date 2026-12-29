import { cameraCityId, getCity, isKnownCameraId, type CityId } from "@/cities";
import { prettyName } from "@/lib/geo";

export const WRITTEN_FEEDBACK_CATEGORIES = ["General", "Idea", "Bug", "Missing area"] as const;
export type WrittenFeedbackCategory = (typeof WRITTEN_FEEDBACK_CATEGORIES)[number];

export const WRITTEN_FEEDBACK_MESSAGE_MAX = 1000;
export const WRITTEN_FEEDBACK_MESSAGE_MIN = 3;
export const WRITTEN_FEEDBACK_CONTACT_MAX = 120;
export const WRITTEN_FEEDBACK_RATE_LIMIT = 3;
export const WRITTEN_FEEDBACK_RATE_WINDOW_MS = 10 * 60 * 1000;

export type CameraViewVote = "up" | "down";

export type WrittenFeedbackItem = {
  id: string;
  createdAt: string;
  city: CityId;
  cameraId: string | null;
  cameraName: string | null;
  category: WrittenFeedbackCategory;
  message: string;
  hasContact: boolean;
  contact?: string | null;
};

export type CameraViewCountRow = {
  cameraId: string;
  vote: CameraViewVote;
  count: number;
};

function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function isWrittenFeedbackCategory(value: unknown): value is WrittenFeedbackCategory {
  return typeof value === "string" && (WRITTEN_FEEDBACK_CATEGORIES as readonly string[]).includes(value);
}

export function isCameraViewVote(value: unknown): value is CameraViewVote {
  return value === "up" || value === "down";
}

export function parseCity(value: unknown): CityId | null {
  return value === "austin" || value === "seattle" ? value : null;
}

export function honeypotFilled(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function sanitizeFeedbackMessage(raw: unknown): string | null {
  const message = cleanText(raw, WRITTEN_FEEDBACK_MESSAGE_MAX);
  if (message.length < WRITTEN_FEEDBACK_MESSAGE_MIN) return null;
  return message;
}

export function sanitizeFeedbackContact(raw: unknown): string | null {
  const contact = cleanText(raw, WRITTEN_FEEDBACK_CONTACT_MAX);
  return contact || null;
}

export function resolveFeedbackCamera(cameraId: unknown, city: CityId): {
  cameraId: string | null;
  cameraName: string | null;
} {
  if (typeof cameraId !== "string" || !cameraId.trim()) {
    return { cameraId: null, cameraName: null };
  }
  const id = cameraId.trim();
  if (!isKnownCameraId(id) || cameraCityId(id) !== city) {
    return { cameraId: null, cameraName: null };
  }
  const camera = getCity(city).cameraById[id];
  return {
    cameraId: id,
    cameraName: camera ? prettyName(camera.name) : id,
  };
}

export function newFeedbackId(): string {
  return crypto.randomUUID();
}
