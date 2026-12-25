import { type Actor, countOpenIncidents, listIncidents } from "@incidex/core";
import type { IncidentStatus } from "@incidex/shared";
import { Age } from "@/components/age";
import { SeverityBadge, StatusGlyph } from "@/components/incident-look";
import { ago } from "@/lib/duration";
import { STATUS_CONFIG } from "@/lib/incident-config";
import { filtersHref } from "@/lib/incident-filters";

// What is open already, so the same problem is not reported twice. Every link opens a new tab:
// looking at one must not lose what is typed in the form.

const OPEN: IncidentStatus[] = ["investigating", "identified", "mitigated"];
const SHOWN = 5;

const openHref = (slug: string) =>
  filtersHref(`/w/${slug}/incidents`, {
    statuses: OPEN,
    severities: [],
    q: "",
  });

const newTab = { target: "_blank", rel: "noreferrer" };
const NewTabHint = () => <span className="sr-only"> (opens a new tab)</span>;

/** Beside the form on a wide page: the newest open incidents. */
export async function AlreadyOpen({
  slug,
  actor,
}: {
  slug: string;
  actor: Actor;
}) {
  // One more than shown tells whether there are others.
  const { items } = await listIncidents(actor, {
    status: OPEN,
    limit: SHOWN + 1,
  });
  const now = Date.now();
  return (
    <section
      aria-labelledby="already-open"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex flex-col gap-0.5 px-4 py-3 text-sm">
        <h2 id="already-open" className="text-base font-semibold">
          Already open
        </h2>
        <p className="text-muted-foreground">
          {items.length === 0
            ? "Nothing else is open right now."
            : "Is it one of these? Add to it instead."}
        </p>
      </div>
      {items.length > 0 && (
        <ul className="divide-y divide-border border-t">
          {items.slice(0, SHOWN).map((incident) => (
            <li
              key={incident.id}
              className="relative flex flex-col gap-1.5 px-4 py-3 transition-colors duration-150 ease-quiet hover:bg-secondary"
            >
              <a
                href={`/w/${slug}/incidents/${incident.id}`}
                {...newTab}
                className="line-clamp-2 text-sm font-medium wrap-anywhere after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
              >
                {incident.title}
                <NewTabHint />
              </a>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
                <SeverityBadge severity={incident.severity} />
                <span className="flex items-center gap-1.5">
                  <StatusGlyph status={incident.status} />
                  {STATUS_CONFIG[incident.status].label}
                </span>
                <Age
                  value={incident.startedAt}
                  text={ago(incident.startedAt, now)}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {items.length > SHOWN && (
        <a
          href={openHref(slug)}
          {...newTab}
          className="block border-t px-4 py-3 text-[13px] text-muted-foreground transition-colors duration-150 ease-quiet hover:bg-secondary hover:text-foreground focus-visible:-outline-offset-2"
        >
          Show all open incidents
          <NewTabHint />
        </a>
      )}
    </section>
  );
}

/** The same on a narrow page, in one line above the form. */
export async function AlreadyOpenLine({
  slug,
  actor,
}: {
  slug: string;
  actor: Actor;
}) {
  const count = await countOpenIncidents(actor);
  if (count === 0) return null;
  return (
    <p className="text-sm text-muted-foreground @3xl:hidden">
      <a
        href={openHref(slug)}
        {...newTab}
        className="underline decoration-input underline-offset-2 transition-colors duration-150 ease-quiet hover:text-foreground"
      >
        {count === 1
          ? "1 incident is already open"
          : `${count} incidents are already open`}
        <NewTabHint />
      </a>
      . Is it the same problem?
    </p>
  );
}
