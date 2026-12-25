"use client";

// What people and agents think caused it, kept live (step U.5): an agent's finding, or a
// hypothesis someone confirms, shows without a refresh.
import {
  byCreatedAt,
  type FindingConfidence,
  type FindingKind,
} from "@incidex/shared";
import { useRef } from "react";
import { deleteFindingAction, updateFindingAction } from "@/actions/findings";
import { Avatar } from "@/components/avatar";
import { useArrivals } from "@/lib/use-arrivals";
import { Card, Nothing } from "./card";
import { EditForm, useEditing } from "./edit-form";
import { AddFindingForm, FindingFields, KIND_LABELS } from "./finding-forms";
import { ListProblem } from "./live-incident";
import { AddArea, RowTools, useAdding } from "./row-tools";
import { useLiveRows } from "./use-live-rows";

/** A finding as JSON carries it: dates as ISO strings. */
export interface FindingRow {
  id: string;
  kind: FindingKind;
  statement: string;
  confidence: FindingConfidence;
  evidence: string;
  createdById: string;
  createdByName: string;
  createdByType: "human" | "agent";
  updatedByName: string | null;
  updatedByType: "human" | "agent" | null;
  createdAt: string;
  updatedAt: string;
}

const readFindings = (body: unknown) =>
  (body as { findings: FindingRow[] }).findings;
const HEADING = "findings-heading";

export function LiveFindings({
  slug,
  incidentId,
  initial,
  canEdit,
}: {
  slug: string;
  incidentId: string;
  initial: FindingRow[];
  canEdit: boolean;
}) {
  const live = useLiveRows({
    entity: "finding",
    incidentId,
    url: `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/findings`,
    read: readFindings,
    initial,
    order: byCreatedAt,
  });
  const list = useRef<HTMLUListElement>(null);
  useArrivals(list, live.rows);
  const { form, adding, addButton, close } = useAdding();

  return (
    <Card
      id={HEADING}
      title="Findings"
      about={live.rows.length || undefined}
      action={canEdit && addButton("a finding")}
    >
      <ListProblem live={live} what="the findings" />
      {live.rows.length === 0 ? (
        <Nothing>
          Nothing found yet. A finding is what someone thinks caused this, how
          sure they are, and the evidence.
        </Nothing>
      ) : (
        <ul ref={list}>
          {live.rows.map((finding) => (
            <Finding
              key={finding.id}
              slug={slug}
              finding={finding}
              canEdit={canEdit}
              onDeleted={() => live.remove(finding.id)}
            />
          ))}
        </ul>
      )}
      {canEdit && (
        <AddArea form={form} adding={adding}>
          <AddFindingForm slug={slug} incidentId={incidentId} onClose={close} />
        </AddArea>
      )}
    </Card>
  );
}

function Finding({
  slug,
  finding,
  canEdit,
  onDeleted,
}: {
  slug: string;
  finding: FindingRow;
  canEdit: boolean;
  onDeleted: () => void;
}) {
  const { editing, button, open, close } = useEditing();
  const { kind, statement, confidence, evidence } = finding;
  if (editing) {
    return (
      <li data-row={finding.id} className="border-t p-4">
        <EditForm
          action={updateFindingAction}
          hidden={{ slug, findingId: finding.id }}
          values={{ kind, statement, confidence, evidence }}
          names={{
            kind: "the kind",
            statement: "the statement",
            confidence: "the confidence",
            evidence: "the evidence",
          }}
          changedBy={finding.updatedByName}
          onClose={close}
        >
          {(state, loaded) => <FindingFields state={state} defaults={loaded} />}
        </EditForm>
      </li>
    );
  }
  return (
    <li
      data-row={finding.id}
      className="flex items-start gap-3 border-t px-4 py-3.5"
    >
      <Avatar
        id={finding.createdById}
        name={finding.createdByName}
        type={finding.createdByType}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
        <p className="text-[13px] wrap-anywhere text-muted-foreground">
          <span className="font-medium text-foreground">
            {KIND_LABELS[kind]}
          </span>
          , {confidence} confidence, by {finding.createdByName}
          {finding.createdByType === "agent" && " (agent)"}
          {finding.updatedByName && (
            <>
              , edited by {finding.updatedByName}
              {finding.updatedByType === "agent" && " (agent)"}
            </>
          )}
        </p>
        {/* Plain text: whatever a person or agent wrote is shown, never run as HTML. */}
        <p className="text-sm whitespace-pre-wrap wrap-anywhere">{statement}</p>
        {evidence && (
          <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-background p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-prose">
            {evidence}
          </pre>
        )}
      </div>
      {canEdit && (
        <RowTools
          about={statement}
          editButton={button}
          onEdit={open}
          remove={{
            question: "Delete this finding?",
            action: deleteFindingAction,
            fields: { slug, findingId: finding.id },
            onDone: onDeleted,
            focusId: HEADING,
          }}
        />
      )}
    </li>
  );
}
