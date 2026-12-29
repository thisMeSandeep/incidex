import { can, listAuditLog } from "@incidex/core";
import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Avatar } from "@/components/avatar";
import { AgentDrawing, EmptyState } from "@/components/empty-state";
import { KeepFresh } from "@/components/keep-fresh";
import { LocalTime } from "@/components/local-time";
import { ListSkeleton } from "@/components/skeleton";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  auditHref,
  OUTCOME_CONFIG,
  readAuditFilters,
} from "@/lib/audit-filters";
import { requireWorkspace } from "@/lib/session";
import { Filters } from "./audit-filters";

type Props = PageProps<"/w/[slug]/audit">;
type Entry = Awaited<ReturnType<typeof listAuditLog>>["items"][number];

export default function AuditPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<ListSkeleton title="Audit log" />}>
      <AuditLog params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function AuditLog({
  params,
  searchParams,
}: Pick<Props, "params" | "searchParams">) {
  const { slug } = await params;
  const { actor } = await requireWorkspace(slug);
  // core refuses everyone else too; this is so that they read a sentence, not an error page.
  if (!can(actor, "audit.read")) {
    return (
      <main className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">Audit log</h1>
        <p className="text-sm text-muted-foreground">
          Only admins and responders of this workspace can read what its agents
          called.
        </p>
      </main>
    );
  }
  const inUrl = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    const one = [value].flat()[0];
    if (one !== undefined) inUrl.set(key, one);
  }
  const { before, ...filters } = readAuditFilters(inUrl);
  const { items, nextBefore, agents, names } = await listAuditLog(actor, {
    ...filters,
    before,
  });
  const base = `/w/${slug}/audit`;
  const filtered = Object.keys(filters).length > 0;

  return (
    <main className="flex flex-col gap-5">
      {/* Only the newest page changes. */}
      {!before && <KeepFresh />}
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Audit log</h1>
        <p className="text-sm text-pretty text-muted-foreground">
          Every call agents made, also those that failed. Nobody can change or
          delete an entry. Passwords, keys and email addresses are taken out as
          far as they can be recognised.
        </p>
      </header>
      {names.length === 0 ? (
        <EmptyState drawing={<AgentDrawing />} title="No calls yet">
          As soon as an agent connects and reads or writes something, it shows
          up here.
        </EmptyState>
      ) : (
        <>
          <Filters
            base={base}
            filters={filters}
            agents={agents}
            names={names}
          />
          <section
            aria-label="Calls"
            className="min-w-0 overflow-hidden rounded-xl border bg-card"
          >
            {items.length === 0 ? (
              <p role="status" className="p-4 text-sm text-muted-foreground">
                {before
                  ? "No older calls."
                  : filtered
                    ? "No calls match."
                    : "No calls."}
              </p>
            ) : (
              <ul className="divide-y">
                {items.map((entry) => (
                  <Call key={entry.id} slug={slug} entry={entry} />
                ))}
              </ul>
            )}
          </section>
          {(before || nextBefore) && (
            <nav aria-label="Pages" className="flex justify-between gap-3">
              {before ? (
                <Link
                  href={auditHref(base, filters)}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Newest
                </Link>
              ) : (
                <span />
              )}
              {nextBefore && (
                <Link
                  href={auditHref(base, filters, nextBefore)}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Older
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </main>
  );
}

const KINDS = { tool: "", resource: "resource ", prompt: "prompt " };

function Call({ slug, entry }: { slug: string; entry: Entry }) {
  const { label, badge } = OUTCOME_CONFIG[entry.outcome];
  return (
    <li className="text-sm">
      <details className="group">
        <summary className="flex cursor-pointer list-none -outline-offset-2 items-start gap-3 px-4 py-3 transition-colors duration-150 ease-quiet hover:bg-secondary/50 [&::-webkit-details-marker]:hidden">
          <Avatar id={entry.agentId} name={entry.agentName} type="agent" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="wrap-anywhere">
              <span className="font-medium">{entry.agentName}</span>{" "}
              <span className="text-muted-foreground">{KINDS[entry.kind]}</span>
              <code className="font-mono text-[13px]">{entry.name}</code>
            </span>
            <span className="text-[13px] wrap-anywhere text-muted-foreground">
              <LocalTime value={entry.createdAt} />
              {entry.incidentTitle && ` · ${entry.incidentTitle}`}
              {entry.incidentId &&
                !entry.incidentTitle &&
                " · deleted incident"}
            </span>
          </span>
          <Badge variant={badge}>{label}</Badge>
          <ChevronDownIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-quiet group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="flex flex-col gap-3 px-4 pt-3 pb-4 pl-13">
          {entry.error && (
            <div>
              <p className="mb-1 text-[13px] text-muted-foreground">
                What the agent was told
              </p>
              <p className="whitespace-pre-wrap wrap-anywhere text-destructive-foreground">
                {entry.error}
              </p>
            </div>
          )}
          <div>
            <p className="mb-1 text-[13px] text-muted-foreground">
              What it sent
            </p>
            <pre className="max-h-96 overflow-y-auto rounded-md bg-secondary px-3 py-2.5 font-mono text-[13px] whitespace-pre-wrap wrap-anywhere">
              {JSON.stringify(entry.input, null, 2)}
            </pre>
          </div>
          <p className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
            <span>Took {entry.durationMs} ms</span>
            {entry.incidentTitle && (
              <Link
                href={`/w/${slug}/incidents/${entry.incidentId}`}
                className="underline decoration-input underline-offset-2 hover:text-foreground"
              >
                Open incident
              </Link>
            )}
          </p>
        </div>
      </details>
    </li>
  );
}
