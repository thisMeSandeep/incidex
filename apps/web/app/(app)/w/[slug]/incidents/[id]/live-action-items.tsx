"use client";

// What is left to do, kept live (step U.5).
import { byCreatedAt } from "@incidex/shared";
import { useOptimistic, useRef, useTransition } from "react";
import { toast } from "sonner";
import {
  deleteActionItemAction,
  setActionItemDoneAction,
  updateActionItemAction,
} from "@/actions/action-items";
import { sendAction } from "@/lib/send-action";
import { useArrivals } from "@/lib/use-arrivals";
import { Due, useToday } from "../../due";
import {
  ActionItemFields,
  AddActionItemForm,
  type Owner,
} from "./action-item-forms";
import { Card, Nothing } from "./card";
import { EditForm, useEditing } from "./edit-form";
import { ListProblem } from "./live-incident";
import { AddArea, RowTools, useAdding } from "./row-tools";
import { useLiveRows } from "./use-live-rows";

/** An action item as JSON carries it: times as ISO strings, the due day as "2026-12-24". */
export interface ActionItemRow {
  id: string;
  title: string;
  ownerId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  doneAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const readItems = (body: unknown) => (body as { items: ActionItemRow[] }).items;
const HEADING = "action-items-heading";

export function LiveActionItems({
  slug,
  incidentId,
  initial,
  canEdit,
  owners,
}: {
  slug: string;
  incidentId: string;
  initial: ActionItemRow[];
  canEdit: boolean;
  owners: Owner[];
}) {
  const live = useLiveRows({
    entity: "actionItem",
    incidentId,
    url: `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/action-items`,
    read: readItems,
    initial,
    order: byCreatedAt,
  });
  const list = useRef<HTMLUListElement>(null);
  useArrivals(list, live.rows);
  const { form, adding, addButton, close } = useAdding();
  const today = useToday();
  const items = live.rows;
  const done = items.filter((item) => item.doneAt).length;
  const overdue = items.filter(
    (item) => !item.doneAt && item.dueDate && today && item.dueDate < today,
  ).length;

  return (
    <Card
      id={HEADING}
      title="Action items"
      about={
        items.length > 0 && (
          <>
            {done} of {items.length} done
            {overdue > 0 && (
              <span className="text-destructive-foreground">
                , {overdue} overdue
              </span>
            )}
          </>
        )
      }
      action={canEdit && addButton("an action item")}
    >
      <ListProblem live={live} what="the action items" />
      {items.length === 0 ? (
        <Nothing>
          Nothing to do yet. Work that should happen after the fix goes here,
          with an owner and a day.
        </Nothing>
      ) : (
        <ul ref={list}>
          {items.map((item) => (
            <Item
              key={item.id}
              slug={slug}
              item={item}
              canEdit={canEdit}
              owners={owners}
              onDeleted={() => live.remove(item.id)}
            />
          ))}
        </ul>
      )}
      {canEdit && (
        <AddArea form={form} adding={adding}>
          <AddActionItemForm
            slug={slug}
            incidentId={incidentId}
            owners={owners}
            onClose={close}
          />
        </AddArea>
      )}
    </Card>
  );
}

function Item({
  slug,
  item,
  canEdit,
  owners,
  onDeleted,
}: {
  slug: string;
  item: ActionItemRow;
  canEdit: boolean;
  owners: Owner[];
  onDeleted: () => void;
}) {
  const { editing, button, open, close } = useEditing();
  // Checked at once, and back again if it is refused.
  const [done, setDone] = useOptimistic(item.doneAt !== null);
  const [, start] = useTransition();
  if (editing) {
    return (
      <li data-row={item.id} className="border-t p-4">
        <EditForm
          action={updateActionItemAction}
          hidden={{ slug, actionItemId: item.id }}
          values={{
            title: item.title,
            ownerId: item.ownerId ?? "",
            dueDate: item.dueDate ?? "",
          }}
          names={{
            title: "the title",
            ownerId: "the owner",
            dueDate: "the due date",
          }}
          onClose={close}
        >
          {(state, loaded) => (
            <ActionItemFields state={state} owners={owners} defaults={loaded} />
          )}
        </EditForm>
      </li>
    );
  }
  return (
    <li
      data-row={item.id}
      className="flex items-start gap-3 border-t px-4 py-3"
    >
      <input
        type="checkbox"
        aria-label={`Done: ${item.title}`}
        checked={done}
        disabled={!canEdit}
        onChange={(event) => {
          // Says which, never "the other one": a second press cannot undo a teammate's.
          const next = event.target.checked;
          start(async () => {
            setDone(next);
            const { error } = await sendAction(setActionItemDoneAction, {
              slug,
              actionItemId: item.id,
              done: String(next),
            });
            if (error) toast.error(error, { description: item.title });
          });
        }}
        className="mt-0.5 size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-default pointer-coarse:size-5"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p
          className={`text-sm wrap-anywhere ${done ? "text-muted-foreground line-through" : ""}`}
        >
          {item.title}
        </p>
        <p className="flex flex-wrap gap-x-1.5 text-[13px] text-muted-foreground">
          <span className="wrap-anywhere">{item.ownerName ?? "No owner"}</span>
          {item.dueDate && (
            <>
              <span aria-hidden="true">·</span>
              <Due date={item.dueDate} done={done} />
            </>
          )}
        </p>
      </div>
      {canEdit && (
        <RowTools
          about={item.title}
          editButton={button}
          onEdit={open}
          remove={{
            question: `Delete "${item.title}"?`,
            action: deleteActionItemAction,
            fields: { slug, actionItemId: item.id },
            onDone: onDeleted,
            focusId: HEADING,
          }}
        />
      )}
    </li>
  );
}
