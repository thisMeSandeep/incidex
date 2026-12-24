import { can, getSolution, NotFound } from "@incidex/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { deleteSolutionAction } from "@/actions/solutions";
import { ActionForm } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { DetailSkeleton } from "@/components/skeleton";
import { Writers } from "@/components/writers";
import { incidentChoices } from "@/lib/incident-choices";
import { requireWorkspace } from "@/lib/session";
import { SolutionForm } from "../solution-form";

export default function SolutionPage({
  params,
}: PageProps<"/w/[slug]/solutions/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <SolutionView params={params} />
    </Suspense>
  );
}

async function SolutionView({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const { actor } = await requireWorkspace(slug);
  // Another workspace's solution, an unknown id or a mangled URL: the same 404.
  const solution = await getSolution(actor, { solutionId: id }).catch(
    (error) => {
      if (error instanceof NotFound) notFound();
      throw error;
    },
  );
  const canEdit = can(actor, "solutions.write");
  const choices = canEdit
    ? await incidentChoices(actor, solution.incidentId ?? undefined)
    : undefined;

  return (
    <main className="flex flex-col gap-6">
      <Link
        href={`/w/${slug}/solutions`}
        className="text-sm text-muted-foreground underline"
      >
        ← Solutions
      </Link>

      <section className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold break-words">{solution.title}</h1>
        <p className="text-sm">
          <Writers row={solution} />
          <span className="text-muted-foreground">
            {" "}
            · recorded <LocalTime value={solution.createdAt} /> · used{" "}
            {solution.usageCount} {solution.usageCount === 1 ? "time" : "times"}
          </span>
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Incident</dt>
          <dd>
            {solution.incidentId ? (
              <Link
                href={`/w/${slug}/incidents/${solution.incidentId}`}
                className="underline"
              >
                {solution.incidentTitle}
              </Link>
            ) : (
              "None"
            )}
          </dd>
          <dt className="text-muted-foreground">Link</dt>
          <dd className="break-all">
            {solution.link ? (
              // Only http(s) can be stored (shared schema and a CHECK). nofollow and noreferrer:
              // the address was written by a person or an agent, not by us.
              <a
                href={solution.link}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="underline"
              >
                {solution.link}
              </a>
            ) : (
              "None"
            )}
          </dd>
          <dt className="text-muted-foreground">Tags</dt>
          <dd>
            {solution.tags.length > 0 ? solution.tags.join(", ") : "None"}
          </dd>
        </dl>
      </section>

      {/* Plain text: whatever a person or agent wrote is shown, never run as HTML. */}
      <TextSection title="Symptoms" text={solution.symptoms} mono />
      <TextSection
        title="Root cause"
        text={solution.rootCause || "Not known."}
      />
      <TextSection title="Fix" text={solution.fix} />

      {canEdit && choices && (
        <>
          <details className="flex flex-col gap-3">
            <summary className="cursor-pointer font-medium">Edit</summary>
            <div className="pt-3">
              {/* Remounts when the solution changes, so the form shows the saved values. */}
              <SolutionForm
                key={solution.updatedAt.toISOString()}
                slug={slug}
                solutionId={solution.id}
                incidents={choices.incidents}
                defaults={{
                  incidentId: solution.incidentId ?? "",
                  title: solution.title,
                  symptoms: solution.symptoms,
                  rootCause: solution.rootCause,
                  fix: solution.fix,
                  link: solution.link,
                  tags: solution.tags.join(", "),
                }}
              />
            </div>
          </details>
          <ActionForm
            action={deleteSolutionAction}
            hidden={{ slug, solutionId: solution.id }}
            label="Delete solution"
            variant="danger"
            confirm={{
              title: "Delete this solution?",
              description: "This cannot be undone.",
              action: "Delete",
            }}
            className="flex flex-col items-start gap-2"
          />
        </>
      )}
    </main>
  );
}

function TextSection({
  title,
  text,
  mono = false,
}: {
  title: string;
  text: string;
  mono?: boolean;
}) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="font-medium">{title}</h2>
      <p
        className={`whitespace-pre-wrap break-words ${mono ? "rounded bg-secondary p-2 font-mono text-xs" : ""}`}
      >
        {text}
      </p>
    </section>
  );
}
