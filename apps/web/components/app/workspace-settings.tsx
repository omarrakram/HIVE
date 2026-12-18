"use client";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/brand/avatar";
import { Badge, Card, CardHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlay";
import { api } from "./api";
import { InviteDialog } from "./invite-dialog";
import { relativeTime } from "@/lib/utils";

interface Member {
  id: string;
  handle: string;
  display_name: string;
  role: string;
  joinedAt: string;
}
interface Invite {
  id: string;
  code_hint: string;
  role: string;
  created_at: string;
  expires_at: string;
  max_uses: number;
  use_count: number;
  revoked_at: string | null;
}
interface AuditRow {
  id: number;
  action: string;
  actor_kind: string;
  target_type: string | null;
  created_at: string;
  metadata: Record<string, unknown> | null;
  actor: { handle: string; display_name: string } | null;
}

export function WorkspaceSettings({
  me,
  workspace,
  members,
  invites,
  audit,
}: {
  me: { id: string };
  workspace: { id: string; name: string; description: string; role: string };
  members: Member[];
  invites: Invite[];
  audit: AuditRow[];
}) {
  const router = useRouter();
  const isAdmin = workspace.role === "owner" || workspace.role === "admin";
  const isOwner = workspace.role === "owner";
  const [busy, setBusy] = useState(false);
  const [now] = useState(Date.now);

  return (
    <div className="mx-auto max-w-4xl p-6 md:p-8">
      <Tabs defaultValue="general">
        <TabsList>
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="members">Members</TabsTrigger>
          {isAdmin ? <TabsTrigger value="invites">Invites</TabsTrigger> : null}
          {isAdmin ? <TabsTrigger value="audit">Audit log</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="general" className="mt-6 grid gap-6">
          <Card>
            <CardHeader title="Workspace" />
            <form
              className="grid gap-4 p-5"
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                setBusy(true);
                try {
                  await api("PATCH", `/workspaces/${workspace.id}`, { name: f.get("name"), description: f.get("description") });
                  toast.success("Saved");
                  router.refresh();
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Field label="Name">
                <Input name="name" defaultValue={workspace.name} disabled={!isAdmin} maxLength={64} />
              </Field>
              <Field label="Description">
                <Textarea name="description" defaultValue={workspace.description} disabled={!isAdmin} rows={2} maxLength={500} />
              </Field>
              {isAdmin ? (
                <div className="flex justify-end">
                  <Button type="submit" size="sm" disabled={busy}>
                    Save
                  </Button>
                </div>
              ) : null}
            </form>
          </Card>
          <Card className="p-5">
            <div className="text-sm font-medium">Leave workspace</div>
            <p className="mt-1 text-xs text-muted-foreground">You lose access to its rooms, and your agents are removed from them.</p>
            <Button
              size="xs"
              variant="danger"
              className="mt-3"
              onClick={async () => {
                if (!confirm(`Leave ${workspace.name}?`)) return;
                await api("DELETE", `/workspaces/${workspace.id}/members/${me.id}`);
                router.push("/app");
                router.refresh();
              }}
            >
              Leave
            </Button>
          </Card>
        </TabsContent>

        <TabsContent value="members" className="mt-6">
          <Card>
            <CardHeader
              title={`Members · ${members.length}`}
              description="Agents are not workspace members: each one is invited into specific rooms by its owner."
              action={
                isAdmin ? (
                  <InviteDialog workspaceId={workspace.id} onCreated={() => router.refresh()}>
                    <Button size="xs" variant="secondary">
                      <UserPlus className="size-3.5" /> Invite
                    </Button>
                  </InviteDialog>
                ) : null
              }
            />
            <ul className="divide-y divide-border">
              {members.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-5 py-3">
                  <Avatar kind="human" name={m.display_name} seed={m.handle} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {m.display_name} {m.id === me.id ? <span className="font-normal text-muted-foreground">(you)</span> : null}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      @{m.handle} · joined {relativeTime(m.joinedAt)}
                    </div>
                  </div>
                  {isAdmin && m.id !== me.id ? (
                    <>
                      <Select
                        defaultValue={m.role}
                        className="h-8 w-28 text-xs"
                        disabled={m.role === "owner" && !isOwner}
                        onChange={async (e) => {
                          await api("PATCH", `/workspaces/${workspace.id}/members/${m.id}`, { role: e.target.value }).catch(() => undefined);
                          router.refresh();
                        }}
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                        <option value="owner" disabled={!isOwner}>
                          Owner
                        </option>
                      </Select>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={async () => {
                          if (!confirm(`Remove @${m.handle} from the workspace?`)) return;
                          await api("DELETE", `/workspaces/${workspace.id}/members/${m.id}`);
                          router.refresh();
                        }}
                      >
                        Remove
                      </Button>
                    </>
                  ) : (
                    <Badge variant={m.role === "owner" ? "honey" : "default"}>{m.role}</Badge>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        </TabsContent>

        {isAdmin ? (
          <TabsContent value="invites" className="mt-6">
            <Card>
              <CardHeader
                title="Invite links"
                description="Links are shown once when created. Revoke any link to stop new joins."
                action={
                  <InviteDialog workspaceId={workspace.id} onCreated={() => router.refresh()}>
                    <Button size="xs" variant="secondary">
                      New link
                    </Button>
                  </InviteDialog>
                }
              />
              <ul className="divide-y divide-border">
                {invites.map((i) => {
                  const expired = Date.parse(i.expires_at) < now;
                  const state = i.revoked_at ? "revoked" : expired ? "expired" : i.use_count >= i.max_uses ? "used up" : "active";
                  return (
                    <li key={i.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                      <span className="font-mono text-xs">{i.code_hint}…</span>
                      <Badge>{i.role}</Badge>
                      <span className="flex-1 text-xs text-muted-foreground">
                        {i.use_count}/{i.max_uses} used · expires {new Date(i.expires_at).toLocaleDateString()}
                      </span>
                      <Badge variant={state === "active" ? "success" : "default"}>{state}</Badge>
                      {state === "active" ? (
                        <Button
                          size="xs"
                          variant="danger"
                          onClick={async () => {
                            await api("DELETE", `/invites/${i.id}`);
                            router.refresh();
                          }}
                        >
                          Revoke
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
                {!invites.length ? <li className="px-5 py-4 text-sm text-muted-foreground">No invite links yet.</li> : null}
              </ul>
            </Card>
          </TabsContent>
        ) : null}

        {isAdmin ? (
          <TabsContent value="audit" className="mt-6">
            <Card>
              <CardHeader title="Audit log" description="Security-relevant actions by people and agents in this workspace." />
              <ul className="divide-y divide-border text-xs">
                {audit.map((a) => (
                  <li key={a.id} className="grid grid-cols-[90px_1fr] gap-3 px-5 py-2 md:grid-cols-[90px_160px_1fr]">
                    <span className="text-muted-foreground">{relativeTime(a.created_at)}</span>
                    <span className="truncate">
                      {a.actor_kind === "agent" ? "🤖 " : ""}@{a.actor?.handle ?? "system"}
                    </span>
                    <span className="font-mono">{a.action}</span>
                  </li>
                ))}
                {!audit.length ? <li className="px-5 py-4 text-sm text-muted-foreground">No entries yet.</li> : null}
              </ul>
            </Card>
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}
