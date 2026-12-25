"use client";

// The postmortem's sections and what each still needs (step U.7): a list beside the text, or a
// menu in the bar where there is no room for one.
import { POSTMORTEM_SECTIONS, type PostmortemField } from "@incidex/shared";
import {
  CheckIcon,
  ChevronDownIcon,
  CircleDashedIcon,
  LoaderCircleIcon,
  type LucideIcon,
  MessageSquarePlusIcon,
  SparklesIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { SectionNote } from "./section-states";

export const headingId = (field: PostmortemField) => `section-${field}`;

/** What each section needs; undefined until the text is there, when nobody can say. */
export type Notes = Record<PostmortemField, SectionNote[]> | undefined;

// Important, because a menu's items colour every icon in them grey.
const LOOK: Record<
  SectionNote["kind"],
  { icon: LucideIcon; colour: string; className?: string }
> = {
  writing: {
    icon: LoaderCircleIcon,
    colour: "text-agent-foreground!",
    className: "animate-spin motion-reduce:animate-none",
  },
  failed: { icon: TriangleAlertIcon, colour: "text-destructive-foreground!" },
  suggestions: {
    icon: MessageSquarePlusIcon,
    colour: "text-agent-foreground!",
  },
  unchecked: { icon: SparklesIcon, colour: "text-agent-foreground!" },
  empty: { icon: CircleDashedIcon, colour: "text-muted-foreground!" },
};

function Item({ title, notes }: { title: string; notes?: SectionNote[] }) {
  const first = notes?.[0];
  const look = first && LOOK[first.kind];
  const Icon = look?.icon ?? CheckIcon;
  return (
    <>
      {/* Its place is kept until the text has loaded. */}
      <span className="flex h-5 w-4 shrink-0 items-center" aria-hidden="true">
        {notes && (
          <Icon
            className={`size-4 ${look?.colour ?? "text-faint"} ${look?.className ?? ""}`}
          />
        )}
      </span>
      <span className="min-w-0">
        {title}
        {notes && notes.length > 0 && (
          <span className="block text-xs font-normal">
            {notes.map((note, i) => (
              <span key={note.kind} className={LOOK[note.kind].colour}>
                {i > 0 && " · "}
                {note.text}
              </span>
            ))}
          </span>
        )}
      </span>
    </>
  );
}

/** The section being read: the last one whose heading has reached the bar. */
export function useCurrentSection(): {
  current: PostmortemField;
  /** Tells it which one someone chose in the outline. */
  choose: (field: PostmortemField) => void;
} {
  const [current, setCurrent] = useState<PostmortemField>("summary");
  const chosen = useRef<PostmortemField>(undefined);
  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      const root = document.documentElement;
      const line =
        Number.parseFloat(getComputedStyle(root).scrollPaddingTop || "0") + 24;
      // The last sections can be too short to reach the bar: at the end of the page it is the one
      // that was chosen, or the last.
      const atEnd =
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >= root.scrollHeight - 2;
      if (!atEnd) chosen.current = undefined;
      else if (chosen.current) {
        setCurrent(chosen.current);
        return;
      }
      const reached = POSTMORTEM_SECTIONS.filter(({ field }) => {
        const top = document
          .getElementById(headingId(field))
          ?.getBoundingClientRect().top;
        return top !== undefined && top <= (atEnd ? window.innerHeight : line);
      });
      setCurrent(reached.at(-1)?.field ?? "summary");
    };
    const soon = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
    };
  }, []);
  const choose = useCallback((field: PostmortemField) => {
    chosen.current = field;
    setCurrent(field);
  }, []);
  return { current, choose };
}

export function Outline({
  notes,
  current,
  onChoose,
}: {
  notes: Notes;
  current: PostmortemField;
  onChoose: (field: PostmortemField) => void;
}) {
  return (
    <nav aria-label="Sections">
      <ul className="flex flex-col gap-0.5">
        {POSTMORTEM_SECTIONS.map(({ field, title }) => (
          <li key={field}>
            <a
              href={`#${headingId(field)}`}
              onClick={() => onChoose(field)}
              aria-current={current === field ? "location" : undefined}
              className="flex gap-2 rounded-md px-2 py-1.5 text-[13px] leading-5 text-muted-foreground transition-colors duration-150 ease-quiet hover:bg-secondary hover:text-foreground aria-[current]:bg-secondary aria-[current]:font-medium aria-[current]:text-foreground"
            >
              <Item title={title} notes={notes?.[field]} />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function OutlineMenu({
  notes,
  current,
  onChoose,
}: {
  notes: Notes;
  current: PostmortemField;
  onChoose: (field: PostmortemField) => void;
}) {
  return (
    // Not modal: a modal menu locks the page's scrolling, which is what an item is for.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm" className="min-w-0 shrink" />
        }
      >
        <span className="sr-only">Sections, now at </span>
        <span className="truncate">
          {POSTMORTEM_SECTIONS.find(({ field }) => field === current)?.title}
        </span>
        <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {POSTMORTEM_SECTIONS.map(({ field, title }) => (
          <DropdownMenuItem
            key={field}
            className="items-start"
            onClick={() => {
              onChoose(field);
              document.getElementById(headingId(field))?.scrollIntoView();
            }}
          >
            <Item title={title} notes={notes?.[field]} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
