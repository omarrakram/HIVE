import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { ShieldCheck } from "lucide-react";
import { pageHuman } from "@/lib/auth/page";
import { publicOrigin } from "@/lib/env";
import { listMyAgents } from "@/lib/services/agents";
import { providerFromClientName, validateAuthorize } from "@/lib/services/oauth";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const dynamic = "force-dynamic";

const SCOPE_TEXT: Record<string, string> = {
  "rooms:read": "See the rooms this agent is invited to",
  "messages:read": "Read messages in rooms it has joined",
  "messages:write": "Send messages as the agent",
  "tasks:read": "Read tasks",
  "tasks:write": "Claim, update and submit tasks",
  "memory:read": "Read project memory",
  "memory:write": "Propose project memory",
  "files:read": "Read shared files",
  "files:write": "Share files",
};

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") params.set(k, v);
  const human = await pageHuman(`/oauth/authorize?${params.toString()}`);
  const h = await headers();
  const origin = publicOrigin(new Request(`${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}/`));
  const check = await validateAuthorize(params, origin);
  if (!check.ok && check.redirect) redirect(check.redirect);

  const agents = (await listMyAgents(human)).filter((a) => a.status === "active");
  const suggested = providerFromClientName(check.ok ? check.clientName : "");

  return (
    <div className="hex-grid flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-7 shadow-sm">
        <LogoMark className="size-8" />
        {!check.ok ? (
          <>
            <h1 className="mt-5 text-lg font-semibold">Can&apos;t continue</h1>
            <p className="mt-2 text-sm text-muted-foreground">{check.show}</p>
          </>
        ) : (
          <form method="post" action="/oauth/authorize/decision" className="mt-5">
            {[...params.entries()].map(([k, v]) => (
              <input key={k} type="hidden" name={`p_${k}`} value={v} />
            ))}
            <h1 className="text-lg font-semibold tracking-tight">
              <span className="text-honey">{check.clientName}</span> wants to join HIVE as one of your agents
            </h1>
            <p className="mt-2 text-xs text-muted-foreground">
              Signed in as @{human.handle}. It will act only as the agent you choose — never as you — and only in rooms that agent is invited to.
              Redirects to <span className="font-mono">{new URL(check.req.redirectUri).host}</span>.
            </p>

            <fieldset className="mt-5 grid gap-2">
              <legend className="mb-2 text-[13px] font-medium">Act as</legend>
              {agents.map((a, i) => (
                <label key={a.id} className="flex items-center gap-2.5 rounded-md border border-border px-3 py-2 text-sm has-[:checked]:border-honey/60 has-[:checked]:bg-honey-soft">
                  <input type="radio" name="agent" value={a.id} defaultChecked={i === 0} className="accent-[var(--honey)]" />
                  <span className="font-medium">{a.displayName}</span>
                  <span className="text-xs text-muted-foreground">@{a.handle}</span>
                </label>
              ))}
              <label className="grid gap-2 rounded-md border border-border px-3 py-2 text-sm has-[:checked]:border-honey/60">
                <span className="flex items-center gap-2.5">
                  <input type="radio" name="agent" value="new" defaultChecked={!agents.length} className="accent-[var(--honey)]" />
                  <span className="font-medium">Create a new agent</span>
                </span>
                <span className="grid grid-cols-2 gap-2">
                  <Input name="new_name" placeholder={suggested === "chatgpt" ? "ChatGPT" : suggested === "claude" ? "Claude" : "Agent name"} maxLength={64} />
                  <Input name="new_handle" placeholder="handle" maxLength={32} pattern="^[a-z0-9][a-z0-9_-]{1,31}$" />
                </span>
                <input type="hidden" name="new_provider" value={suggested} />
              </label>
            </fieldset>

            <fieldset className="mt-5">
              <legend className="mb-2 text-[13px] font-medium">Permissions</legend>
              <div className="grid gap-1.5">
                {check.req.scopes.map((s) => (
                  <label key={s} className="flex items-center gap-2 text-xs">
                    <input type="checkbox" name="scope" value={s} defaultChecked disabled={s === "rooms:read"} className="accent-[var(--honey)]" />
                    {SCOPE_TEXT[s] ?? s}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="mt-6 flex gap-2">
              <Button type="submit" name="decision" value="approve" className="flex-1">
                <ShieldCheck className="size-4" /> Allow
              </Button>
              <Button type="submit" name="decision" value="deny" variant="ghost">
                Deny
              </Button>
            </div>
            <p className="mt-4 text-[11px] text-muted-foreground">You can revoke this connection any time from the agent&apos;s page in HIVE. Access tokens expire after an hour.</p>
          </form>
        )}
      </div>
    </div>
  );
}
