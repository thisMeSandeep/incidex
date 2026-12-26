"use client";

// The hero's picture: people and an agent on one timeline. It is complete from the first paint;
// "Replay" shows it as it happened. Every event keeps its place while it is hidden, so nothing
// moves when one arrives.
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { SeverityBadge, StatusGlyph } from "@/components/incident-look";
import { STATUS_CONFIG } from "@/lib/incident-config";
import { flash } from "@/lib/use-arrivals";
import { ReplayButton } from "./replay-button";
import { EVENTS, INCIDENT, type Writer } from "./sample";
import { EventHead } from "./sample-event";

const BETWEEN = 1_300;

export function LiveSample() {
  // How many events have happened so far in a replay; all of them the rest of the time.
  const [shown, setShown] = useState<number>(EVENTS.length);
  const list = useRef<HTMLOListElement>(null);
  const playing = shown < EVENTS.length;

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      setShown(shown + 1);
      flash(list.current?.children[shown]);
    }, BETWEEN);
    return () => clearTimeout(timer);
  }, [playing, shown]);

  const happened = EVENTS.slice(0, shown);
  const status = happened.at(-1)?.status ?? "investigating";
  const here = new Map<string, Writer>(
    happened.map(({ writer }) => [writer.id, writer]),
  );

  return (
    <figure aria-label="A sample incident, as your team would see it">
      <div className="relative">
        <div className="overflow-clip rounded-[20px] border bg-card">
          <div className="flex flex-col gap-3 border-b px-4 pt-4 pb-3.5 sm:px-5">
            <p className="text-lg leading-snug font-medium tracking-tight sm:text-xl">
              {INCIDENT}
            </p>
            <div className="flex min-h-6 items-center gap-3 text-[13px]">
              <SeverityBadge severity="SEV2" />
              <span className="flex items-center gap-1.5 font-medium">
                <StatusGlyph status={status} />
                {STATUS_CONFIG[status].label}
              </span>
              <span className="ml-auto flex items-center gap-1.5">
                <span className="mr-1 text-muted-foreground max-sm:sr-only">
                  Here now
                </span>
                {[...here.values()].map((writer) => (
                  <span key={writer.id} title={writer.name}>
                    <Avatar {...writer} />
                    <span className="sr-only">{writer.name}</span>
                  </span>
                ))}
              </span>
            </div>
          </div>
          <ol ref={list} className="py-2 text-sm">
            {EVENTS.map(({ id, writer, type, time, body }, i) => (
              <li
                key={id}
                className={`relative flex gap-3 px-4 py-2 sm:px-5 ${
                  i < shown
                    ? "transition-[opacity,translate] duration-250 ease-quiet motion-reduce:transition-none"
                    : "invisible translate-y-1.5 opacity-0 motion-reduce:translate-y-0"
                }`}
              >
                {i < shown - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-9.5 -bottom-1 left-7 w-px bg-input sm:left-8"
                  />
                )}
                <Avatar {...writer} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <EventHead writer={writer} type={type} time={time} />
                  <p className="text-pretty">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        {/* A light that keeps going round the edge (landing.css). */}
        <span aria-hidden="true" className="glint rounded-[20px]" />
      </div>
      <figcaption className="mt-3 flex items-center justify-between gap-3 text-[13px] text-muted-foreground">
        A sample incident
        <ReplayButton
          playing={playing}
          about="the incident"
          onClick={() => setShown(playing ? EVENTS.length : 1)}
        />
      </figcaption>
    </figure>
  );
}
