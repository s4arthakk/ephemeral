import type { ReactNode, Ref, UIEventHandler } from "react";

interface PadProps {
  /** Printed on the card, beside the name. */
  header?: ReactNode;
  /** Written on the film. */
  children: ReactNode;
  /** On the card, below the film. */
  footer?: ReactNode;
  /** "lift" pulls the sheet up; "drop" lays a clean one down. */
  sheet?: "lift" | "drop";
  filmRef?: Ref<HTMLDivElement>;
  onScroll?: UIEventHandler<HTMLDivElement>;
}

/** The writing pad. The same object carries every screen in the app. */
export function Pad({ header, children, footer, sheet, filmRef, onScroll }: PadProps) {
  return (
    <div className="pad">
      <div className="pad-top">
        <span className="brand">Ephemeral</span>
        {header}
      </div>
      <div className="well">
        <div className={`film ${sheet ?? ""}`} ref={filmRef} onScroll={onScroll}>
          {children}
        </div>
      </div>
      {footer}
    </div>
  );
}

/** A pad with one short message on it: loading, errors, endings. */
export function PadNotice({
  title,
  children,
  action,
  sheet,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  sheet?: PadProps["sheet"];
}) {
  return (
    <main className="stage">
      <Pad sheet={sheet}>
        <h1>{title}</h1>
        {children}
        {action && <div className="film-actions">{action}</div>}
      </Pad>
    </main>
  );
}
