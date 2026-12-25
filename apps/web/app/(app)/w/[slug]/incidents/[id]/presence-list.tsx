"use client";

// Who has this incident open now (step 4.4), from the notes document's awareness. Names and
// colours are written by the realtime server from each person's session (4.3), so they cannot
// be made up. Agents (4.6) hold no connection: the realtime server sends the agents that made
// a call about this incident in the last minute, as a stateless message.
import {
  type AgentsMessage,
  keepRecentlyLeft,
  parseLiveMessage,
  peopleHere,
  type ShownPerson,
} from "@incidex/shared";
import { WifiOffIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useLive } from "./live-connection";

/** How long someone who left stays listed: a reload is back well within it. */
const GRACE_MS = 3_000;

/** Names shown before "and N more". */
const SHOWN = 8;

/** Everyone here, this person first; `known` is false while the server cannot tell. */
function usePresence(myUserId: string) {
  const { provider, state } = useLive();
  const [people, setPeople] = useState<ShownPerson[]>([]);
  const [agents, setAgents] = useState<AgentsMessage["agents"]>([]);

  useEffect(() => {
    if (!provider) return;
    // The whole list each time; the server sends one when this page connects.
    const onStateless = ({ payload }: { payload: string }) => {
      const message = parseLiveMessage(payload);
      if (message && "agents" in message) setAgents(message.agents);
    };
    provider.on("stateless", onStateless);
    return () => {
      provider.off("stateless", onStateless);
    };
  }, [provider]);

  useEffect(() => {
    const awareness = provider?.awareness;
    if (!awareness) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The list as last shown, kept here rather than read from state: an updater function must
    // not start timers (React may call it twice).
    let shown: ShownPerson[] = [];
    const refresh = () => {
      clearTimeout(timer);
      const here = peopleHere(awareness.getStates(), myUserId);
      shown = keepRecentlyLeft(shown, here, Date.now(), GRACE_MS);
      setPeople(shown);
      // Someone is in their grace period: look again once it can have ended.
      if (shown.some((person) => person.leftAt !== undefined)) {
        timer = setTimeout(refresh, GRACE_MS);
      }
    };
    // "change", not "update": the 15-second renewals change nothing and need no render.
    awareness.on("change", refresh);
    refresh();
    return () => {
      clearTimeout(timer);
      awareness.off("change", refresh);
    };
  }, [provider, myUserId]);

  // Offline or refused, the provider forgets everyone else: "only you" would be wrong.
  const known = state.synced && state.connection === "connected";
  const everyone = [
    ...people.map((person) => ({ ...person, agent: false as const })),
    ...agents.map((agent) => ({ ...agent, agent: true as const })),
  ];
  return { known, everyone };
}

type Here = ReturnType<typeof usePresence>["everyone"][number];

const nameOf = (person: Here) =>
  person.agent
    ? `${person.name} (agent)`
    : person.you
      ? `${person.name} (you)`
      : person.name;

/** Avatars shown before "+N". */
const FACES = 3;

/** Who is here, small enough for the incident's bar (step U.5); a press lists the names. */
export function PresenceButton({ myUserId }: { myUserId: string }) {
  const { known, everyone } = usePresence(myUserId);
  // Connecting takes a moment, on every page load: only a longer wait is worth saying.
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (known) {
      setLate(false);
      return;
    }
    const timer = setTimeout(() => setLate(true), 3_000);
    return () => clearTimeout(timer);
  }, [known]);

  if (!known) {
    return (
      <p
        role="status"
        className="flex h-7.5 items-center gap-1.5 text-[13px] text-muted-foreground"
      >
        {late && (
          <>
            <WifiOffIcon aria-hidden="true" className="size-4" />
            Not live
          </>
        )}
      </p>
    );
  }
  const more = everyone.length - FACES;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="px-1 text-foreground"
            aria-label={`Here now: ${new Intl.ListFormat("en").format(everyone.map(nameOf))}`}
          />
        }
      >
        <span className="flex -space-x-1.5">
          {everyone.slice(0, FACES).map((person) => (
            // The page's colour around each, so that they stay apart where they overlap.
            <span
              key={`${person.agent}-${person.id}`}
              className={`bg-background p-0.5 ${person.agent ? "rounded-lg" : "rounded-full"}`}
            >
              <Avatar
                id={person.id}
                name={person.name}
                type={person.agent ? "agent" : "human"}
              />
            </span>
          ))}
        </span>
        {more > 0 && <span className="pr-1 tabular-nums">+{more}</span>}
      </PopoverTrigger>
      <PopoverContent>
        <PopoverTitle className="pb-2 text-xs text-muted-foreground">
          Here now
        </PopoverTitle>
        <ul className="flex flex-col gap-2">
          {everyone.map((person) => (
            <li
              key={`${person.agent}-${person.id}`}
              className="flex items-center gap-2"
            >
              <Avatar
                id={person.id}
                name={person.name}
                type={person.agent ? "agent" : "human"}
              />
              <span className="min-w-0 flex-1 wrap-anywhere">
                {nameOf(person)}
              </span>
              {!person.agent && (
                <span
                  title="The colour of their cursor in the notes"
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: person.color }}
                />
              )}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

export function PresenceList({ myUserId }: { myUserId: string }) {
  const { known, everyone } = usePresence(myUserId);
  const shown = everyone.slice(0, SHOWN);
  const more = everyone.length - shown.length;
  const alone = everyone.every((person) => !person.agent && person.you);

  return (
    <section aria-label="Who is here" className="text-sm">
      {!known ? (
        <p className="text-muted-foreground">
          Who is here: unknown while offline.
        </p>
      ) : (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-muted-foreground">
            {alone ? "Only you are here." : "Here now:"}
          </span>
          {!alone &&
            shown.map((person) =>
              person.agent ? (
                <span
                  key={`agent-${person.id}`}
                  className="inline-flex items-center gap-1"
                  title="An agent: made a call about this incident in the last minute"
                >
                  {/* A square, not a dot: agents have no cursor or colour of their own. */}
                  <span
                    aria-hidden="true"
                    className="inline-block size-2.5 rounded-sm bg-agent"
                  />
                  {person.name}
                  <span className="text-muted-foreground">(agent)</span>
                </span>
              ) : (
                <span
                  key={person.id}
                  className="inline-flex items-center gap-1"
                  title={
                    person.tabs > 1 ? `${person.tabs} tabs open` : undefined
                  }
                >
                  <span
                    aria-hidden="true"
                    className="inline-block size-2.5 rounded-full"
                    style={{ backgroundColor: person.color }}
                  />
                  {person.you ? `${person.name} (you)` : person.name}
                </span>
              ),
            )}
          {!alone && more > 0 && (
            <span className="text-muted-foreground">and {more} more</span>
          )}
        </p>
      )}
    </section>
  );
}
