"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ConfirmBar } from "@/components/ConfirmBar";
import { Invite } from "@/components/Invite";
import { NameField } from "@/components/NameField";
import { Pad, PadNotice } from "@/components/Pad";
import { Seats } from "@/components/Seats";
import { useRoom, type ChatMessage } from "@/lib/useRoom";

const startLink = (
  <Link className="btn" href="/">
    Start your own chat
  </Link>
);

const sameSender = (m: ChatMessage, prev?: ChatMessage) =>
  prev?.kind === "chat" && prev.senderKey === m.senderKey;

export default function RoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const room = useRoom(roomId);
  const [name, setName] = useState("");
  const [draft, setDraft] = useState("");
  const [inviting, setInviting] = useState(false);
  const [asking, setAsking] = useState(false);
  const filmRef = useRef<HTMLDivElement>(null);
  const followingRef = useRef(true);
  const exitRef = useRef<HTMLButtonElement>(null);

  const { phase, messages } = room;
  const alone = room.here === 1 && messages.length === 0;
  const showInvite =
    phase === "chatting" && !room.full && (inviting || alone);

  // Follow new messages, unless the reader has scrolled up to older ones.
  const last = messages[messages.length - 1];
  useEffect(() => {
    const film = filmRef.current;
    if (!film || showInvite) return;
    if (last?.mine || followingRef.current) film.scrollTop = film.scrollHeight;
  }, [last?.id, last?.mine, showInvite]);

  if (phase === "loading") return <PadNotice title="Opening…" />;
  if (phase === "connecting") return <PadNotice title="Connecting…" />;

  if (phase === "no-key") {
    return (
      <PadNotice title="This link is missing its key" action={startLink}>
        <p>
          The part after the # unlocks the messages, and it isn’t here. Ask
          whoever invited you to send the whole link again.
        </p>
      </PadNotice>
    );
  }

  if (phase === "full") {
    return (
      <PadNotice title="Every seat is taken" action={startLink}>
        <p>
          Seats don’t open up again, even when someone leaves. To talk to these
          people, someone needs to start a new chat.
        </p>
      </PadNotice>
    );
  }

  if (phase === "unreachable") {
    return (
      <PadNotice
        title="Can’t reach the chat"
        action={
          <button className="btn" onClick={() => window.location.reload()}>
            Try again
          </button>
        }
      >
        <p>Check your internet connection. Your seat is still yours.</p>
      </PadNotice>
    );
  }

  if (phase === "name-entry" || phase === "joining") {
    const joining = phase === "joining";
    return (
      <main className="stage">
        <Pad>
          <form
            className="film-form"
            onSubmit={(e) => {
              e.preventDefault();
              room.join(name);
            }}
          >
            <h1>You’re invited to a chat</h1>
            <NameField
              value={name}
              onChange={setName}
              disabled={joining}
              error={room.error}
            />
            <p className="note">
              Messages disappear from everyone’s screen when the chat ends.
            </p>
            <div className="film-actions">
              <button className="btn" disabled={joining}>
                {joining ? "Joining…" : "Take a seat"}
              </button>
              {room.error && (
                <p className="error" id="form-error" role="alert">
                  {room.error}
                </p>
              )}
            </div>
          </form>
        </Pad>
      </main>
    );
  }

  const ending = phase === "ending";

  const header = (
    <>
      <Seats
        taken={room.seatsTaken}
        total={room.maxParticipants}
        here={room.here}
        full={room.full}
      />
      <div className="pad-actions">
        {!room.full && !showInvite && (
          <button
            className="btn btn-outline btn-small"
            onClick={() => setInviting(true)}
          >
            Invite
          </button>
        )}
        <button
          ref={exitRef}
          className={`btn btn-small ${room.isHost ? "btn-wipe" : "btn-outline"}`}
          onClick={() => setAsking(true)}
          disabled={asking || ending}
        >
          {room.isHost ? "End chat" : "Leave"}
        </button>
      </div>
    </>
  );

  const footer = ending ? null : (
    <div className="pad-foot">
      {!room.online ? (
        <p className="banner" role="status">
          You’re offline. Trying to reconnect.
        </p>
      ) : (
        room.missingHost && (
          <p className="banner" role="status">
            {room.missingHost} lost connection. The chat ends in about a minute
            unless they come back.
          </p>
        )
      )}
      {asking ? (
        <ConfirmBar
          question={
            room.isHost
              ? "End this chat for everyone? The messages can’t be brought back."
              : "Leave this chat? You’ll lose the messages, and if it’s full you can’t come back."
          }
          confirmLabel={room.isHost ? "End chat" : "Leave"}
          onConfirm={room.isHost ? room.end : room.leave}
          onCancel={() => {
            // The composer takes focus when it returns; without one, go back to
            // the button that asked.
            flushSync(() => setAsking(false));
            if (showInvite) exitRef.current?.focus();
          }}
        />
      ) : (
        !showInvite && (
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              room.send(draft);
              setDraft("");
            }}
          >
            <input
              type="text"
              aria-label="Message"
              placeholder="Write a message"
              value={draft}
              maxLength={2000}
              autoComplete="off"
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
            />
            <button className="btn">Send</button>
          </form>
        )
      )}
    </div>
  );

  return (
    <main className="stage stage-room">
      <h1 className="sr-only">Chat</h1>
      <Pad
        header={header}
        footer={footer}
        filmRef={filmRef}
        onScroll={(e) => {
          if (showInvite) return;
          const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
          followingRef.current = scrollHeight - scrollTop - clientHeight < 80;
        }}
        sheet={ending ? "lift" : undefined}
      >
        {showInvite ? (
          <Invite
            url={room.inviteUrl()}
            alone={alone}
            onBack={() => setInviting(false)}
          />
        ) : (
          <div className="log" role="log" aria-label="Messages" tabIndex={0}>
            {messages.length === 0 && (
              <p className="msg-system">
                No messages yet. Anything written before you arrived isn’t shown.
              </p>
            )}
            {messages.map((m, i) =>
              m.kind === "system" ? (
                <p key={m.id} className="msg-system">
                  {m.text}
                </p>
              ) : (
                <div key={m.id} className={`msg ${m.mine ? "mine" : ""} ${
                    sameSender(m, messages[i - 1]) ? "continued" : ""
                  }`}
                >
                  {!sameSender(m, messages[i - 1]) && (
                    <span className={m.mine ? "sr-only" : "sender"}>
                      {m.mine ? "You" : m.senderName}
                    </span>
                  )}
                  <p>{m.text}</p>
                  {m.delivery === "sending" && !room.online && (
                    <span className="delivery">Waiting to send</span>
                  )}
                  {m.delivery === "failed" && (
                    <span className="delivery error">
                      Not sent.{" "}
                      <button className="text-btn" onClick={() => room.retry(m)}>
                        Try again
                      </button>
                    </span>
                  )}
                </div>
              )
            )}
          </div>
        )}
      </Pad>
    </main>
  );
}
