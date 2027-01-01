"use client";

import { useState } from "react";

/** Takes the composer's place, so nothing is covered while you decide. */
export function ConfirmBar({
  question,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  question: string;
  confirmLabel: string;
  /** Resolves false if it didn't work. */
  onConfirm: () => Promise<boolean | void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleConfirm() {
    setBusy(true);
    setFailed(false);
    if ((await onConfirm()) === false) {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <div
      className="confirm"
      role="group"
      aria-label={question}
      onKeyDown={(e) => e.key === "Escape" && !busy && onCancel()}
    >
      <p role={failed ? "alert" : undefined}>
        {failed
          ? "That didn’t work, and the chat is still open. Check your connection and try again."
          : question}
      </p>
      <div className="confirm-actions">
        <button
          className="btn btn-outline"
          onClick={onCancel}
          disabled={busy}
          autoFocus
        >
          Keep talking
        </button>
        <button className="btn btn-wipe" onClick={handleConfirm} disabled={busy}>
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}
