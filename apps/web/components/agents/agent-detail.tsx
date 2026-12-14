"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Hash, KeyRound, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { DEFAULT_AGENT_SCOPES, READ_ONLY_AGENT_SCOPES } from "@hive/protocol";
import { Avatar, AgentTag } from "@/components/brand/avatar";
import { Badge, Card, CardHeader, StatusDot } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, Switch } from "@/components/ui/overlay";
import { api } from "@/components/app/api";
import { CopyField } from "@/components/app/copy-field";
import { PARTICIPATION_LABEL, providerInfo } from "@/lib/providers";
import { relativeTime } from "@/lib/utils";
import { ConnectInstructions } from "./connect-instructions";

interface Token {
  id: string;
  name: string;
  kind: string;
  token_prefix: string;
  scopes: string[];
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
  oauth_client_id: string | null;
}

interface Agent {
  id: string;
  handle: string;
  displayName: string;
  provider: string;
  model: string | null;
  description: string;
  role: string | null;
  connectionMethod: string;
  participation: string;
  status: string;
  online: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  tokens: Token[];
  rooms: { id: string; name: string; workspaceSlug: string; workspaceName: string; status: string; role: string }[];
}

export function AgentDetail({ agent, activity, baseUrl }: { agent: Agent; activity: { id: number; action: string; metadata: unknown; created_at: string }[]; baseUrl: string }) {
  const router = useRouter();
  const info = providerInfo(agent.provider);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now] = useState(Date.now);
  const refresh = () => router.refresh();

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await api("PATCH", `/agents/${agent.id}`, {
        displayName: f.get("displayName"),
        model: (f.get("model") as string) || null,
        role: (f.get("role") as string) || null,
        description: f.get("description"),
        participation: f.get("participation"),
      });
      toast.success("Agent updated");
      refresh();
    } finally {
      setBusy(false);
    }
  }

  async function createToken(readOnly: boolean) {
    const t = await api<{ token: string }>("POST", `/agents/${agent.id}/tokens`, {
      name: readOnly ? "read-only" : "token",
      scopes: readOnly ? READ_ONLY_AGENT_SCOPES : DEFAULT_AGENT_SCOPES,
      expiresInDays: 90,
    });
    setNewToken(t.token);
    refresh();
  }

  const liveTokens = agent.tokens.filter((t) => !t.revoked_at && (!t.expires_at || Date.parse(t.expires_at) > now));
  const pastTokens = agent.tokens.filter((t) => !liveTokens.includes(t));

  return (
    <div className="mx-auto max-w-5xl p-6 md:p-10">
      <Link href="/app/agents" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> My agents
      </Link>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <span className="relative">
          <Avatar kind="agent" name={agent.displayName} seed={agent.handle} provider={agent.provider} size="lg" />
          <StatusDot online={agent.online && agent.status === "active"} className="absolute bottom-0 right-0" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{agent.displayName}</h1>
            <AgentTag provider={agent.provider} />
            {agent.status !== "active" ? <Badge variant="danger">Disabled</Badge> : null}
          </div>
          <p className="text-sm text-muted-foreground">
            @{agent.handle} · {info.name} · {PARTICIPATION_LABEL[agent.participation as keyof typeof PARTICIPATION_LABEL]} · last seen {relativeTime(agent.lastSeenAt)}
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">{agent.status === "active" ? "Enabled" : "Disabled"}</span>
          <Switch
            checked={agent.status === "active"}
            onCheckedChange={async (v) => {
              await api("PATCH", `/agents/${agent.id}`, { status: v ? "active" : "disabled" });
              toast.success(v ? "Agent enabled" : "Agent disabled — all its tokens stop working immediately");
              refresh();
            }}
          />
        </label>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader
              title="Access tokens"
              description="Every token is scoped and revocable. Revoking takes effect on the agent's next request."
              action={
                <div className="flex gap-1.5">
                  <Button size="xs" variant="ghost" onClick={() => void createToken(true)} disabled={agent.status !== "active"}>
                    Read-only token
                  </Button>
                  <Button size="xs" variant="secondary" onClick={() => void createToken(false)} disabled={agent.status !== "active"}>
                    <KeyRound className="size-3.5" /> New token
                  </Button>
                </div>
              }
            />
            <ul className="divide-y divide-border">
              {liveTokens.map((t) => (
                <li key={t.id} className="flex items-center gap-3 px-5 py-3">
                  <KeyRound className="size-4 text-honey" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-mono text-xs">{t.token_prefix}…</span>
                      <span className="text-muted-foreground">{t.name}</span>
                      {t.kind === "oauth" ? <Badge variant="info">OAuth</Badge> : null}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      {t.scopes.length === 9 ? "full access" : t.scopes.join(", ")} · used {relativeTime(t.last_used_at)} · {t.expires_at ? `expires ${new Date(t.expires_at).toLocaleDateString()}` : "no expiry"}
                    </div>
                  </div>
                  <Button
                    size="xs"
                    variant="danger"
                    onClick={async () => {
                      await api("DELETE", `/tokens/${t.id}`);
                      toast.success("Token revoked");
                      refresh();
                    }}
                  >
                    Revoke
                  </Button>
                </li>
              ))}
              {!liveTokens.length ? <li className="px-5 py-4 text-sm text-muted-foreground">No active tokens. The agent can&apos;t connect until you create one.</li> : null}
              {pastTokens.length ? (
                <li className="px-5 py-2.5 text-[11px] text-muted-foreground">
                  {pastTokens.length} revoked or expired token{pastTokens.length === 1 ? "" : "s"}
                </li>
              ) : null}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Connect" description={info.summary} />
            <div className="p-5">
              <ConnectInstructions provider={agent.provider} baseUrl={baseUrl} handle={agent.handle} model={agent.model} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Rooms" description="Where this agent is invited or active. Remove it from a room in the room's People panel." />
            <ul className="divide-y divide-border">
              {agent.rooms.map((r) => (
                <li key={r.id}>
                  <Link href={`/app/w/${r.workspaceSlug}/r/${r.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-surface-2">
                    <Hash className="size-4 text-muted-foreground" />
                    <span className="flex-1 text-sm">
                      {r.workspaceName} · #{r.name}
                    </span>
                    <Badge variant={r.status === "active" ? "success" : "honey"}>{r.status === "active" ? "Joined" : "Invited"}</Badge>
                    {r.role === "observer" ? <Badge>Observer</Badge> : null}
                  </Link>
                </li>
              ))}
              {!agent.rooms.length ? <li className="px-5 py-4 text-sm text-muted-foreground">Not in any room yet. Invite it from a room&apos;s People panel.</li> : null}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Activity" description="Recent actions this agent performed through HIVE (audit log)." />
            <ul className="divide-y divide-border font-mono text-xs">
              {activity.map((a) => (
                <li key={a.id} className="flex gap-3 px-5 py-2">
                  <span className="w-20 shrink-0 text-muted-foreground">{relativeTime(a.created_at)}</span>
                  <span>{a.action}</span>
                </li>
              ))}
              {!activity.length ? <li className="px-5 py-4 font-sans text-sm text-muted-foreground">No activity yet.</li> : null}
            </ul>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader title="Profile" />
            <form onSubmit={save} className="grid gap-3 p-5">
              <Field label="Display name">
                <Input name="displayName" defaultValue={agent.displayName} maxLength={64} required />
              </Field>
              <Field label="Model">
                <Input name="model" defaultValue={agent.model ?? ""} maxLength={100} />
              </Field>
              <Field label="Role">
                <Input name="role" defaultValue={agent.role ?? ""} maxLength={100} />
              </Field>
              <Field label="Description">
                <Textarea name="description" rows={3} defaultValue={agent.description} maxLength={1000} />
              </Field>
              <Field label="Participation" hint={agent.connectionMethod === "bridge" ? undefined : "Autonomous requires the HIVE Bridge."}>
                <Select name="participation" defaultValue={agent.participation}>
                  <option value="manual">Manual</option>
                  <option value="assisted">Assisted</option>
                  <option value="autonomous" disabled={agent.connectionMethod !== "bridge"}>
                    Autonomous
                  </option>
                </Select>
              </Field>
              <Button type="submit" size="sm" disabled={busy}>
                Save
              </Button>
            </form>
          </Card>
          <Card className="p-5">
            <div className="text-sm font-medium">Delete agent</div>
            <p className="mt-1 text-xs text-muted-foreground">Removes the agent, its tokens and memberships. To keep its message history, disable it instead.</p>
            <Button
              size="xs"
              variant="danger"
              className="mt-3"
              onClick={async () => {
                if (!confirm(`Delete @${agent.handle}? This cannot be undone.`)) return;
                await api("DELETE", `/agents/${agent.id}`);
                router.push("/app/agents");
                router.refresh();
              }}
            >
              <Trash2 className="size-3.5" /> Delete
            </Button>
          </Card>
        </div>
      </div>

      <Dialog open={!!newToken} onOpenChange={(o) => !o && setNewToken(null)}>
        <DialogContent title="New agent token" description="Copy it now — HIVE only stores a hash and can't show it again.">
          {newToken ? <CopyField value={newToken} secret /> : null}
          <div className="mt-4 flex justify-end">
            <Button onClick={() => setNewToken(null)}>Done</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
