"use client";

// What people and agents think caused it, kept live (step U.5): an agent's finding, or a
// hypothesis someone confirms, shows without a refresh.
import {
  byCreatedAt,
  FINDING_KINDS,
  type FindingConfidence,
  type FindingKind,
} from "@incidex/shared";
import { useRef } from "react";
import { deleteFindingAction, updateFindingAction } from "@/actions/findings";
import { Avatar } from "@/components/avatar";
import { Card, NoMatch, Nothing } from "@/components/card";
import { Chip, ChipGroup } from "@/components/chip";
import { EditForm, useRowEditing } from "@/components/edit-form";
import { Highlight } from "@/components/highlight";
import { LongText } from "@/components/long-text";
import { SearchField } from "@/components/search-field";
import { Badge } from "@/components/ui/badge";
import {
  ALL_FINDINGS,
  type FindingsView,
  inFindingsView,
  KIND_LABELS,
  readFindingsView,
  writeFindingsView,
} from "@/lib/findings-view";
import { toggled } from "@/lib/matches";
import { useAddressState } from "@/lib/use-address-state";
import { useArrivals } from "@/lib/use-arrivals";
import { AddFinding, FindingFields } from "./finding-forms";
import { ListProblem } from "./live-incident";
import { useTabRows } from "./panels";
import { RowTools } from "./row-tools";
import { useLiveRows } from "./use-live-rows";
import { usePages, useStaying } from "./use-pages";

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
/** With this many there is something to search. */
const SEARCHABLE = 6;
const PAGE_ROWS = 10;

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
  useTabRows("findings", live.rows, live.rows.length);
  const [view, change] = useAddressState(readFindingsView, writeFindingsView);
  const staying = useStaying();
  const narrowed = view.q.trim() !== "" || view.kinds.length > 0;
  // Newest first: one that was just added, or arrives, is where people look.
  const shown = live.rows
    .filter((row) => staying.has(row.id) || inFindingsView(row, view))
    .reverse();
  const pages = usePages(shown, {
    list: "findings",
    what: "findings",
    usual: PAGE_ROWS,
    editing: staying.editing,
    headingId: HEADING,
  });
  const changeView = (next: Partial<FindingsView>) => {
    staying.forget();
    pages.toFirst();
    change(next);
  };

  return (
    <Card
      id={HEADING}
      title="Findings"
      about={
        narrowed
          ? `${shown.length} of ${live.rows.length}`
          : live.rows.length || undefined
      }
      action={
        canEdit && (
          <AddFinding
            slug={slug}
            incidentId={incidentId}
            onAdded={(id) => {
              if (!id) return;
              staying.keep(id);
              pages.reveal(id);
            }}
          />
        )
      }
    >
      <ListProblem live={live} what="the findings" />
      {(live.rows.length >= SEARCHABLE || narrowed) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t px-4 py-3">
          <div className="flex min-w-56 flex-1">
            <SearchField
              label="Search the findings by text, evidence or name"
              placeholder="Search text, evidence or name"
              value={view.q}
              onChange={(q) => changeView({ q })}
            />
          </div>
          <ChipGroup label="Kind">
            {FINDING_KINDS.map((kind) => (
              <Chip
                key={kind}
                pressed={view.kinds.includes(kind)}
                onClick={() => changeView({ kinds: toggled(view.kinds, kind) })}
              >
                {KIND_LABELS[kind]}
              </Chip>
            ))}
          </ChipGroup>
        </div>
      )}
      {live.rows.length === 0 ? (
        <Nothing>
          Nothing found yet. A finding is what someone thinks caused this, how
          sure they are, and the evidence.
        </Nothing>
      ) : shown.length === 0 ? (
        <NoMatch what="findings" onClear={() => changeView(ALL_FINDINGS)} />
      ) : (
        <ul ref={list}>
          {pages.items.map((finding) => (
            <Finding
              key={finding.id}
              slug={slug}
              finding={finding}
              search={view.q}
              canEdit={canEdit}
              onEditing={staying.onEditing}
              onDeleted={() => live.remove(finding.id)}
            />
          ))}
        </ul>
      )}
      {pages.pager}
    </Card>
  );
}

function Finding({
  slug,
  finding,
  search,
  canEdit,
  onEditing,
  onDeleted,
}: {
  slug: string;
  finding: FindingRow;
  search: string;
  canEdit: boolean;
  onEditing: (id: string, open: boolean) => void;
  onDeleted: () => void;
}) {
  const { editing, button, open, close } = useRowEditing(finding.id, onEditing);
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
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
          <Badge variant={kind === "root_cause" ? "success" : "default"}>
            {KIND_LABELS[kind]}
          </Badge>
          <p className="min-w-0 wrap-anywhere">
            {confidence} confidence, by{" "}
            <Highlight text={finding.createdByName} search={search} />
            {finding.createdByType === "agent" && " (agent)"}
            {finding.updatedByName && (
              <>
                , edited by{" "}
                <Highlight text={finding.updatedByName} search={search} />
                {finding.updatedByType === "agent" && " (agent)"}
              </>
            )}
          </p>
        </div>
        <LongText
          text={statement}
          search={search}
          lines={3}
          className="text-sm"
        />
        {evidence && (
          <div className="mt-1 rounded-lg bg-background px-3 py-2">
            <p className="text-xs text-muted-foreground">Evidence</p>
            <LongText
              text={evidence}
              search={search}
              className="font-mono text-xs leading-5 text-prose"
            />
          </div>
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
