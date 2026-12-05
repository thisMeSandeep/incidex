/** "by Claude Code (agent) · edited by Ana": who wrote a row and who changed it last. */
export function Writers({
  row,
}: {
  row: {
    createdByName: string;
    createdByType: "human" | "agent";
    updatedByName: string | null;
    updatedByType: "human" | "agent" | null;
  };
}) {
  const agent = <span className="text-zinc-400"> (agent)</span>;
  return (
    <span className="text-zinc-500">
      by {row.createdByName}
      {row.createdByType === "agent" && agent}
      {row.updatedByName && (
        <>
          {" "}
          · edited by {row.updatedByName}
          {row.updatedByType === "agent" && agent}
        </>
      )}
    </span>
  );
}
