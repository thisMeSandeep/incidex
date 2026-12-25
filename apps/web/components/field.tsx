import { type ReactNode, useId } from "react";

/**
 * A form field: its name above it, and what is wrong with it below. With `help`, give the field
 * `aria-describedby={helpId(id)}`.
 */
export function Field({
  label,
  hint,
  help,
  error,
  className = "",
  children,
}: {
  label: string;
  /** Beside the name: "optional". */
  hint?: string;
  /** Under the name: what to write. */
  help?: ReactNode;
  error?: string;
  className?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <div className="flex items-baseline gap-1.5 text-[13px]">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {hint && <span className="text-muted-foreground">{hint}</span>}
      </div>
      {help && (
        <p
          id={helpId(id)}
          className="-mt-1 text-[13px] text-pretty text-muted-foreground"
        >
          {help}
        </p>
      )}
      {children(id)}
      {error && (
        <span className="text-xs text-destructive-foreground">{error}</span>
      )}
    </div>
  );
}

export const helpId = (id: string) => `${id}-help`;
