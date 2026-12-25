import { type ReactNode, useId } from "react";

/** A form field: its name above it, and what is wrong with it below. */
export function Field({
  label,
  hint,
  error,
  className = "",
  children,
}: {
  label: string;
  /** Beside the name: "optional". */
  hint?: string;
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
      {children(id)}
      {error && (
        <span className="text-xs text-destructive-foreground">{error}</span>
      )}
    </div>
  );
}
