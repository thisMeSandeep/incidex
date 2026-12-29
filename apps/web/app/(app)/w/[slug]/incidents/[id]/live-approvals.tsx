"use client";

// What an agent asks a person to decide on this incident (step 7.1), live: it shows up while the
// page is open, and goes away when anyone decides or the incident is resolved by hand.
import { ApprovalRequest, type ApprovalRow } from "../../approval-request";
import { ListProblem, useIncident } from "./live-incident";
import { useLiveRows } from "./use-live-rows";

const read = (body: unknown) =>
  (body as { approvals: ApprovalRow[] }).approvals;
const order = (a: ApprovalRow, b: ApprovalRow) =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt);

export function LiveApprovals({
  slug,
  incidentId,
  initial,
  canDecide,
}: {
  slug: string;
  incidentId: string;
  initial: ApprovalRow[];
  canDecide: boolean;
}) {
  const { gone } = useIncident();
  const live = useLiveRows({
    entity: "approval",
    incidentId,
    url: `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/approvals`,
    read,
    initial,
    order,
  });
  const shown = gone ? [] : live.rows;
  return (
    <div role="status" className="flex flex-col gap-3 not-empty:mt-4">
      <ListProblem live={live} what="the agents' requests" />
      {shown.map((approval) => (
        <ApprovalRequest
          key={approval.id}
          slug={slug}
          approval={approval}
          canDecide={canDecide}
          onDecided={live.remove}
          onStale={live.refetch}
        />
      ))}
    </div>
  );
}
