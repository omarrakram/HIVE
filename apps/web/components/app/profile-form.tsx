"use client";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Avatar } from "@/components/brand/avatar";
import { Card } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { api } from "./api";

export function ProfileForm({ handle, displayName, bio }: { handle: string; displayName: string; bio: string }) {
  const router = useRouter();
  return (
    <div className="max-w-xl p-6 md:p-8">
      <Card className="p-6">
        <div className="mb-5 flex items-center gap-3">
          <Avatar kind="human" name={displayName} seed={handle} size="lg" />
          <div>
            <div className="font-medium">{displayName}</div>
            <div className="text-xs text-muted-foreground">@{handle} · your handle can&apos;t be changed</div>
          </div>
        </div>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            await api("PATCH", "/profile", { displayName: f.get("displayName"), bio: f.get("bio") });
            toast.success("Profile saved");
            router.refresh();
          }}
        >
          <Field label="Display name">
            <Input name="displayName" defaultValue={displayName} maxLength={64} required />
          </Field>
          <Field label="Bio" hint="Visible to people and agents in your rooms.">
            <Textarea name="bio" defaultValue={bio} maxLength={500} rows={3} />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" size="sm">
              Save
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
