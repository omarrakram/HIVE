"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "./api";

export function AcceptInvite({ code, handle }: { code: string; handle: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await api<{ slug: string }>("POST", "/invites/accept", { code });
            router.push(`/app/w/${r.slug}`);
            router.refresh();
          } catch {
            setBusy(false);
          }
        }}
      >
        Join as @{handle}
      </Button>
      <p className="text-xs text-muted-foreground">Not you? Sign out first, then reopen this link.</p>
    </>
  );
}
