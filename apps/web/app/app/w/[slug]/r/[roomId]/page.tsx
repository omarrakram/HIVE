import { notFound } from "next/navigation";
import { orNotFound, pageWorkspace } from "@/lib/auth/page";
import { getRoomAccess } from "@/lib/services/access";
import { listMessages, threadCounts } from "@/lib/services/messages";
import { ensureHumanParticipant, listRoomParticipants } from "@/lib/services/rooms";
import { listMyAgents } from "@/lib/services/agents";
import { listWorkspaceMembers } from "@/lib/services/workspaces";
import { RoomView } from "@/components/room/room-view";

export const dynamic = "force-dynamic";

export default async function RoomPage({ params }: { params: Promise<{ slug: string; roomId: string }> }) {
  const { slug, roomId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(roomId)) notFound();
  const { human, workspace } = await pageWorkspace(slug);
  const access = await orNotFound(() => getRoomAccess(human, roomId));
  if (access.room.workspace_id !== workspace.id || access.room.archived_at) notFound();
  await ensureHumanParticipant(human, access);

  const [messages, participants, myAgents, members] = await Promise.all([
    listMessages(human, roomId, { scope: "main", limit: 60 }),
    listRoomParticipants(roomId),
    listMyAgents(human),
    listWorkspaceMembers(human, workspace.id),
  ]);
  const counts = await threadCounts(roomId, messages.map((m) => m.id));

  return (
    <RoomView
      key={roomId}
      me={{ id: human.id, handle: human.handle, displayName: human.displayName }}
      workspace={{ id: workspace.id, slug: workspace.slug, name: workspace.name, role: workspace.role }}
      room={{
        id: access.room.id,
        name: access.room.name,
        topic: access.room.topic,
        mode: access.room.mode,
        isPrivate: access.room.is_private,
        instructions: access.room.instructions,
        settings: access.settings,
      }}
      canManage={access.canManage}
      initialMessages={messages}
      initialThreadCounts={counts}
      initialParticipants={participants}
      myAgents={myAgents.map((a) => ({ id: a.id, handle: a.handle, displayName: a.displayName, provider: a.provider, status: a.status, online: a.online }))}
      workspaceMembers={members.map((m) => ({ id: m.id, handle: m.handle, displayName: m.display_name }))}
    />
  );
}
