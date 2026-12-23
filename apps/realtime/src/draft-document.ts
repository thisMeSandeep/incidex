// An AI draft written into a postmortem that people may have open (step 6.4). The job uses
// Hocuspocus's direct connection: the same document in memory as everyone's sockets, without a
// socket. So its edits reach open pages, and are saved, like anybody's.
//
// The structure is the one the editor saves (Tiptap's node names, one Y.XmlText per paragraph,
// marks as text attributes): the editor deletes what it does not know.
import type { DirectConnection, Hocuspocus } from "@hocuspocus/server";
import type { DraftDocument, DraftPiece } from "@incidex/core";
import {
  AI_GENERATED_MARK,
  type DraftFailure,
  EVENT_REF_MARK,
  POSTMORTEM_DRAFTS,
  POSTMORTEM_SECTIONS,
  type PostmortemDraft,
  type PostmortemField,
} from "@incidex/shared";
import * as Y from "yjs";

/** Pieces arriving within this time go out as one update: seven streams, many readers. */
const FLUSH_MS = 50;

type XmlNode = ReturnType<Y.XmlFragment["toArray"]>[number];

/** Text, or something that stands for itself like a rule: not just empty paragraphs. */
function hasContent(node: XmlNode): boolean {
  if (node instanceof Y.XmlText) return node.length > 0;
  if (!(node instanceof Y.XmlElement)) return false;
  return (
    node.nodeName === "horizontalRule" ||
    (node.toArray() as XmlNode[]).some(hasContent)
  );
}

/** Whether nobody has edited or checked any of it: every character still has the mark. */
function untouched(node: XmlNode): boolean {
  if (node instanceof Y.XmlText) {
    return node
      .toDelta()
      .every(
        (part: { attributes?: Record<string, unknown> }) =>
          part.attributes?.[AI_GENERATED_MARK] != null,
      );
  }
  if (!(node instanceof Y.XmlElement)) return false;
  return (
    node.nodeName !== "horizontalRule" &&
    (node.toArray() as XmlNode[]).every(untouched)
  );
}

const isGone = (type: Y.XmlText | Y.XmlElement) => type._item?.deleted ?? false;

/** Where the draft is in one section. */
interface Section {
  queued: DraftPiece[];
  /**
   * Only for a section that had text (step 6.5): its blocks as they were at the start. The new
   * text waits in `queued` and takes their place at the end, so a failure changes nothing.
   */
  replaces?: Map<XmlNode, string>;
  text?: Y.XmlText;
  list?: Y.XmlElement;
}

export async function openDraftDocument(
  instance: Hocuspocus,
  name: string,
): Promise<DraftDocument> {
  return new LiveDraft(await instance.openDirectConnection(name));
}

