"use client";

// Who has this incident open now (step 4.4), from the notes document's awareness. Names and
// colours are written by the realtime server from each person's session (4.3), so they cannot
// be made up. Agents join this list in 4.6.
import {
  keepRecentlyLeft,
  peopleHere,
  type ShownPerson,
} from "@incidex/shared";
import { useEffect, useState } from "react";
import { useLive } from "./live-connection";

/** How long someone who left stays listed: a reload is back well within it. */
const GRACE_MS = 3_000;

/** Names shown before "and N more". */
const SHOWN = 8;

export function PresenceList({ myUserId }: { myUserId: string }) {
  const { provider, state } = useLive();
  const [people, setPeople] = useState<ShownPerson[]>([]);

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
  const others = people.filter((person) => !person.you);
  const shown = people.slice(0, SHOWN);
  const more = people.length - shown.length;

  return (
    <section aria-label="Who is here" className="text-sm">
      {!known ? (
        <p className="text-zinc-500">Who is here: unknown while offline.</p>
      ) : (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-zinc-500">
            {others.length === 0 ? "Only you are here." : "Here now:"}
          </span>
          {others.length > 0 &&
            shown.map((person) => (
              <span
                key={person.id}
                className="inline-flex items-center gap-1"
                title={person.tabs > 1 ? `${person.tabs} tabs open` : undefined}
              >
                <span
                  aria-hidden="true"
                  className="inline-block size-2.5 rounded-full"
                  style={{ backgroundColor: person.color }}
                />
                {person.you ? `${person.name} (you)` : person.name}
              </span>
            ))}
          {others.length > 0 && more > 0 && (
            <span className="text-zinc-500">and {more} more</span>
          )}
        </p>
      )}
    </section>
  );
}
