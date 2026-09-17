import Link from "next/link";

export default function EndedPage() {
  return (
    <main className="center-screen">
      <h1>This chat has ended</h1>
      <p>
        The session was closed and every message is gone for good — nothing was
        ever stored on any server.
      </p>
      <Link className="link" href="/">
        Start a new chat
      </Link>
    </main>
  );
}
