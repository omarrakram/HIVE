import { pageHuman } from "@/lib/auth/page";
import { publicOrigin } from "@/lib/env";
import { listWorkspaces } from "@/lib/services/workspaces";
import { accessibleRooms } from "@/lib/services/access";
import { AgentWizard } from "@/components/agents/wizard";

export const dynamic = "force-dynamic";

export default async function NewAgentPage() {
  const human = await pageHuman("/app/agents/new");
  const workspaces = await listWorkspaces(human);
  const rooms = (
    await Promise.all(workspaces.map(async (w) => (await accessibleRooms(human, w.id)).map((r) => ({ id: r.id, name: r.name, workspace: w.name, slug: w.slug }))))
  ).flat();
  return <AgentWizard baseUrl={publicOrigin()} rooms={rooms} />;
}
