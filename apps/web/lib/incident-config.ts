// What each status and severity is called and which colour it has: the one place to change them.
// Class names are written out whole, because Tailwind only generates the ones it finds as text.
import type { IncidentStatus, Severity } from "@incidex/shared";

export const STATUS_CONFIG: Record<
  IncidentStatus,
  {
    label: string;
    /** Colour of its ring. */
    colour: string;
    /** How much of the ring is filled, 0 to 1: the further along, the fuller. */
    filled: number;
  }
> = {
  investigating: { label: "Investigating", colour: "text-warning", filled: 0 },
  identified: { label: "Identified", colour: "text-link", filled: 0.5 },
  mitigated: { label: "Mitigated", colour: "text-success", filled: 0.75 },
  resolved: { label: "Resolved", colour: "text-success", filled: 1 },
};

export const SEVERITY_CONFIG: Record<
  Severity,
  {
    /** What it means, for whoever has to choose one in a hurry. */
    meaning: string;
    /** Colour of its dot. */
    dot: string;
    /** Variant of components/ui/badge.tsx. */
    badge: "destructive" | "warning" | "default" | "outline";
  }
> = {
  SEV1: {
    meaning: "Critical. Most people can't use the product.",
    dot: "bg-destructive",
    badge: "destructive",
  },
  SEV2: {
    meaning: "Major. An important part is broken.",
    dot: "bg-warning",
    badge: "warning",
  },
  SEV3: {
    meaning: "Minor. Some people are affected, or there is a workaround.",
    dot: "bg-link",
    badge: "default",
  },
  SEV4: {
    meaning: "Low. Nobody is affected yet.",
    dot: "bg-faint",
    badge: "outline",
  },
};
