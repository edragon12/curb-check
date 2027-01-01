"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CityId } from "@/cities";
import { readOwnerMode } from "@/lib/owner-mode";
import {
  WRITTEN_FEEDBACK_CATEGORIES,
  WRITTEN_FEEDBACK_MESSAGE_MAX,
  type WrittenFeedbackCategory,
} from "@/lib/product-feedback";

const VISITOR_KEY = "curb-check.visitor-id";

function visitorId(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
    const created = window.crypto.randomUUID();
    window.localStorage.setItem(VISITOR_KEY, created);
    return created;
  } catch {
    return window.crypto.randomUUID();
  }
}

function isTestTraffic(): boolean {
  try {
    return window.navigator.webdriver === true;
  } catch {
    return false;
  }
}

export function FeedbackDialog({
  city,
  cameraId,
  cameraName,
  onClose,
}: {
  city: CityId;
  cameraId: string | null;
  cameraName: string | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const messageRef = useRef<HTMLTextAreaElement | null>(null);
  const [category, setCategory] = useState<WrittenFeedbackCategory>("General");
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    messageRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit() {
    const trimmed = message.trim();
    if (trimmed.length < 3) {
      setError("Add a short note about what is working, broken, or missing.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/written-feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          city,
          cameraId,
          category,
          message: trimmed,
          contact: contact.trim(),
          visitorId: visitorId(),
          website,
          isTest: isTestTraffic(),
          owner: readOwnerMode(),
        }),
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(payload?.error ?? "Could not send feedback.");
        return;
      }
      setSent(true);
    } catch {
      setError("Could not send feedback.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal" onClick={onClose}>
      <div
        className="modal-card feedback-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-head">
          <div>
            <h2 id={titleId}>Send feedback</h2>
            <p className="meta">
              {cameraName ? `${cameraName} · ` : ""}
              {city === "seattle" ? "Seattle" : "Austin"}
            </p>
          </div>
          <button className="close-btn" type="button" onClick={onClose} aria-label="Close feedback">
            ×
          </button>
        </div>

        {sent ? (
          <p className="feedback-thanks">Thanks—feedback sent!</p>
        ) : (
          <form
            className="feedback-form"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="feedback-pills" role="group" aria-label="Feedback category">
              {WRITTEN_FEEDBACK_CATEGORIES.map((item) => (
                <button
                  key={item}
                  className={`pill${category === item ? " active" : ""}`}
                  type="button"
                  aria-pressed={category === item}
                  onClick={() => setCategory(item)}
                >
                  {item}
                </button>
              ))}
            </div>
            <label className="feedback-field">
              <span>What&apos;s working, broken, or missing?</span>
              <textarea
                ref={messageRef}
                value={message}
                maxLength={WRITTEN_FEEDBACK_MESSAGE_MAX}
                onChange={(event) => setMessage(event.target.value)}
                required
                rows={5}
              />
              <small>{message.trim().length}/{WRITTEN_FEEDBACK_MESSAGE_MAX}</small>
            </label>
            <label className="feedback-field">
              <span>Email or handle if you&apos;d like a reply (optional)</span>
              <input
                value={contact}
                maxLength={120}
                onChange={(event) => setContact(event.target.value)}
                autoComplete="email"
              />
            </label>
            <label className="feedback-honeypot" aria-hidden="true">
              <span>Website</span>
              <input
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
              />
            </label>
            {error ? <p className="feedback-error">{error}</p> : null}
            <button className="feedback-submit" type="submit" disabled={busy}>
              {busy ? "Sending…" : "Send feedback"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
