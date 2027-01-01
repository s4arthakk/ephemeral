interface NameFieldProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string | null;
}

/** You sign the pad: the name goes straight onto the film. */
export function NameField({ value, onChange, disabled, error }: NameFieldProps) {
  return (
    <div>
      <label htmlFor="name">Your name in this chat</label>
      <input
        id="name"
        className="write"
        type="text"
        value={value}
        maxLength={32}
        placeholder="Alex"
        autoComplete="off"
        disabled={disabled}
        aria-invalid={!!error}
        aria-describedby={error ? "form-error" : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
