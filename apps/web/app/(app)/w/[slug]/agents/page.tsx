import { can, listAgents, listAgentTokens } from "@incidex/core";
import { Suspense } from "react";
import { LocalTime } from "@/components/local-time";
import { ListSkeleton } from "@/components/skeleton";
import { SCOPES } from "@/lib/agent-scopes";
import { mcpUrl } from "@/lib/mcp-url";
import { requireWorkspace } from "@/lib/session";
import { CreateAgentForm, CreateTokenForm, RevokeToken } from "./forms";

type Token = Awaited<ReturnType<typeof listAgentTokens>>[number];

export default function AgentsPage({ params }: PageProps<"/w/[slug]/agents">) {
  return (
    <Suspense fallback={<ListSkeleton title="Agents" />}>
      <Agents params={params} />
    </Suspense>
  );
}

async function Agents({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor, workspace } = await requireWorkspace(slug);
  // core refuses everyone else too; this is so that they read a sentence, not an error page.
  if (!can(actor, "agents.manage")) {
    return (
      <main className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">Agents</h1>
        <p className="text-sm text-muted-foreground">
          Only admins of this workspace manage its agents. Ask one of them for a
          token.
        </p>
      </main>
    );
  }
  const [agents, tokens] = await Promise.all([
    listAgents(actor),
    listAgentTokens(actor),
  ]);

  return (
    <main className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">Agents</h1>
        <p className="text-sm text-muted-foreground">
          Agents connect to <Code>{mcpUrl()}</Code> (MCP over HTTP) with the
          header <Code>Authorization: Bearer &lt;token&gt;</Code>. A token works
          only in {workspace.name}. What an agent may do depends on its token,
          which can't be changed: to give it other access, create another token
          and revoke the old one.
        </p>
      </section>

      {agents.map((agent) => {
        const own = tokens.filter((t) => t.agentId === agent.id);
        const active = own.filter((t) => !t.revokedAt);
        const revoked = own.filter((t) => t.revokedAt);
        return (
          <section
            key={agent.id}
            className="flex flex-col gap-3 rounded-lg border bg-card p-4"
          >
            <h2 className="font-medium">{agent.name}</h2>
            {active.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No token, so it can't connect.
              </p>
            )}
            <ul className="flex flex-col gap-2">
              {active.map((token) => (
                <li
                  key={token.id}
                  className="flex flex-wrap items-center gap-3 text-sm"
                >
                  <TokenLine token={token} />
                  <RevokeToken
                    slug={slug}
                    tokenId={token.id}
                    agentName={agent.name}
                    createdAt={token.createdAt.toISOString()}
                    lastUsedAt={token.lastUsedAt?.toISOString()}
                  />
                </li>
              ))}
            </ul>
            <CreateTokenForm slug={slug} agentId={agent.id} />
            {revoked.length > 0 && (
              <details className="text-sm text-muted-foreground">
                <summary>Revoked tokens ({revoked.length})</summary>
                <ul className="mt-2 flex flex-col gap-1">
                  {revoked.map((token) => (
                    <li key={token.id}>
                      <TokenLine token={token} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        );
      })}

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">Add an agent</h2>
        <CreateAgentForm slug={slug} />
      </section>
    </main>
  );
}

function TokenLine({ token }: { token: Token }) {
  return (
    <span className="min-w-48 flex-1">
      {SCOPES[token.scope].label}
      <span className="block text-muted-foreground">
        Created <LocalTime value={token.createdAt} />,{" "}
        {token.lastUsedAt ? (
          <>
            last used <LocalTime value={token.lastUsedAt} />
          </>
        ) : (
          "never used"
        )}
        {token.revokedAt && (
          <>
            , revoked <LocalTime value={token.revokedAt} />
          </>
        )}
      </span>
    </span>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded bg-secondary px-1 py-0.5 break-all">
      {children}
    </code>
  );
}
