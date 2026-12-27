"use client";

import { useState } from "react";

export function ParkAtxCodeChip({
  code,
  label,
  tone = "card",
}: {
  code: string | null;
  label: string;
  tone?: "card" | "viewer";
}) {
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const field = document.createElement("textarea");
      field.value = code;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.left = "-9999px";
      document.body.appendChild(field);
      field.select();
      document.execCommand("copy");
      field.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className={`park-atx-code${tone === "viewer" ? " viewer" : ""}`}>
      <span className="park-atx-code-chip">{label}</span>
      {code ? (
        <button
          className="park-atx-copy"
          type="button"
          onClick={() => void copyCode()}
          aria-label={copied ? "Park ATX zone code copied" : `Copy Park ATX zone code ${code}`}
        >
          {copied ? "Copied!" : "Copy"}
        </button>
      ) : null}
      <span className="park-atx-verify">Verify on sign</span>
    </div>
  );
}
