// Live row updates (step 4.5): core publishes each committed write to Redis; this passes it on
// to the pages that have the incident open, as a Hocuspocus stateless message on the incident's
// notes document (the one connection every incident page keeps open).
//
// Only those pages get it: the document name holds the workspace and incident, and every
// connection on that document passed authorization.ts for it. Viewers get it too (they can read
// the incident). Someone removed meanwhile keeps getting events until the access re-check
// closes their connection, the same window as for the notes themselves.
//
// Agent presence hints (4.6) on the same channels go to agents.ts. Suggestions hints (5.5) are
// passed on like row events.
import type { Hocuspocus } from "@hocuspocus/server";
import {
  type IncidentSubscription,
  subscribeIncidentEvents,
} from "@incidex/core";
import { documentName, RESYNC } from "@incidex/shared";
import type { AgentPresence } from "./agents";

export class Relay {
  private subscription?: IncidentSubscription;
  private stopped = false;

  constructor(private readonly agents: AgentPresence) {}

  /**
   * Resolves once the subscription is in place: events published from then on arrive. With
   * Redis down it waits for Redis; the server meanwhile serves documents as usual.
   */
  async start(instance: Hocuspocus): Promise<void> {
    const subscription = await subscribeIncidentEvents({
      onAgents: (hint) => this.agents.onHint(hint),
      onRow: (event, message) => this.toIncident(instance, event, message),
      // "Fetch the suggestions again" (5.5): no data, the page asks with its own session.
      onSuggestions: (hint, message) =>
        this.toIncident(instance, hint, message),
      // Events may have been lost while Redis was away: every open page refetches.
      onResync: () => {
        const message = JSON.stringify(RESYNC);
        for (const document of instance.documents.values()) {
          document.broadcastStateless(message);
        }
        this.agents.refreshAll();
      },
    });
    if (this.stopped) {
      await subscription.stop();
      return;
    }
    this.subscription = subscription;
  }

  /** To everyone with the incident open, if anyone is. */
  private toIncident(
    instance: Hocuspocus,
    target: { workspaceId: string; incidentId: string },
    message: string,
  ): void {
    const name = documentName({
      workspaceId: target.workspaceId,
      incidentId: target.incidentId,
      kind: "notes",
    });
    // Loaded only while someone has the incident open; nobody open, nothing to send.
    instance.documents.get(name)?.broadcastStateless(message);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await this.subscription?.stop();
  }
}
