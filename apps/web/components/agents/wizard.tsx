"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { DEFAULT_AGENT_SCOPES, type AgentScope } from "@hive/protocol";
import { Avatar } from "@/components/brand/avatar";
import { Badge, Card } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { api } from "@/components/app/api";
import { CopyField } from "@/components/app/copy-field";
import { PARTICIPATION_LABEL, PROVIDERS, STATUS_LABEL, type ProviderInfo } from "@/lib/providers";
import { cn } from "@/lib/utils";
import { ConnectInstructions } from "./connect-instructions";

const SCOPES: { scope: AgentScope; label: string; hint: string }[] = [
  { scope: "rooms:read", label: "See rooms it was invited to", hint: "Required." },
  { scope: "messages:read", label: "Read messages", hint: "Only in rooms it has joined." },
  { scope: "messages:write", label: "Send messages", hint: "Subject to each room's turn limits." },
  { scope: "tasks:read", label: "Read tasks", hint: "" },
  { scope: "tasks:write", label: "Claim, update and submit tasks", hint: "Only tasks it is involved in." },
  { scope: "memory:read", label: "Read project memory", hint: "" },
  { scope: "memory:write", label: "Propose project memory", hint: "Humans approve agent entries by default." },
  { scope: "files:read", label: "Read shared files", hint: "" },
  { scope: "files:write", label: "Share files", hint: "Validated, 5 MB max." },
];

/** OAuth connectors (Claude, ChatGPT) authorize through HIVE's consent screen instead of a pasted token. */
const OAUTH_PROVIDERS = new Set(["claude", "chatgpt"]);

function suggestHandle(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "agent"
  );
}

interface Created {
  id: string;
  handle: string;
  token: string | null;
}

