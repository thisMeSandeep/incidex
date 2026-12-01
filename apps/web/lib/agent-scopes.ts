import type { AgentTokenScope } from "@incidex/shared";

/** Not in forms.tsx: a server component can't read a value exported by a client file. */
export const SCOPES: Record<AgentTokenScope, { label: string; means: string }> =
  {
    read: {
      label: "Read only",
      means: "sees incidents, can't change anything",
    },
    read_write: {
      label: "Read and write",
      means: "can also open incidents, add to them and change their status",
    },
  };
