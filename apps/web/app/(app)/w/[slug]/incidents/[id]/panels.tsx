"use client";

// The incident page's parts (step U.5). A wide page shows all of them in two columns; a narrow
// one shows one tab at a time. A hidden part stays mounted: the timeline holds events that are
// not sent yet, and the notes hold a connection.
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

const TABS = {
  summary: "Summary",
  timeline: "Timeline",
  notes: "Notes",
  followUp: "Follow-up",
};
type Tab = keyof typeof TABS;

interface Panels {
  tab: Tab;
  choose: (tab: Tab) => void;
  /** Tabs with something in them that needs this person, and what. */
  marks: Partial<Record<Tab, string>>;
  mark: (tab: Tab, why: string | undefined) => void;
}
const PanelsContext = createContext<Panels | null>(null);

function usePanels(): Panels {
  const panels = useContext(PanelsContext);
  if (!panels) throw new Error("usePanels outside <PanelsProvider>");
  return panels;
}

export function PanelsProvider({ children }: { children: ReactNode }) {
  const [tab, choose] = useState<Tab>("summary");
  const [marks, setMarks] = useState<Panels["marks"]>({});
  const panels = useMemo<Panels>(
    () => ({
      tab,
      choose,
      marks,
      mark: (which, why) =>
        setMarks((current) =>
          current[which] === why ? current : { ...current, [which]: why },
        ),
    }),
    [tab, marks],
  );
  return <PanelsContext value={panels}>{children}</PanelsContext>;
}

/** Puts a dot on a tab, so something that needs the person is not hidden with it. */
export function useTabMark(tab: Tab, why: string | undefined) {
  const { mark } = usePanels();
  useEffect(() => mark(tab, why), [mark, tab, why]);
}

export function Panel({ tab, children }: { tab: Tab; children: ReactNode }) {
  const shown = usePanels().tab === tab;
  return (
    <div className={`min-w-0 ${shown ? "" : "hidden @3xl:block"}`}>
      {children}
    </div>
  );
}

/** The switch between the parts, on a narrow page only. Goes inside the bar that sticks. */
export function PanelTabs() {
  const { tab, choose, marks } = usePanels();
  const group = useRef<HTMLFieldSetElement>(null);
  const shown = useRef(tab);
  // From deep in a long timeline, a short part would show its end or nothing: start at its top.
  useLayoutEffect(() => {
    if (shown.current === tab) return;
    shown.current = tab;
    const bar = group.current?.closest("[data-bar]");
    const parts = bar?.nextElementSibling;
    if (!bar || !parts) return;
    const hidden =
      bar.getBoundingClientRect().bottom - parts.getBoundingClientRect().top;
    if (hidden > 0) window.scrollBy(0, -hidden - 12);
  }, [tab]);
  return (
    <fieldset
      ref={group}
      aria-label="Parts of the incident"
      className="grid grid-cols-4 gap-0.5 rounded-full bg-secondary p-0.5 @3xl:hidden"
    >
      {Object.entries(TABS).map(([name, label]) => (
        <button
          key={name}
          type="button"
          aria-pressed={tab === name}
          onClick={() => choose(name as Tab)}
          className="flex h-8 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-transparent text-[13px] font-medium text-muted-foreground transition-colors duration-150 ease-quiet hover:text-foreground aria-pressed:border-border aria-pressed:bg-card aria-pressed:text-foreground pointer-coarse:h-10"
        >
          <span className="truncate">{label}</span>
          {marks[name as Tab] && (
            <span className="size-1.5 shrink-0 rounded-full bg-warning">
              <span className="sr-only">{marks[name as Tab]}</span>
            </span>
          )}
        </button>
      ))}
    </fieldset>
  );
}