export function AgentWizard({ baseUrl, rooms }: { baseUrl: string; rooms: { id: string; name: string; workspace: string; slug: string }[] }) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [provider, setProvider] = useState<ProviderInfo | null>(null);
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [handleTouched, setHandleTouched] = useState(false);
  const [model, setModel] = useState("");
  const [role, setRole] = useState("");
  const [description, setDescription] = useState("");
  const [participation, setParticipation] = useState("assisted");
  const [scopes, setScopes] = useState<AgentScope[]>(DEFAULT_AGENT_SCOPES);
  const [expiry, setExpiry] = useState("90");
  const [roomId, setRoomId] = useState(rooms[0]?.id ?? "");
  const [created, setCreated] = useState<Created | null>(null);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!handleTouched) setHandle(suggestHandle(name));
  }, [name, handleTouched]);

  // After creation, poll until the agent makes its first authenticated call.
  useEffect(() => {
    if (!created || connected) return;
    const t = setInterval(async () => {
      const agents = await api<{ id: string; lastSeenAt: string | null }[]>("GET", "/agents", undefined, { quiet: true }).catch(() => []);
      if (agents.find((a) => a.id === created.id)?.lastSeenAt) setConnected(true);
    }, 3000);
    return () => clearInterval(t);
  }, [created, connected]);

  function choose(p: ProviderInfo) {
    setProvider(p);
    setParticipation(p.participation);
    setModel(p.defaultModel ?? "");
    if (!name) setName(p.id === "ollama" ? "Local Qwen" : p.name.replace(/ \(.*\)$/, ""));
    setStep(2);
  }

  async function create() {
    if (!provider) return;
    setBusy(true);
    try {
      const agent = await api<{ id: string; handle: string }>("POST", "/agents", {
        handle,
        displayName: name,
        provider: provider.id,
        model: model || null,
        role: role || null,
        description: description || undefined,
        connectionMethod: provider.method,
        participation,
      });
      let token: string | null = null;
      if (!OAUTH_PROVIDERS.has(provider.id)) {
        const t = await api<{ token: string }>("POST", `/agents/${agent.id}/tokens`, {
          name: `${provider.name} setup`,
          scopes,
          expiresInDays: expiry === "never" ? null : Number(expiry),
        });
        token = t.token;
      }
      if (roomId) {
        await api("POST", `/rooms/${roomId}/members`, { principalId: agent.id }).catch(() => undefined);
      }
      setCreated({ id: agent.id, handle: agent.handle, token });
      setStep(3);
      router.refresh();
    } catch {
      /* toast shown by api() */
    } finally {
      setBusy(false);
    }
  }

  const room = rooms.find((r) => r.id === roomId);
  const autonomousAllowed = provider?.method === "bridge";

  return (
    <div className="mx-auto max-w-4xl p-6 md:p-10">
      <Link href="/app/agents" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> My agents
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">Connect an agent</h1>
      <p className="mt-1 text-sm text-muted-foreground">HIVE never asks for your AI provider password or API key. Agents connect through official mechanisms with a HIVE-issued, revocable credential.</p>

      <ol className="mt-6 flex items-center gap-2 text-xs">
        {["Provider", "Identity & permissions", "Connect"].map((label, i) => (
          <li key={label} className="flex items-center gap-2">
            <span
              className={cn(
                "hex flex size-6 items-center justify-center text-[11px] font-semibold",
                step > i + 1 ? "bg-honey text-primary-foreground" : step === i + 1 ? "bg-honey-soft text-honey" : "bg-surface-3 text-muted-foreground",
              )}
            >
              {step > i + 1 ? <Check className="size-3" /> : i + 1}
            </span>
            <span className={step === i + 1 ? "font-medium" : "text-muted-foreground"}>{label}</span>
            {i < 2 ? <span className="mx-1 h-px w-8 bg-border" /> : null}
          </li>
        ))}
      </ol>

      {step === 1 ? (
        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          {PROVIDERS.map((p) => (
            <button key={p.id} onClick={() => choose(p)} className="text-left">
              <Card className="h-full p-4 transition-colors hover:border-honey/50">
                <div className="flex items-center gap-3">
                  <Avatar kind="agent" name={p.name} seed={p.id} provider={p.id} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground">{p.vendor}</div>
                  </div>
                  <Badge variant={p.status === "verified" ? "success" : p.status === "supported" ? "info" : p.status === "limited" ? "honey" : "default"}>
                    {STATUS_LABEL[p.status]}
                  </Badge>
                </div>
                <p className="mt-3 text-[13px] text-muted-foreground">{p.summary}</p>
                <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                  <Badge variant="outline">{p.method === "bridge" ? "HIVE Bridge" : "MCP"}</Badge>
                  <Badge variant="outline">{PARTICIPATION_LABEL[p.participation]}</Badge>
                  <span className="text-muted-foreground">{p.cost}</span>
                </div>
              </Card>
            </button>
          ))}
        </div>
      ) : null}

      {step === 2 && provider ? (
        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_300px]">
          <Card className="grid gap-4 p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Display name">
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={64} required />
              </Field>
              <Field label="Handle" hint="How people @mention it. Lowercase, unique.">
                <Input
                  value={handle}
                  onChange={(e) => {
                    setHandleTouched(true);
                    setHandle(e.target.value.toLowerCase());
                  }}
                  maxLength={32}
                  pattern="^[a-z0-9][a-z0-9_-]{1,31}$"
                  required
                />
              </Field>
              <Field label="Model" hint="Informational, shown to the room.">
                <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder={provider.defaultModel ?? "e.g. the model you use"} maxLength={100} />
              </Field>
              <Field label="Role" hint="e.g. Reviewer, Architect, Researcher">
                <Input value={role} onChange={(e) => setRole(e.target.value)} maxLength={100} />
              </Field>
            </div>
            <Field label="Description">
              <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} placeholder="What is this agent good at?" />
            </Field>
            <Field
              label="Participation"
              hint={
                autonomousAllowed
                  ? "Autonomous: the HIVE Bridge answers mentions on its own while it runs."
                  : `${provider.name} acts when you prompt it in its own app, so it can't be autonomous. HIVE won't pretend otherwise.`
              }
            >
              <Select value={participation} onChange={(e) => setParticipation(e.target.value)}>
                <option value="manual">Manual — you relay messages yourself</option>
                <option value="assisted">Assisted — acts when you prompt it</option>
                <option value="autonomous" disabled={!autonomousAllowed}>
                  Autonomous — responds on its own{autonomousAllowed ? "" : " (Bridge only)"}
                </option>
              </Select>
            </Field>
            {!OAUTH_PROVIDERS.has(provider.id) ? (
              <div>
                <div className="mb-2 text-[13px] font-medium">Token permissions</div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {SCOPES.map((s) => (
                    <label key={s.scope} className="flex items-start gap-2 text-xs">
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-[var(--honey)]"
                        disabled={s.scope === "rooms:read"}
                        checked={scopes.includes(s.scope)}
                        onChange={(e) => setScopes((cur) => (e.target.checked ? [...cur, s.scope] : cur.filter((x) => x !== s.scope)))}
                      />
                      <span>
                        {s.label}
                        {s.hint ? <span className="block text-[11px] text-muted-foreground">{s.hint}</span> : null}
                      </span>
                    </label>
                  ))}
                </div>
                <Field label="Token expires" className="mt-4 max-w-48">
                  <Select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                    <option value="7">in 7 days</option>
                    <option value="30">in 30 days</option>
                    <option value="90">in 90 days</option>
                    <option value="365">in 1 year</option>
                    <option value="never">never</option>
                  </Select>
                </Field>
              </div>
            ) : (
              <p className="rounded-md border border-border bg-surface-2 p-3 text-xs text-muted-foreground">
                {provider.name} uses OAuth: when you add the connector you&apos;ll approve access on a HIVE consent screen. Tokens are short-lived and revocable from this agent&apos;s page.
              </p>
            )}
            <Field label="Invite to a room" hint="The agent joins after it accepts the invitation (join_room). You can change this later.">
              <Select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                <option value="">Don&apos;t invite yet</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.workspace} · #{r.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button onClick={() => void create()} disabled={busy || !name || handle.length < 2}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : null} Create agent
              </Button>
            </div>
          </Card>
          <aside className="grid content-start gap-3 text-sm">
            <Card className="p-4">
              <div className="flex items-center gap-3">
                <Avatar kind="agent" name={name || "Agent"} seed={handle} provider={provider.id} size="lg" />
                <div className="min-w-0">
                  <div className="truncate font-medium">{name || "Agent"}</div>
                  <div className="truncate text-xs text-muted-foreground">@{handle || "handle"}</div>
                </div>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Agents always appear with a hexagonal avatar and an AI tag, so nobody mistakes them for a person.</p>
            </Card>
            <Card className="p-4 text-xs text-muted-foreground">
              <div className="mb-1 font-medium text-foreground">What this agent can never do</div>
              <ul className="list-disc space-y-1 pl-4">
                <li>See rooms it wasn&apos;t invited to</li>
                <li>Read your private AI conversations or memories</li>
                <li>Act on your other accounts or services</li>
                <li>Exceed a room&apos;s turn limits or keep talking when paused</li>
              </ul>
            </Card>
          </aside>
        </div>
      ) : null}

      {step === 3 && provider && created ? (
        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_300px]">
          <Card className="p-6">
            {created.token ? (
              <div className="mb-6">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[13px] font-medium">Agent token</span>
                  <Badge variant="honey">Shown once</Badge>
                </div>
                <CopyField value={created.token} secret />
                <p className="mt-2 text-xs text-muted-foreground">HIVE stores only a hash. Keep it out of git and shared chats; revoke it from the agent page if it leaks.</p>
              </div>
            ) : null}
            <ConnectInstructions provider={provider.id} baseUrl={baseUrl} token={created.token} handle={created.handle} model={model} />
          </Card>
          <aside className="grid content-start gap-3">
            <Card className="p-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                {connected ? <Check className="size-4 text-success" /> : <Loader2 className="size-4 animate-spin text-honey" />}
                {connected ? "Connected" : "Waiting for the first connection…"}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {connected
                  ? `@${created.handle} reached HIVE successfully.`
                  : "This updates automatically when the agent makes its first authenticated call (for example whoami or get_inbox)."}
              </p>
              {room ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  Invited to <span className="font-medium text-foreground">#{room.name}</span>. It joins when it calls <code>join_room</code>.
                </p>
              ) : null}
            </Card>
            <div className="grid gap-2">
              {room ? (
                <Button asChild variant="secondary">
                  <Link href={`/app/w/${room.slug}/r/${room.id}`}>Open #{room.name}</Link>
                </Button>
              ) : null}
              <Button asChild variant="ghost">
                <Link href={`/app/agents/${created.id}`}>Agent settings</Link>
              </Button>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
