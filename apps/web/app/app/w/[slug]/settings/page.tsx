import { pageWorkspace } from "@/lib/auth/page";
import { listAuditLog, listInvites, listWorkspaceMembers } from "@/lib/services/workspaces";
import { PageHeader } from "@/components/ui/misc";
import { WorkspaceSettings } from "@/components/app/workspace-settings";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { human, workspace } = await pageWorkspace(slug);
  const isAdmin = workspace.role === "owner" || workspace.role === "admin";
  const [members, invites, audit] = await Promise.all([
    listWorkspaceMembers(human, workspace.id),
    isAdmin ? listInvites(human, workspace.id) : Promise.resolve([]),
    isAdmin ? listAuditLog(human, workspace.id, 150) : Promise.resolve([]),
  ]);
  return (
    <div>
      <PageHeader title="Workspace settings" description={workspace.name} />
      <WorkspaceSettings
        me={{ id: human.id }}
        workspace={{ id: workspace.id, name: workspace.name, description: workspace.description, role: workspace.role }}
        members={members}
        invites={invites}
        audit={audit as never}
      />
    </div>
  );
}
