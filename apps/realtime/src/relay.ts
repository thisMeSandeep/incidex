// Live row updates (step 4.5): core publishes each committed write to Redis; this passes it on
// to the pages that have the incident open, as a Hocuspocus stateless message on the incident's
// notes document (the one connection every incident page keeps open).
//
// Only those pages get it: the document name holds the workspace and incident, and every
// connection on that document passed authorization.ts for it. Viewers get it too (they can read
// the incident). Someone removed meanwhile keeps getting events until the access re-check
// closes their connection, the same window as for the notes themselves.
import type { Hocuspocus } from "@hocuspocus/server";
import { type RowEventSubscription, subscribeRowEvents } from "@incidex/core";
import { documentName, RESYNC } from "@incidex/shared";

export class Relay {
  private subscription?: RowEventSubscription;
  private stopped = false;

  /**
   * Resolves once the subscription is in place: events published from then on arrive. With
   * Redis down it waits for Redis; the server meanwhile serves documents as usual.
   */
  async start(instance: Hocuspocus): Promise<void> {
    const subscription = await subscribeRowEvents({
      onEvent: (event, message) => {
        const name = documentName({
          workspaceId: event.workspaceId,
          incidentId: event.incidentId,
          kind: "notes",
        });
        // Loaded only while someone has the incident open; nobody open, nothing to send.
        instance.documents.get(name)?.broadcastStateless(message);
      },
      // Events may have been lost while Redis was away: every open page refetches.
      onResync: () => {
        const message = JSON.stringify(RESYNC);
        for (const document of instance.documents.values()) {
          document.broadcastStateless(message);
        }
      },
    });
    if (this.stopped) {
      await subscription.stop();
      return;
    }
    this.subscription = subscription;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await this.subscription?.stop();
  }
}
