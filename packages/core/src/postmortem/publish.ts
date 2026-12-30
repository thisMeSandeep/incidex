// Publishing a postmortem (step 8.2): a person says it is finished, and a copy of it becomes part
// of search. The shared document goes on changing; the copy only when someone publishes again.
//
// What is copied is the document as saved, which is some seconds behind what people see. So the
// page sends the text it shows, and only a saved document that reads the same is published:
// nothing typed is missing, and nothing just deleted is in it.
import {
  incidentIdSchema,
  POSTMORTEM_DRAFT_STALE_MS,
  POSTMORTEM_DRAFTS,
  POSTMORTEM_SECTIONS,
  PUBLISHED_POSTMORTEM_MAX,
  publishPostmortemSchema,
  unpublishPostmortemSchema,
} from "@incidex/shared";
import { postmortemBody } from "@incidex/shared/postmortem-markdown";
import * as Y from "yjs";
import { type Actor, assertCan } from "../actor";
import { getDb } from "../db";
import { findDocument } from "../documents/data";
import { queueEmbedding } from "../embeddings/service";
import { Conflict, Forbidden, NotFound } from "../errors";
import { findIncident, lockIncidentStatus } from "../incidents/data";
import { parse } from "../validate";
import * as data from "./data";
import { blocksText } from "./read";

export interface PublishedPostmortem {
  version: number;
  publishedAt: Date;
  publishedByName: string;
  /** Its text as postmortemBody gives it, to compare with what a page shows. */
  body: string;
}

function documentOf(state: Uint8Array | null | undefined): Y.Doc {
  const doc = new Y.Doc();
  if (state) Y.applyUpdate(doc, state);
  return doc;
}

const bodyOf = (doc: Y.Doc) =>
  postmortemBody((field) => doc.getXmlFragment(field));

/** A form sends every line break as "\r\n". */
const unixLines = (text: string) => text.replace(/\r\n?/g, "\n");

/** The published copy, or null. */
export async function publishedPostmortem(
  actor: Actor,
  input: unknown,
): Promise<PublishedPostmortem | null> {
  assertCan(actor, "incidents.read");
  const parsed = incidentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Incident");
  const row = await data.findPublished(
    getDb(),
    actor.workspaceId,
    parsed.data.incidentId,
  );
  if (!row) return null;
  const { state, ...published } = row;
  return { ...published, body: bodyOf(documentOf(state)) };
}

function assertMayPublish(actor: Actor) {
  if (actor.type === "agent") {
    throw new Forbidden(
      "Agents can't publish a postmortem, or take one back. Ask a person.",
    );
  }
  assertCan(actor, "incidents.write");
}

const changedMeanwhile = () =>
  new Conflict(
    "published_changed",
    "Someone else published this postmortem or took it back meanwhile. Look at it again, then decide.",
  );

/**
 * Publishes the postmortem as the person sees it (`body`), over the version they see published.
 * Conflict `not_saved_yet` when the saved document reads differently: a retry a moment later
 * helps, unless others keep typing.
 */
export async function publishPostmortem(actor: Actor, input: unknown) {
  const { incidentId, version, body } = parse(publishPostmortemSchema, input);
  assertMayPublish(actor);
  const { workspaceId } = actor;
  await getDb().transaction(async (tx) => {
    // Locked: it cannot be reopened while this is being published.
    const status = await lockIncidentStatus(tx, workspaceId, incidentId);
    if (!status) throw new NotFound("Incident");
    if (status !== "resolved") {
      throw new Conflict(
        "incident_not_resolved",
        "The incident is not resolved. Resolve it to publish its postmortem.",
      );
    }
    const [incident, document] = [
      await findIncident(tx, workspaceId, incidentId),
      await findDocument(tx, { workspaceId, incidentId, kind: "postmortem" }),
    ];
    if (!incident) throw new NotFound("Incident");
    const doc = documentOf(document?.state);
    if (unixLines(bodyOf(doc)) !== unixLines(body)) {
      throw new Conflict(
        "not_saved_yet",
        "The last changes are still being saved, or someone is typing. Try again in a few seconds.",
      );
    }
    if (isBeingWritten(doc)) {
      throw new Conflict(
        "draft_running",
        "AI is still writing in this postmortem. Publish it when it is done.",
      );
    }
    const text = searchText(doc);
    if (!document?.state || !text) {
      throw new Conflict("empty", "There is nothing to publish yet.");
    }
    if (text.length > PUBLISHED_POSTMORTEM_MAX) {
      throw new Conflict(
        "too_long",
        "This postmortem is too long to publish. Shorten it first.",
      );
    }
    const saved = await data.savePublished(
      tx,
      {
        workspaceId,
        incidentId,
        state: document.state,
        title: incident.title,
        text,
        publishedByUserId: actor.id,
      },
      version,
    );
    if (!saved) throw changedMeanwhile();
  });
  // In the background; never fails the save. Found by its words at once, by its meaning soon.
  await queueEmbedding({ kind: "postmortem", workspaceId, id: incidentId });
}

/** Takes the published copy back: search no longer finds it. The postmortem itself stays. */
export async function unpublishPostmortem(actor: Actor, input: unknown) {
  const { incidentId, version } = parse(unpublishPostmortemSchema, input);
  assertMayPublish(actor);
  const deleted = await data.deletePublished(
    getDb(),
    actor.workspaceId,
    incidentId,
    version,
  );
  if (deleted) return;
  // Already taken back is what was asked for; a newer version was not.
  const now = await data.findPublished(getDb(), actor.workspaceId, incidentId);
  if (now) throw changedMeanwhile();
}

function isBeingWritten(doc: Y.Doc): boolean {
  const drafts = doc.getMap(POSTMORTEM_DRAFTS);
  return POSTMORTEM_SECTIONS.some(({ field }) => {
    const draft = drafts.get(field) as { startedAt?: unknown } | undefined;
    return (
      Date.now() - Number(draft?.startedAt ?? 0) < POSTMORTEM_DRAFT_STALE_MS
    );
  });
}

/** Without the section titles: "impact" is not what every postmortem is about. */
const searchText = (doc: Y.Doc) =>
  POSTMORTEM_SECTIONS.map(({ field }) => blocksText(doc.getXmlFragment(field)))
    .filter(Boolean)
    .join("\n\n")
    .replace(/ \[\[evt:[^\]]*\]\]/g, "")
    // Postgres takes every character but this one.
    .replaceAll("\0", "")
    .trim();
