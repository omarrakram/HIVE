import { notFound } from "next/navigation";
import { orNotFound, pageHuman } from "@/lib/auth/page";
import { agentActivity, getMyAgent } from "@/lib/services/agents";
import { publicOrigin } from "@/lib/env";
import { AgentDetail } from "@/components/agents/agent-detail";

export const dynamic = "force-dynamic";

export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const human = await pageHuman(`/app/agents/${id}`);
  const agent = await orNotFound(() => getMyAgent(human, id));
  const activity = await agentActivity(human, id, 40);
  return <AgentDetail agent={agent} activity={activity} baseUrl={publicOrigin()} />;
}
