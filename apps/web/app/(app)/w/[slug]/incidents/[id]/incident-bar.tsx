"use client";

// What must never scroll away (step U.5): status, severity, commander and who is here.
import {
  type IncidentStatus,
  SEVERITIES,
  type Severity,
  statusChoices,
} from "@incidex/shared";
import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import {
  type ReactNode,
  useEffect,
  useOptimistic,
  useRef,
  useTransition,
} from "react";
import { toast } from "sonner";
import { takeCommandAction, updateIncidentAction } from "@/actions/incidents";
import { Avatar } from "@/components/avatar";
import { SeverityBadge, StatusGlyph } from "@/components/incident-look";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SEVERITY_CONFIG, STATUS_CONFIG } from "@/lib/incident-config";
import { sendAction } from "@/lib/send-action";
import { flash } from "@/lib/use-arrivals";
import { useIncident } from "./live-incident";
import { PanelTabs } from "./panels";
import { PresenceButton } from "./presence-list";

/** The menu's value for no commander: an empty one would count as nothing chosen. */
const NOBODY = "nobody";

export function IncidentBar({
  myUserId,
  canWrite,
  canCommand,
  people,
}: {
  myUserId: string;
  canWrite: boolean;
  canCommand: boolean;
  /** Who can be the commander. */
  people: { userId: string; name: string }[];
}) {
  const { slug, incident, gone } = useIncident();
  // How high it is depends on the screen, the pointer and the notice. What sticks below it (the
  // notes' toolbar) and what scrolls to a place (globals.css) must know.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const root = document.documentElement.style;
    const observer = new ResizeObserver(() =>
      root.setProperty("--bar-height", `${element.offsetHeight}px`),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.removeProperty("--bar-height");
    };
  }, []);
  const save = (fields: Record<string, string>) =>
    sendAction(updateIncidentAction, {
      slug,
      incidentId: incident.id,
      ...fields,
    });
  const nameOf = (id: string) =>
    id === NOBODY
      ? null
      : id === incident.commanderId
        ? incident.commanderName
        : (people.find((person) => person.userId === id)?.name ?? null);

  return (
    // Below the phone's own bar, which is 14 high. globals.css keeps what the keyboard reaches
    // from hiding behind it.
    <div
      ref={bar}
      data-bar
      className="sticky top-14 z-10 -mx-4 flex flex-col gap-4 border-b bg-background px-4 pt-2.5 md:top-0 md:-mx-8 md:px-8"
    >
      <div className="flex min-w-0 items-center gap-1.5 @xl:gap-2">
        <Choice<IncidentStatus>
          name="Status"
          about="How far along it is. A change is written to the timeline."
          value={incident.status}
          save={canWrite ? (status) => save({ status }) : undefined}
          options={statusChoices(incident.status).map((status) => ({
            value: status,
            text:
              incident.status === "resolved" && status === "investigating"
                ? "Reopen as investigating"
                : STATUS_CONFIG[status].label,
            hint: STATUS_CONFIG[status].meaning,
            look: <StatusGlyph status={status} />,
          }))}
          label={(status) => STATUS_CONFIG[status].label}
          look={(status) => (
            <>
              <StatusGlyph status={status} />
              {STATUS_CONFIG[status].label}
            </>
          )}
        />
        <Choice<Severity>
          name="Severity"
          about="How bad it is for the people who use the product."
          value={incident.severity}
          save={canWrite ? (severity) => save({ severity }) : undefined}
          options={SEVERITIES.map((severity) => ({
            value: severity,
            text: SEVERITY_CONFIG[severity].meaning,
            look: <SeverityBadge severity={severity} />,
          }))}
          label={(severity) => severity}
          look={(severity) => <SeverityBadge severity={severity} />}
        />
        <Choice<string>
          name="Commander"
          about="Leads the response: coordinates and decides, so that others can fix."
          value={incident.commanderId ?? NOBODY}
          save={
            canCommand
              ? (id) =>
                  // An empty command is taken, not set: if someone was faster, they keep it.
                  id === myUserId && !incident.commanderId
                    ? sendAction(takeCommandAction, {
                        slug,
                        incidentId: incident.id,
                      })
                    : save({ commanderId: id === NOBODY ? "" : id })
              : undefined
          }
          options={[
            {
              value: NOBODY,
              text: "Nobody",
              look: <Avatar id={null} name={null} />,
            },
            ...people.map(({ userId, name }) => ({
              value: userId,
              text: userId === myUserId ? `${name} (you)` : name,
              look: <Avatar id={userId} name={name} />,
            })),
          ]}
          label={(id) => nameOf(id) ?? "nobody"}
          look={(id) => (
            <>
              {/* On a phone the word needs the room of the empty circle. */}
              <span className={nameOf(id) ? "contents" : "hidden @md:contents"}>
                <Avatar id={id} name={nameOf(id)} />
              </span>
              <span className="min-w-0 truncate">
                {nameOf(id) ?? (
                  <>
                    <span className="@md:hidden">Nobody</span>
                    <span className="hidden @md:inline">No commander</span>
                  </>
                )}
              </span>
            </>
          )}
        />
        <div className="ml-auto flex shrink-0 flex-col items-end gap-1">
          <BarLabel>
            Here<span className="@max-md:hidden"> now</span>
          </BarLabel>
          <PresenceButton myUserId={myUserId} />
        </div>
      </div>
      {gone && (
        <p
          role="alert"
          className="rounded-lg bg-destructive-tint px-3 py-2 text-sm text-destructive-foreground"
        >
          This incident was deleted. Copy what you still need: nothing here is
          saved any more.{" "}
          <Link
            href={`/w/${slug}/incidents`}
            className="font-medium underline underline-offset-2"
          >
            All incidents
          </Link>
        </p>
      )}
      <PanelTabs />
    </div>
  );
}

