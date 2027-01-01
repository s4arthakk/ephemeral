"use client";

import { useRef, useState } from "react";

export function Invite({
  url,
  alone,
  onBack,
}: {
  url: string;
  alone: boolean;
  onBack: () => void;
}) {
  const [copy, setCopy] = useState<"idle" | "copied" | "blocked">("idle");
  const linkRef = useRef<HTMLParagraphElement>(null);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopy("copied");
      setTimeout(() => setCopy("idle"), 2500);
    } catch {
      // Select it for them, so one keystroke finishes the job.
      if (linkRef.current) {
        window.getSelection()?.selectAllChildren(linkRef.current);
      }
      setCopy("blocked");
    }
  }

  return (
    <>
      <h2>{alone ? "Nobody else is here yet" : "Invite someone"}</h2>
      <p>
        Send this link to the people you want. Anyone who has it can take a seat.
      </p>
      <div className="invite">
        {/* Always the complete, working link: people copy what they see. */}
        <p className="link" ref={linkRef}>
          {url}
        </p>
        <button className="btn" onClick={handleCopy}>
          <span aria-live="polite">
            {copy === "copied" ? "Copied" : "Copy link"}
          </span>
        </button>
      </div>
      {copy === "blocked" && (
        <p className="error" role="alert">
          Your browser blocked copying. The link is selected, so you can copy it
          yourself.
        </p>
      )}
      <p className="note">
        Send the whole link. The part after the # unlocks the messages, and
        browsers don’t send it to our server.
      </p>
      {!alone && (
        <div className="film-actions">
          <button className="btn btn-outline" onClick={onBack}>
            Back to chat
          </button>
        </div>
      )}
    </>
  );
}
