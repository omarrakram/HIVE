import Link from "next/link";
import { getHuman } from "@/lib/auth/human";
import { previewInvite } from "@/lib/services/workspaces";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { AcceptInvite } from "@/components/app/accept-invite";

export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [invite, human] = await Promise.all([previewInvite(code), getHuman()]);
  const next = `/invite/${code}`;
  return (
    <div className="hex-grid flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-xl border border-border bg-surface p-7 text-center shadow-sm">
        <LogoMark className="mx-auto size-9" />
        {invite ? (
          <>
            <p className="mt-5 text-sm text-muted-foreground">You&apos;ve been invited to join</p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight">{invite.workspace.name}</h1>
            <p className="mt-1 text-xs text-muted-foreground">as {invite.role === "admin" ? "an admin" : "a member"}</p>
            <div className="mt-6 grid gap-2">
              {human ? (
                <AcceptInvite code={code} handle={human.handle} />
              ) : (
                <>
                  <Button asChild>
                    <Link href={`/signup?next=${encodeURIComponent(next)}`}>Create an account</Link>
                  </Button>
                  <Button asChild variant="ghost">
                    <Link href={`/login?next=${encodeURIComponent(next)}`}>I already have an account</Link>
                  </Button>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <h1 className="mt-5 text-lg font-semibold">This invite isn&apos;t valid</h1>
            <p className="mt-2 text-sm text-muted-foreground">It may have expired, been revoked, or reached its use limit. Ask a workspace admin for a new link.</p>
            <Button asChild variant="secondary" className="mt-6">
              <Link href="/app">Go to HIVE</Link>
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