class LiveDraft implements DraftDocument {
  private readonly sections = new Map<PostmortemField, Section>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly connection: DirectConnection) {}

  async begin(only?: PostmortemField): Promise<PostmortemField[]> {
    await this.connection.transact((document) => {
      const drafts = document.getMap(POSTMORTEM_DRAFTS);
      const set = (field: PostmortemField, draft: PostmortemDraft) =>
        drafts.set(field, draft);
      for (const { field } of POSTMORTEM_SECTIONS) {
        const fragment = document.getXmlFragment(field);
        // Marked as being written, yet no other job runs for this incident: an interrupted
        // draft. One that replaces text wrote nothing yet, so there is nothing to clean up.
        // Read as anything: whoever may write the document can put anything here.
        const draft = drafts.get(field) as
          | { startedAt?: unknown; replaces?: unknown }
          | undefined;
        if (draft?.startedAt != null) {
          if (!draft.replaces) removeUntouched(fragment);
          drafts.delete(field);
        }
        const blocks = fragment.toArray() as XmlNode[];
        const replaces = blocks.some(hasContent);
        if (only ? field !== only : replaces) continue;
        set(field, { startedAt: Date.now(), replaces });
        this.sections.set(field, {
          queued: [],
          ...(replaces && {
            replaces: new Map(blocks.map((node) => [node, node.toString()])),
          }),
        });
      }
    });
    return [...this.sections.keys()];
  }

  write(field: PostmortemField, pieces: DraftPiece[]): void {
    if (pieces.length === 0) return;
    this.sections.get(field)?.queued.push(...pieces);
    this.timer ??= setTimeout(() => {
      this.flush().catch((error) =>
        console.error("Could not write a draft into its document:", error),
      );
    }, FLUSH_MS);
  }

  async finish(field: PostmortemField): Promise<void> {
    await this.flush();
    const section = this.sections.get(field);
    await this.connection.transact((document) => {
      const fragment = document.getXmlFragment(field);
      if (section?.replaces) {
        // A block someone changed since the start is not the text they asked to replace.
        const { replaces } = section;
        remove(fragment, (node) => replaces.get(node) === node.toString());
        for (const piece of section.queued.splice(0)) {
          append(fragment, section, piece);
        }
      }
      // The empty paragraph the editor had before the draft. Not removed at the start: someone
      // may have been typing in it.
      remove(fragment, (node) => !hasContent(node));
      document.getMap(POSTMORTEM_DRAFTS).delete(field);
    });
    this.sections.delete(field);
  }

  async discard(field: PostmortemField, failure?: DraftFailure): Promise<void> {
    const replaces = this.sections.get(field)?.replaces !== undefined;
    this.sections.delete(field);
    await this.connection.transact((document) => {
      if (!replaces) removeUntouched(document.getXmlFragment(field));
      const drafts = document.getMap(POSTMORTEM_DRAFTS);
      const failed: PostmortemDraft | undefined = failure && {
        failed: failure,
        replaces,
      };
      if (failed) drafts.set(field, failed);
      else drafts.delete(field);
    });
  }

  async close(): Promise<void> {
    await this.flush();
    // Saves at once, and unloads the document if nobody has it open.
    await this.connection.disconnect();
  }

  private async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const waiting = [...this.sections].filter(
      ([, s]) => !s.replaces && s.queued.length > 0,
    );
    if (waiting.length === 0) return;
    await this.connection.transact((document) => {
      for (const [field, section] of waiting) {
        const fragment = document.getXmlFragment(field);
        for (const piece of section.queued.splice(0)) {
          append(fragment, section, piece);
        }
      }
    });
  }
}

function append(fragment: Y.XmlFragment, at: Section, piece: DraftPiece) {
  if (piece.type === "block") {
    at.text = startBlock(fragment, at, piece.block);
    return;
  }
  // Someone deleted the paragraph being written: go on in a new one.
  if (!at.text || isGone(at.text)) {
    at.text = startBlock(fragment, at, "paragraph");
  }
  // Attributes given with an insert are the only ones it gets: none carry over from a link.
  at.text.insert(at.text.length, piece.text, {
    [AI_GENERATED_MARK]: {},
    ...(piece.type === "event" && {
      [EVENT_REF_MARK]: { eventId: piece.eventId },
    }),
  });
}

function startBlock(
  fragment: Y.XmlFragment,
  at: Section,
  block: "paragraph" | "bullet",
): Y.XmlText {
  const text = new Y.XmlText();
  const paragraph = new Y.XmlElement("paragraph");
  paragraph.insert(0, [text]);
  if (block === "paragraph") {
    at.list = undefined;
    fragment.push([paragraph]);
    return text;
  }
  const item = new Y.XmlElement("listItem");
  item.insert(0, [paragraph]);
  if (!at.list || isGone(at.list)) {
    at.list = new Y.XmlElement("bulletList");
    fragment.push([at.list]);
  }
  at.list.push([item]);
  return text;
}

function remove(fragment: Y.XmlFragment, which: (node: XmlNode) => boolean) {
  const nodes = fragment.toArray() as XmlNode[];
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (node && which(node)) fragment.delete(i, 1);
  }
}

const removeUntouched = (fragment: Y.XmlFragment) =>
  remove(fragment, (node) => !hasContent(node) || untouched(node));
