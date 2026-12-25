"use client";

// What must never scroll away (step U.5): status, severity, commander and who is here.
import {
  type IncidentStatus,
  SEVERITIES,
  type Severity,
  statusChoices,
} from "@incidex/shared";
import { ChevronDownIcon } from "lucide-react";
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
  const { slug, incident } = useIncident();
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
      data-bar
      className="sticky top-14 z-10 -mx-4 flex flex-col gap-2.5 border-b bg-background px-4 py-2.5 md:top-0 md:-mx-8 md:px-8"
    >
      <div className="flex min-w-0 items-center gap-1.5 @xl:gap-2">
        <Choice<IncidentStatus>
          name="Status"
          value={incident.status}
          save={canWrite ? (status) => save({ status }) : undefined}
          options={statusChoices(incident.status).map((status) => ({
            value: status,
            text:
              incident.status === "resolved" && status === "investigating"
                ? "Reopen as investigating"
                : STATUS_CONFIG[status].label,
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
              <Avatar id={id} name={nameOf(id)} />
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
        <div className="ml-auto shrink-0">
          <PresenceButton myUserId={myUserId} />
        </div>
      </div>
      <PanelTabs />
    </div>
  );
}

/**
 * A value that a menu changes. Not a select: with the keyboard, a closed select saves every
 * option it passes. The choice shows at once, and goes back if it is refused.
 */
function Choice<T extends string>({
  name,
  value,
  options,
  label,
  look,
  save,
}: {
  name: string;
  value: T;
  options: { value: T; text: string; look: ReactNode }[];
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

  if (!save) {
    return (
      <span
        ref={element}
        className="flex h-7.5 min-w-0 items-center gap-1.5 rounded-full px-1.5 text-[13px] font-medium"
      >
        <span className="sr-only">{name}: </span>
        {look(shown)}
      </span>
    );
  }
  return (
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
            className="min-w-0 shrink px-2 first:shrink-0 @xl:px-2.5"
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
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              closeOnClick
            >
              {option.look}
              <span className="min-w-0 wrap-anywhere">{option.text}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
