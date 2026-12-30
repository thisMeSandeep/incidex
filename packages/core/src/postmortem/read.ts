// The postmortem as text, for readers without an editor (step 6.5: the MCP resource
// postmortem://{id}). Read from the saved document, so it can be a few seconds behind the page.
// Only read: a document rebuilt from text would double the text of everyone who has it open
// (see documents/service.ts).
import {
  EVENT_REF_MARK,
  incidentIdSchema,
  POSTMORTEM_SECTIONS,
  type PostmortemField,
} from "@incidex/shared";
import * as Y from "yjs";
import { type Actor, assertCan } from "../actor";
import { getDb } from "../db";
import { findDocument } from "../documents/data";
import { NotFound } from "../errors";
import { findIncident } from "../incidents/data";
import { listPendingSuggestions } from "../postmortem-suggestions/data";

export interface Postmortem {
  incidentId: string;
  title: string;
  /** It can only be written while the incident is resolved. */
  status: string;
  /** `text` is "" where nothing is written. Links to events read `[[evt:<event id>]]`. */
  sections: { section: PostmortemField; title: string; text: string }[];
  /** Proposed, and not yet accepted or dismissed by a person. */
  pendingSuggestions: {
    section: PostmortemField;
    text: string;
    createdByName: string;
  }[];
}

export async function readPostmortem(
  actor: Actor,
  input: unknown,
): Promise<Postmortem> {
  assertCan(actor, "incidents.read");
  const parsed = incidentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Incident");
  const { incidentId } = parsed.data;
  const { workspaceId } = actor;
  const db = getDb();
  const [incident, document, suggestions] = await Promise.all([
    findIncident(db, workspaceId, incidentId),
    findDocument(db, { workspaceId, incidentId, kind: "postmortem" }),
    listPendingSuggestions(db, workspaceId, incidentId),
  ]);
  if (!incident) throw new NotFound("Incident");
  const doc = new Y.Doc();
  if (document?.state) Y.applyUpdate(doc, document.state);
  return {
    incidentId,
    title: incident.title,
    status: incident.status,
    sections: POSTMORTEM_SECTIONS.map(({ field, title }) => ({
      section: field,
      title,
      text: blocksText(doc.getXmlFragment(field)),
    })),
    pendingSuggestions: suggestions.map(({ section, text, createdByName }) => ({
      section,
      text,
      createdByName,
    })),
  };
}

type XmlNode = ReturnType<Y.XmlFragment["toArray"]>[number];

/** One line per paragraph; what is in a list item starts with "- ". */
export function blocksText(parent: Y.XmlFragment): string {
  return (parent.toArray() as XmlNode[])
    .map(blockText)
    .filter((text) => text.trim())
    .join("\n");
}

function blockText(node: XmlNode): string {
  if (node instanceof Y.XmlText) return inlineText(node);
  if (!(node instanceof Y.XmlElement)) return "";
  if (node.nodeName === "hardBreak") return "\n";
  if (node.nodeName === "listItem") {
    return `- ${blocksText(node).replaceAll("\n", "\n  ")}`;
  }
  const children = node.toArray() as XmlNode[];
  // A paragraph's own parts stay on one line; a list's items get one each.
  return children.some((child) => child instanceof Y.XmlText)
    ? children.map(blockText).join("")
    : blocksText(node);
}

function inlineText(text: Y.XmlText): string {
  return text
    .toDelta()
    .map((part: { insert?: unknown; attributes?: Record<string, unknown> }) => {
      if (typeof part.insert !== "string") return "";
      const link = part.attributes?.[EVENT_REF_MARK] as
        | { eventId?: unknown }
        | undefined;
      return typeof link?.eventId === "string"
        ? `${part.insert} [[evt:${link.eventId}]]`
        : part.insert;
    })
    .join("");
}
