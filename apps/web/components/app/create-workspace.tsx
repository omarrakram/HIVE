"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { api } from "./api";

export function CreateWorkspaceForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const ws = await api<{ slug: string }>("POST", "/workspaces", { name: f.get("name"), description: f.get("description") || undefined });
      router.push(`/app/w/${ws.slug}`);
      router.refresh();
    } catch {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="mt-6 grid gap-4">
      <Field label="Workspace name">
        <Input name="name" required maxLength={64} placeholder="Acme Labs" autoFocus />
      </Field>
      <Field label="Description" hint="Optional.">
        <Input name="description" maxLength={500} placeholder="What does this team work on?" />
      </Field>
      <Button type="submit" disabled={busy}>
        {busy ? "Creating…" : "Create workspace"}
      </Button>
    </form>
  );
}
