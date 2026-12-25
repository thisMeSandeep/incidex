import { SearchIcon } from "lucide-react";
import type { Ref } from "react";
import { Input } from "@/components/ui/input";

/** Searches a list while someone types. */
export function SearchField({
  ref,
  label,
  placeholder,
  value,
  onChange,
}: {
  ref?: Ref<HTMLInputElement>;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <search className="relative min-w-0 flex-1">
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={ref}
        type="search"
        placeholder={placeholder}
        aria-label={label}
        maxLength={200}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full pl-9"
      />
    </search>
  );
}
