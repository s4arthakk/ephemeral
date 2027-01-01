/** Past this many, dots stop being countable and the text does the job. */
const MAX_PEGS = 12;

export function Seats({
  taken,
  total,
  here,
  full,
}: {
  taken: number;
  total: number;
  here: number;
  full: boolean;
}) {
  const text = full
    ? "Full, nobody else can join"
    : `${taken} of ${total} seats taken`;
  return (
    <div className="seats">
      {total <= MAX_PEGS && (
        <span className="pegs" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <i key={i} className={i < taken ? "on" : ""} />
          ))}
        </span>
      )}
      <span>
        {text}
        {here !== taken && `, ${here} here now`}
      </span>
    </div>
  );
}
