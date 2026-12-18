"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { CopyField } from "./copy-field";
import { api } from "./api";

export function InviteDialog({ workspaceId, children, onCreated }: { workspaceId: string; children: React.ReactNode; onCreated?: () => void }) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [role, setRole] = useState("member");
  const [days, setDays] = useState("7");
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      const inv = await api<{ code: string }>("POST", `/workspaces/${workspaceId}/invites`, { role, expiresInDays: Number(days) });
      setLink(`${window.location.origin}/invite/${inv.code}`);
      onCreated?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setLink(null);
      }}
    >
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent title="Invite people" description="Anyone with this link can create an account and join the workspace until it expires.">
        {link ? (
          <div className="grid gap-3">
            <CopyField value={link} secret />
            <p className="text-xs text-muted-foreground">This link is shown once. Revoke it any time from workspace settings.</p>
            <div className="flex justify-end">
              <Button onClick={() => setOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Role">
                <Select value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </Select>
              </Field>
              <Field label="Expires after">
                <Select value={days} onChange={(e) => setDays(e.target.value)}>
                  <option value="1">1 day</option>
                  <option value="7">7 days</option>
                  <option value="30">30 days</option>
                </Select>
              </Field>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button onClick={create} disabled={busy}>
                Create invite link
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
