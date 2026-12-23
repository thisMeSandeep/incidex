// Agent presence on open incident pages (step 4.6). Agents hold no connection: core keeps, in
// Redis, which agents called about an incident in the last minute (agent-presence in core).
// For every incident someone has open, this keeps that list and sends it to the page:
// - when a page connects (only to that connection);
// - when core says an agent appeared (a hint on the incident's channel, via relay.ts);
// - when the first listed agent's minute is up. Redis is read again then, so an agent that
//   called meanwhile stays; one that did not is dropped, about a minute after its last call.
// Pages get the whole list each time, and only when it changed.
import type {
  afterUnloadDocumentPayload,
  connectedPayload,
  Extension,
  Hocuspocus,
} from "@hocuspocus/server";
import { listActiveAgents } from "@incidex/core";
import {
  type AgentsChanged,
  DOCUMENT_KINDS,
  documentName,
  parseDocumentName,
} from "@incidex/shared";

/** When the list cannot be read (Redis down), the page keeps the last one; try again then. */
const RETRY_MS = 5_000;

interface Watched {
  /** The last list sent, as sent. */
  message?: string;
  timer?: ReturnType<typeof setTimeout>;
  /** Refreshes run one after another, so an older answer never overwrites a newer one. */
  queue: Promise<void>;
}

export class AgentPresence implements Extension {
  private instance?: Hocuspocus;
  private readonly watched = new Map<string, Watched>();
  private failing = false;

  attach(instance: Hocuspocus): void {
    this.instance = instance;
  }

  /** core: an agent appeared on this incident. */
  onHint({ workspaceId, incidentId }: AgentsChanged): void {
    for (const kind of DOCUMENT_KINDS) {
      const name = documentName({ workspaceId, incidentId, kind });
      // Nobody has it open: nothing to send. The list is read when someone opens it.
      if (this.instance?.documents.has(name)) void this.refresh(name);
    }
  }

  /** Messages may have been missed (Redis reconnected): read every open incident's list. */
  refreshAll(): void {
    for (const name of this.instance?.documents.keys() ?? []) {
      void this.refresh(name);
    }
  }

  async connected({ documentName: name, connection }: connectedPayload) {
    const known = this.watched.get(name)?.message;
    if (known === undefined) await this.refresh(name);
    // Sent to this connection too: whether the broadcast above reached it does not matter, a
    // page replaces its list with each message.
    const message = this.watched.get(name)?.message;
    if (message !== undefined) connection.sendStateless(message);
  }

  async afterUnloadDocument({
    documentName: name,
  }: afterUnloadDocumentPayload) {
    this.forget(name);
  }

  stop(): void {
    for (const name of [...this.watched.keys()]) this.forget(name);
  }

  private refresh(name: string): Promise<void> {
    const watched = this.watched.get(name) ?? { queue: Promise.resolve() };
    this.watched.set(name, watched);
    watched.queue = watched.queue.then(() => this.read(name, watched));
    return watched.queue;
  }

  private async read(name: string, watched: Watched): Promise<void> {
    const document = this.instance?.documents.get(name);
    const ref = parseDocumentName(name);
    if (!document || !ref || this.watched.get(name) !== watched) return;
    clearTimeout(watched.timer);
    let agents: Awaited<ReturnType<typeof listActiveAgents>>;
    try {
      agents = await listActiveAgents(ref.workspaceId, ref.incidentId);
    } catch (error) {
      if (!this.failing) {
        this.failing = true;
        console.error(
          "Could not read which agents are active; pages keep their last list:",
          error,
        );
      }
      watched.timer = setTimeout(() => void this.refresh(name), RETRY_MS);
      return;
    }
    this.failing = false;
    // Unloaded while reading: nobody to send to.
    if (this.watched.get(name) !== watched) return;
    const message = JSON.stringify({
      type: "agents",
      agents: agents.map(({ id, name: agentName }) => ({
        id,
        name: agentName,
      })),
    });
    if (message !== watched.message) {
      watched.message = message;
      document.broadcastStateless(message);
    }
    if (agents.length > 0) {
      const next = Math.min(...agents.map((agent) => agent.expiresInMs));
      // A little after: the entry has expired in Redis by then.
      watched.timer = setTimeout(
        () => void this.refresh(name),
        Math.max(0, next) + 50,
      );
    }
  }

  private forget(name: string): void {
    clearTimeout(this.watched.get(name)?.timer);
    this.watched.delete(name);
  }
}
