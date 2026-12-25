"use client";

// One solution (step U.8): the fix first, because that is what someone came for. The page has no
// live connection, so it asks now and then whether the solution changed or was deleted; an edit
// form that is open keeps what was typed either way.
import type { getSolution } from "@incidex/core";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeftIcon, PencilIcon } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import {
  deleteSolutionAction,
  updateSolutionAction,
} from "@/actions/solutions";
import { ActionForm } from "@/components/action-form";
import { Card } from "@/components/card";
import { CopyButton } from "@/components/copy-button";
import { EditForm, useEditing } from "@/components/edit-form";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Writers } from "@/components/writers";
import { SolutionFields } from "../solution-form";

type Solution = Awaited<ReturnType<typeof getSolution>>;
/** As JSON carries it: dates as text. */
export type SolutionWire = Omit<Solution, "createdAt" | "updatedAt"> & {
  createdAt: string;
  updatedAt: string;
};

class Gone extends Error {}

const NAMES = {
  incidentId: "the incident",
  title: "the title",
  symptoms: "the symptoms",
  rootCause: "the root cause",
  fix: "the fix",
  link: "the link",
  tags: "the tags",
};

export function SolutionView({
  slug,
  initial,
  canEdit,
}: {
  slug: string;
  initial: SolutionWire;
  canEdit: boolean;
}) {
  const edit = useEditing();
  const { data, error } = useQuery({
    queryKey: ["solution", slug, initial.id],
    queryFn: async ({ signal }): Promise<SolutionWire> => {
      const response = await fetch(`/api/w/${slug}/solutions/${initial.id}`, {
        signal,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 404) throw new Gone();
      if (!response.ok) throw new Error(`solution: ${response.status}`);
      return (await response.json()).solution;
    },
    initialData: initial,
    // More often while someone types over it.
    refetchInterval: edit.editing ? 10_000 : 60_000,
    retry: (count, failure) => !(failure instanceof Gone) && count < 2,
  });
  // Saving brings a new `initial` before the next answer of the GET.
  const solution = initial.updatedAt > data.updatedAt ? initial : data;
  const gone = error instanceof Gone;
  const fix = useRef<HTMLParagraphElement>(null);
  const symptoms = useRef<HTMLParagraphElement>(null);
  const { id, title, incidentId, incidentTitle, usageCount } = solution;

  return (
    <main data-wide className="@container flex flex-col gap-5">
      <Link
        href={`/w/${slug}/solutions`}
        className="-ml-1 flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors duration-150 ease-quiet hover:text-foreground"
      >
        <ChevronLeftIcon aria-hidden="true" className="size-4" />
        Solutions
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1.5">
          <h1 className="text-[22px] leading-tight font-medium tracking-tight wrap-anywhere @xl:text-[28px]">
            {title}
          </h1>
          <p className="text-sm">
            <Writers row={solution} />
          </p>
        </div>
        {canEdit && !edit.editing && !gone && (
          <Button ref={edit.button} variant="outline" onClick={edit.open}>
            <PencilIcon aria-hidden="true" />
            Edit
          </Button>
        )}
      </header>
      {gone && (
        <p
          role="alert"
          className="rounded-md bg-warning-tint px-3 py-2 text-sm text-warning-foreground"
        >
          This solution was deleted, or you can no longer open it.{" "}
          {edit.editing
            ? "Your changes can't be saved, but the text is still here: copy what you want to keep."
            : "This is how it was when you opened it."}
        </p>
      )}
      {error && !gone && (
        <p
          role="status"
          className="rounded-md bg-warning-tint px-3 py-2 text-sm text-warning-foreground"
        >
          Incidex can't be reached, so this may be out of date. It tries again
          by itself.
        </p>
      )}
      <div className="grid items-start gap-3 @3xl:grid-cols-[minmax(0,1fr)_18rem]">
        {edit.editing ? (
          <div className="min-w-0 rounded-xl border bg-card p-5">
            <EditForm
              action={updateSolutionAction}
              hidden={{ slug, solutionId: id }}
              values={{
                incidentId: incidentId ?? "",
                title,
                symptoms: solution.symptoms,
                rootCause: solution.rootCause,
                fix: solution.fix,
                link: solution.link,
                tags: solution.tags.join(", "),
              }}
              names={NAMES}
              changedBy={solution.updatedByName}
              onClose={edit.close}
            >
              {(state, defaults) => (
                <SolutionFields
                  slug={slug}
                  state={state}
                  defaults={defaults}
                  incident={
                    incidentId
                      ? { id: incidentId, title: incidentTitle ?? "" }
                      : undefined
                  }
                />
              )}
            </EditForm>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-3">
            <Card
              title="Fix"
              action={
                <CopyButton text={solution.fix} shown={fix} about="the fix" />
              }
            >
              <Text ref={fix}>{solution.fix}</Text>
            </Card>
            <Card
              title="Symptoms"
              action={
                <CopyButton
                  text={solution.symptoms}
                  shown={symptoms}
                  about="the symptoms"
                  variant="ghost"
                />
              }
            >
              <Text ref={symptoms} mono>
                {solution.symptoms}
              </Text>
            </Card>
            <Card title="Root cause">
              <Text>
                {solution.rootCause || (
                  <span className="text-muted-foreground">
                    Not known, or not written down yet.
                  </span>
                )}
              </Text>
            </Card>
          </div>
        )}
        <Card title="Details">
          <dl className="flex flex-col gap-3.5 border-t px-4 py-4 text-sm">
            <Fact name="Incident">
              {incidentId ? (
                <Link
                  href={`/w/${slug}/incidents/${incidentId}`}
                  className="wrap-anywhere text-link underline underline-offset-2"
                >
                  {incidentTitle}
                </Link>
              ) : (
                "None"
              )}
            </Fact>
            <Fact name="Commit or pull request">
              {solution.link ? (
                // Only http(s) can be stored (shared schema and a CHECK). nofollow and
                // noreferrer: a person or an agent wrote the address, not us.
                <a
                  href={solution.link}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="break-all text-link underline underline-offset-2"
                >
                  {solution.link}
                </a>
              ) : (
                "None"
              )}
            </Fact>
            <Fact name="Tags">
              {solution.tags.length > 0 ? (
                <span className="flex flex-wrap gap-1.5">
                  {solution.tags.map((tag) => (
                    <Link
                      key={tag}
                      href={`/w/${slug}/solutions?tag=${tag}`}
                      className="rounded-full"
                    >
                      <Badge className="transition-colors duration-150 ease-quiet hover:bg-secondary-hover">
                        {tag}
                      </Badge>
                    </Link>
                  ))}
                </span>
              ) : (
                "None"
              )}
            </Fact>
            <Fact name="Used">
              {usageCount === 0
                ? "Not on another incident yet"
                : `On ${usageCount} ${usageCount === 1 ? "incident" : "incidents"}`}
            </Fact>
            <Fact name="Recorded">
              <LocalTime value={new Date(solution.createdAt)} />
            </Fact>
          </dl>
          {canEdit && !gone && !edit.editing && (
            <div className="border-t px-4 py-3">
              <ActionForm
                action={deleteSolutionAction}
                hidden={{ slug, solutionId: id }}
                label="Delete solution"
                variant="danger"
                confirm={{
                  title: "Delete this solution?",
                  description:
                    "It is no longer suggested on similar incidents. This cannot be undone.",
                  action: "Delete",
                }}
                className="flex flex-col items-start gap-2"
              />
            </div>
          )}
        </Card>
      </div>
    </main>
  );
}

/** Plain text: whatever a person or agent wrote is shown, never run as HTML. */
function Text({
  ref,
  mono = false,
  children,
}: {
  ref?: React.Ref<HTMLParagraphElement>;
  mono?: boolean;
  children: React.ReactNode;
}) {
  return (
    <p
      ref={ref}
      className={`border-t px-4 py-3.5 text-sm whitespace-pre-wrap wrap-anywhere ${mono ? "font-mono text-[13px]" : ""}`}
    >
      {children}
    </p>
  );
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[13px] text-muted-foreground">{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}
