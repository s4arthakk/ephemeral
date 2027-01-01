import Link from "next/link";
import { PadNotice } from "@/components/Pad";

export default function EndedPage() {
  return (
    <PadNotice
      title="Wiped clean"
      sheet="drop"
      action={
        <Link className="btn" href="/">
          Start another chat
        </Link>
      }
    >
      <p>
        This chat has ended for everyone, and we never saved the messages.
        Someone could still have taken a screenshot.
      </p>
    </PadNotice>
  );
}
