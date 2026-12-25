// What each status, severity, kind of event and kind of writer is called, with its icon and
// colour: the one place to change them. Class names are written out whole, because Tailwind only
// generates the ones it finds as text. The colours themselves are in app/tokens.css.
import type {
  IncidentStatus,
  Severity,
  TimelineEventType,
} from "@incidex/shared";
import {
  BotIcon,
  type LucideIcon,
  MegaphoneIcon,
  RadarIcon,
  SearchCheckIcon,
  UserIcon,
  WrenchIcon,
} from "lucide-react";

interface IconConfig {
  label: string;
  icon: LucideIcon;
  /** Colour of the icon. */
  colour: string;
}

export const STATUS_CONFIG: Record<
  IncidentStatus,
  {
    label: string;
    /** What it means, for whoever has to choose one. */
    meaning: string;
    /** Colour of its ring. */
    colour: string;
    /** How much of the ring is filled, 0 to 1: the further along, the fuller. */
    filled: number;
  }
> = {
  investigating: {
    label: "Investigating",
    meaning: "The cause is not known yet.",
    colour: "text-warning",
    filled: 0,
  },
  identified: {
    label: "Identified",
    meaning: "The cause is known, the problem goes on.",
    colour: "text-link",
    filled: 0.5,
  },
  mitigated: {
    label: "Mitigated",
    meaning: "Users are fine again. The real fix may still come.",
    colour: "text-success",
    filled: 0.75,
  },
  resolved: {
    label: "Resolved",
    meaning: "Fixed, and over.",
    colour: "text-success",
    filled: 1,
  },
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

export const EVENT_TYPE_CONFIG: Record<TimelineEventType, IconConfig> = {
  detection: {
    label: "Detection",
    icon: RadarIcon,
    colour: "text-event-detection",
  },
  action: { label: "Action", icon: WrenchIcon, colour: "text-event-action" },
  finding: {
    label: "Finding",
    icon: SearchCheckIcon,
    colour: "text-event-finding",
  },
  communication: {
    label: "Communication",
    icon: MegaphoneIcon,
    colour: "text-event-communication",
  },
};

export const WRITER_CONFIG: Record<"human" | "agent", IconConfig> = {
  human: { label: "People", icon: UserIcon, colour: "text-person" },
  agent: { label: "Agents", icon: BotIcon, colour: "text-agent" },
};
