import { can, listAgents, listAgentTokens } from "@incidex/core";
import { Suspense } from "react";
import { Age } from "@/components/age";
import { Avatar } from "@/components/avatar";
import { Card } from "@/components/card";
import { AgentDrawing, EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/skeleton";
import { Badge } from "@/components/ui/badge";
import { SCOPES } from "@/lib/agent-scopes";
import { TOKEN_PLACEHOLDER } from "@/lib/agent-setup";
import { ago } from "@/lib/duration";
import { mcpUrl } from "@/lib/mcp-url";
import { requireWorkspace } from "@/lib/session";
import { AddAgent } from "./add-agent";
import { CreateToken } from "./create-token";
import { RevokeToken } from "./revoke-token";
import { SetupText } from "./setup-text";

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
          Only admins and responders of this workspace manage its agents. Ask
          one of them for a token.
        </p>
      </main>
    );
  }
  const [agents, tokens] = await Promise.all([
    listAgents(actor),
    listAgentTokens(actor),
  ]);
  const now = Date.now();
  const url = mcpUrl();

  return (
    <main className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <div className="flex min-h-9 items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold">Agents</h1>
          {agents.length > 0 && <AddAgent slug={slug} />}
        </div>
        <p className="text-sm text-pretty text-muted-foreground">
          Coding agents that work on the incidents of {workspace.name}. Each
          connects with a token, which decides what it may do.
        </p>
      </header>

      {agents.length === 0 ? (
        <EmptyState
          drawing={<AgentDrawing />}
          title="No agents yet"
          action={<AddAgent slug={slug} />}
        >
          Add one, give it a token, and it can read incidents and write down
          what it finds.
        </EmptyState>
      ) : (
        agents.map((agent) => {
          const own = tokens.filter((token) => token.agentId === agent.id);
          const active = own.filter((token) => !token.revokedAt);
          const revoked = own.filter((token) => token.revokedAt);
          const used = own
            .map((token) => token.lastUsedAt)
            .filter((at) => at !== null)
            .sort((a, b) => b.getTime() - a.getTime())[0];
          return (
            <section
              key={agent.id}
              aria-labelledby={`agent-${agent.id}`}
              className="min-w-0 rounded-xl border bg-card"
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
                <div className="flex min-w-0 flex-[1_1_16rem] items-center gap-3">
                  <Avatar id={agent.id} name={agent.name} type="agent" />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h2
                        id={`agent-${agent.id}`}
                        className="min-w-0 font-semibold wrap-anywhere"
                      >
                        {agent.name}
                      </h2>
                      {active.length > 0 ? (
                        <Badge variant="success">Can connect</Badge>
                      ) : (
                        <Badge variant="warning">Can't connect: no token</Badge>
                      )}
                    </div>
                    <p className="text-[13px] text-muted-foreground">
                      {used ? (
                        <>
                          Last used <Age value={used} text={ago(used, now)} />
                        </>
                      ) : (
                        "Never used"
                      )}
                    </p>
                  </div>
                </div>
                <CreateToken
                  slug={slug}
                  agentId={agent.id}
                  agentName={agent.name}
                  url={url}
                />
              </div>
              {active.length > 0 && (
                <ul aria-label={`Tokens of ${agent.name}`}>
                  {active.map((token) => (
                    <li
                      key={token.id}
                      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-3 text-sm"
                    >
                      <TokenLine token={token} now={now} />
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
              )}
              {revoked.length > 0 && (
                <details className="border-t px-4 py-3 text-[13px] text-muted-foreground">
                  <summary className="w-fit cursor-pointer">
                    Revoked tokens ({revoked.length})
                  </summary>
                  <ul className="mt-2 flex flex-col gap-2">
                    {revoked.map((token) => (
                      <li key={token.id}>
                        <TokenLine token={token} now={now} />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          );
        })
      )}

      <Card title="How an agent connects">
        <div className="border-t px-4 py-4">
          <SetupText url={url} token={TOKEN_PLACEHOLDER} />
          <p className="mt-3 text-[13px] text-pretty text-muted-foreground">
            Put a token in place of {TOKEN_PLACEHOLDER}. When you create one,
            the same text comes with the token in it.
          </p>
        </div>
      </Card>
    </main>
  );
}

function TokenLine({ token, now }: { token: Token; now: number }) {
  const { createdAt, lastUsedAt, revokedAt } = token;
  return (
    <div className="min-w-0 flex-[1_1_16rem]">
      <p>{SCOPES[token.scope].label}</p>
      <p className="text-[13px] text-muted-foreground">
        Created <Age value={createdAt} text={ago(createdAt, now)} /> ·{" "}
        {lastUsedAt ? (
          <>
            last used <Age value={lastUsedAt} text={ago(lastUsedAt, now)} />
          </>
        ) : (
          "never used"
        )}
        {revokedAt && (
          <>
            {" "}
            · revoked <Age value={revokedAt} text={ago(revokedAt, now)} />
          </>
        )}
      </p>
    </div>
  );
}
