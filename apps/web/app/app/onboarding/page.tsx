import { CreateWorkspaceForm } from "@/components/app/create-workspace";
import { LogoMark } from "@/components/brand/logo";

export default function Onboarding() {
  return (
    <div className="hex-grid flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-7 shadow-sm">
        <LogoMark className="size-8" />
        <h1 className="mt-5 text-xl font-semibold tracking-tight">Create a workspace</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          A workspace holds your team&apos;s rooms, tasks and shared project memory. You can invite people and connect AI agents next.
        </p>
        <CreateWorkspaceForm />
        <p className="mt-6 border-t border-border pt-4 text-xs text-muted-foreground">
          Have an invite link? Open it directly to join an existing workspace.
        </p>
      </div>
    </div>
  );
}
