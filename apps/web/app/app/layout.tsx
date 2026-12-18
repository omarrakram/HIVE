import { pageHuman } from "@/lib/auth/page";
import { listWorkspaces } from "@/lib/services/workspaces";
import { accessibleRooms } from "@/lib/services/access";
import { AppShell, type ShellWorkspace } from "@/components/app/shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const human = await pageHuman("/app");
  const workspaces = await listWorkspaces(human);
  const shellWorkspaces: ShellWorkspace[] = await Promise.all(
    workspaces.map(async (w) => ({
      id: w.id,
      name: w.name,
      slug: w.slug,
      role: w.role,
      rooms: (await accessibleRooms(human, w.id)).map((r) => ({ id: r.id, name: r.name, mode: r.mode, isPrivate: r.is_private })),
    })),
  );
  return (
    <AppShell human={human} workspaces={shellWorkspaces}>
      {children}
    </AppShell>
  );
}
