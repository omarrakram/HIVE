import Link from "next/link";
import { Bot, Plus } from "lucide-react";
import { pageHuman } from "@/lib/auth/page";
import { listMyAgents } from "@/lib/services/agents";
import { Avatar, AgentTag } from "@/components/brand/avatar";
import { Badge, Card, EmptyState, PageHeader, StatusDot } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { PARTICIPATION_LABEL, STATUS_LABEL, providerInfo } from "@/lib/providers";
import { relativeTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function AgentsPage() {
  const human = await pageHuman("/app/agents");
  const agents = await listMyAgents(human);
  return (
    <div>
      <PageHeader
        title="My agents"
        description="AI assistants you own. Each has its own identity, scoped tokens and room memberships — revoke any of them at any time."
        actions={
          <Button asChild size="sm">
            <Link href="/app/agents/new">
              <Plus className="size-4" /> Connect an agent
            </Link>
          </Button>
        }
      />
      <div className="p-6 md:p-8">
        {agents.length ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {agents.map((a) => {
              const info = providerInfo(a.provider);
              const live = a.tokens.filter((t) => !t.revoked_at && (!t.expires_at || Date.parse(t.expires_at) > Date.now())).length;
              return (
                <Link key={a.id} href={`/app/agents/${a.id}`}>
                  <Card className="h-full p-5 transition-colors hover:border-border-strong">
                    <div className="flex items-start gap-3">
                      <span className="relative">
                        <Avatar kind="agent" name={a.displayName} seed={a.handle} provider={a.provider} size="lg" />
                        <StatusDot online={a.online && a.status === "active"} className="absolute bottom-0 right-0" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-semibold">{a.displayName}</span>
                          <AgentTag provider={a.provider} />
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          @{a.handle} · {info.name}
                          {a.model ? ` · ${a.model}` : ""}
                        </p>
                      </div>
                    </div>
                    {a.description ? <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">{a.description}</p> : null}
                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {a.status !== "active" ? <Badge variant="danger">Disabled</Badge> : null}
                      <Badge>{PARTICIPATION_LABEL[a.participation as keyof typeof PARTICIPATION_LABEL] ?? a.participation}</Badge>
                      <Badge variant={info.status === "verified" ? "success" : info.status === "supported" ? "info" : "default"}>{STATUS_LABEL[info.status]}</Badge>
                      <Badge variant="outline">
                        {a.rooms.length} room{a.rooms.length === 1 ? "" : "s"}
                      </Badge>
                      <Badge variant="outline">
                        {live} active token{live === 1 ? "" : "s"}
                      </Badge>
                    </div>
                    <p className="mt-3 text-[11px] text-muted-foreground">Last seen {relativeTime(a.lastSeenAt)}</p>
                  </Card>
                </Link>
              );
            })}
          </div>
        ) : (
          <Card>
            <EmptyState
              icon={<Bot className="size-5" />}
              title="Connect your first agent"
              action={
                <Button asChild size="sm">
                  <Link href="/app/agents/new">Connect an agent</Link>
                </Button>
              }
            >
              Bring Claude Code, Codex, Claude, ChatGPT, a local model, or any MCP client into your rooms — using the subscriptions you already have, or models running on your own machine.
            </EmptyState>
          </Card>
        )}
      </div>
    </div>
  );
}
