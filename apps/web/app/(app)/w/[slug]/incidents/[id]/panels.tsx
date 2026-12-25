"use client";

// The incident page's parts, one at a time (tabs since U.6; U.5 had them on a phone only). The
// tab is in the URL. It changes through the browser's history and not the router, and a hidden
// part stays mounted: the timeline holds events that are not sent yet, the notes hold a
// connection, and forms hold what was typed.
import { usePathname, useSearchParams } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  INCIDENT_TABS,
  type IncidentTab,
  readTab,
  tabSearch,
} from "@/lib/incident-tabs";

/** Something in a tab that needs this person: said in words, and shown as a dot. */
interface Mark {
  why: string;
  tone: "warning" | "destructive";
}
interface News {
  count?: number;
  /** Rows that arrived while another tab was open. */
  fresh: number;
}

interface Panels {
  tab: IncidentTab;
  marks: Partial<Record<IncidentTab, Mark>>;
  setMark: (tab: IncidentTab, mark: Mark | undefined) => void;
  news: Partial<Record<IncidentTab, News>>;
  setNews: (tab: IncidentTab, news: News) => void;
}
const PanelsContext = createContext<Panels | null>(null);

function usePanels(): Panels {
  const panels = useContext(PanelsContext);
  if (!panels) throw new Error("usePanels outside <PanelsProvider>");
  return panels;
}

export function PanelsProvider({ children }: { children: ReactNode }) {
  const tab = readTab(useSearchParams());
  const [marks, setMarks] = useState<Panels["marks"]>({});
  const [news, setNews] = useState<Panels["news"]>({});
  const panels = useMemo<Panels>(
    () => ({
      tab,
      marks,
      setMark: (which, mark) =>
        setMarks((current) => ({ ...current, [which]: mark })),
      news,
      setNews: (which, next) =>
        setNews((current) => ({ ...current, [which]: next })),
    }),
    [tab, marks, news],
  );
  return <PanelsContext value={panels}>{children}</PanelsContext>;
}

/** Puts a dot on a tab, so something that needs the person is not hidden with it. */
export function useTabMark(
  tab: IncidentTab,
  why: string | undefined,
  tone: Mark["tone"] = "warning",
) {
  const { setMark } = usePanels();
  const set = useRef(setMark);
  set.current = setMark;
  useEffect(
    () => set.current(tab, why === undefined ? undefined : { why, tone }),
    [tab, why, tone],
  );
}

/** Tells a tab how many rows it has, and which of them came while the person was on another. */
export function useTabRows(
  tab: IncidentTab,
  rows: { id: string }[],
  count?: number,
) {
  const { setNews, tab: open } = usePanels();
  const set = useRef(setNews);
  set.current = setNews;
  const shown = open === tab;
  const seen = useRef<Set<string>>(undefined);
  useEffect(() => {
    if (shown || !seen.current) seen.current = new Set(rows.map((r) => r.id));
    const known = seen.current;
    const fresh = rows.filter((row) => !known.has(row.id)).length;
    set.current(tab, { count, fresh });
  }, [tab, rows, count, shown]);
}

export function Panel({
  tab,
  children,
}: {
  tab: IncidentTab;
  children: ReactNode;
}) {
  return (
    <div
      hidden={usePanels().tab !== tab}
      className="flex min-w-0 flex-col gap-3 [&[hidden]]:hidden"
    >
      {children}
    </div>
  );
}

/** The switch between the parts, at the end of the bar that sticks. Links: each has an address. */
export function PanelTabs() {
  const { tab, marks, news } = usePanels();
  const pathname = usePathname();
  const params = useSearchParams();
  const nav = useRef<HTMLElement>(null);
  const shown = useRef<IncidentTab>(undefined);
  useLayoutEffect(() => {
    if (shown.current === tab || !nav.current) return;
    const first = shown.current === undefined;
    shown.current = tab;
    // On a phone the row of tabs can be wider than the screen.
    const link = nav.current.querySelector<HTMLElement>("[aria-current]");
    if (link) {
      nav.current.scrollLeft =
        link.offsetLeft - (nav.current.clientWidth - link.offsetWidth) / 2;
    }
    if (first) return;
    // From deep in a long timeline, a short part would show its end or nothing: start at its top.
    const bar = nav.current.closest("[data-bar]");
    const parts = bar?.nextElementSibling;
    if (!bar || !parts) return;
    const hidden =
      bar.getBoundingClientRect().bottom - parts.getBoundingClientRect().top;
    if (hidden > 0) window.scrollBy(0, -hidden - 12);
  }, [tab]);

  return (
    <nav
      ref={nav}
      aria-label="Parts of the incident"
      className="relative -mx-4 flex gap-1 overflow-x-auto px-1.5 [scrollbar-width:none] md:-mx-8 md:px-5.5"
    >
      {(Object.keys(INCIDENT_TABS) as IncidentTab[]).map((name) => {
        const mark = marks[name];
        const { count, fresh = 0 } = news[name] ?? {};
        return (
          <a
            key={name}
            href={pathname + tabSearch(params.toString(), name)}
            aria-current={tab === name ? "page" : undefined}
            onClick={(event) => {
              // A new tab or window is the browser's own business.
              if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              ) {
                return;
              }
              event.preventDefault();
              if (tab === name) return;
              // The address as it is now: the timeline's filters may just have changed it.
              const { search } = window.location;
              window.history.pushState(
                null,
                "",
                window.location.pathname + tabSearch(search, name),
              );
            }}
            className="group flex h-11 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-2.5 text-base font-medium text-muted-foreground transition-colors duration-150 ease-quiet hover:text-foreground focus-visible:-outline-offset-2 aria-[current]:border-foreground aria-[current]:text-foreground"
          >
            {INCIDENT_TABS[name]}
            {count ? (
              <span className="hidden text-sm font-normal text-muted-foreground tabular-nums sm:inline">
                {" "}
                {count}
              </span>
            ) : null}
            {mark ? (
              <Dot
                colour={
                  mark.tone === "destructive" ? "bg-destructive" : "bg-warning"
                }
                says={mark.why}
              />
            ) : fresh > 0 ? (
              <Dot colour="bg-link" says={`, ${fresh} new`} />
            ) : null}
          </a>
        );
      })}
    </nav>
  );
}

function Dot({ colour, says }: { colour: string; says: string }) {
  return (
    <span
      title={says.replace(/^, /, "")}
      className={`size-1.5 shrink-0 rounded-full ${colour}`}
    >
      <span className="sr-only">{says}</span>
    </span>
  );
}
