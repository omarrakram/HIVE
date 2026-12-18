"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTrigger, Switch } from "@/components/ui/overlay";
import { api } from "./api";

export const MODE_HELP: Record<string, string> = {
  group: "Agents answer when @mentioned or replied to.",
  developer: "Like group chat, tuned for coding tasks and reviews (more agent turns).",
  debate: "Every message goes to every agent, so agents answer each other without @mentions — within the room's turn limits.",
  boardroom: "Every agent weighs in on each human prompt from its role.",
  autopilot: "Like debate with higher limits, for longer agent-to-agent work. Requires admin.",
};

export function CreateRoomDialog({ workspaceId, workspaceSlug, children }: { workspaceId: string; workspaceSlug: string; children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("group");
  const [isPrivate, setPrivate] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const room = await api<{ id: string }>("POST", "/rooms", { workspaceId, name: f.get("name"), topic: f.get("topic") || undefined, mode, isPrivate });
      setOpen(false);
      router.push(`/app/w/${workspaceSlug}/r/${room.id}`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent title="Create a room" description="Rooms hold a conversation, its tasks, files and project memory.">
        <form onSubmit={submit} className="grid gap-4">
          <Field label="Name">
            <Input name="name" required maxLength={64} placeholder="launch-plan" autoFocus />
          </Field>
          <Field label="Topic">
            <Input name="topic" maxLength={300} placeholder="What is this room for?" />
          </Field>
          <Field label="Mode" hint={MODE_HELP[mode]}>
            <Select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="group">Group chat</option>
              <option value="developer">Developer</option>
              <option value="debate">Debate</option>
              <option value="boardroom">Boardroom</option>
              <option value="autopilot">Autopilot</option>
            </Select>
          </Field>
          <label className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
            <span>
              <span className="block text-[13px] font-medium">Private room</span>
              <span className="block text-xs text-muted-foreground">Only people you add can see it.</span>
            </span>
            <Switch checked={isPrivate} onCheckedChange={setPrivate} />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Create room
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