/** What the thing below it is. Hidden from screen readers: the control's own name says it. */
function BarLabel({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="px-1 text-xs leading-4 text-muted-foreground"
    >
      {children}
    </span>
  );
}

/**
 * A value that a menu changes. Not a select: with the keyboard, a closed select saves every
 * option it passes. The choice shows at once, and goes back if it is refused.
 */
function Choice<T extends string>({
  name,
  about,
  value,
  options,
  label,
  look,
  save,
}: {
  name: string;
  /** What it is for, on top of its menu. */
  about: string;
  value: T;
  options: { value: T; text: string; hint?: string; look: ReactNode }[];
  /** The value in words, for screen readers. */
  label: (value: T) => string;
  look: (value: T) => ReactNode;
  /** Not given to someone who cannot change it. */
  save?: (value: T) => Promise<{ error?: string }>;
}) {
  const [shown, setShown] = useOptimistic(value);
  const [pending, start] = useTransition();
  const element = useRef<HTMLElement>(null);
  const last = useRef(shown);
  useEffect(() => {
    if (last.current !== shown) flash(element.current);
    last.current = shown;
  }, [shown]);

  // The status and the severity keep their size; a long name gives way.
  const shell =
    "flex min-w-0 flex-col items-start gap-1 nth-1:shrink-0 nth-2:shrink-0";

  if (!save) {
    return (
      <div className={shell}>
        <BarLabel>{name}</BarLabel>
        <span
          ref={element}
          className="flex h-7.5 min-w-0 items-center gap-1.5 rounded-full px-1.5 text-[13px] font-medium"
        >
          <span className="sr-only">{name}: </span>
          {look(shown)}
        </span>
      </div>
    );
  }
  return (
    <div className={shell}>
      <BarLabel>{name}</BarLabel>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              ref={(button: HTMLElement | null) => {
                element.current = button;
              }}
              variant="outline"
              size="sm"
              aria-label={`${name}: ${label(shown)}`}
              aria-busy={pending}
              className="max-w-full min-w-0 shrink px-2 @xl:px-2.5"
            />
          }
        >
          {look(shown)}
          <ChevronDownIcon
            aria-hidden="true"
            className="hidden text-muted-foreground @xl:block"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuRadioGroup
            value={shown}
            onValueChange={(next: T) =>
              start(async () => {
                setShown(next);
                const { error } = await save(next);
                if (error) toast.error(error);
              })
            }
          >
            <DropdownMenuLabel className="max-w-80 text-pretty">
              {about}
            </DropdownMenuLabel>
            {options.map((option) => (
              <DropdownMenuRadioItem
                key={option.value}
                value={option.value}
                closeOnClick
              >
                {option.look}
                <span className="min-w-0 wrap-anywhere">
                  {option.text}
                  {option.hint && (
                    <span className="block text-[13px] text-muted-foreground">
                      {option.hint}
                    </span>
                  )}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
