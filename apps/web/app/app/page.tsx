import { redirect } from "next/navigation";
import { pageHuman } from "@/lib/auth/page";
import { listWorkspaces } from "@/lib/services/workspaces";

export default async function AppIndex() {
  const human = await pageHuman("/app");
  const workspaces = await listWorkspaces(human);
  if (!workspaces.length) redirect("/app/onboarding");
  redirect(`/app/w/${workspaces[0]!.slug}`);
}
