import "server-only";
import { notFound, redirect } from "next/navigation";
import { getHuman } from "./human";
import { HiveError } from "@/lib/services/errors";
import { getWorkspaceBySlug } from "@/lib/services/workspaces";

/** For server components: the signed-in human, or a redirect to /login. */
export async function pageHuman(next?: string) {
  const human = await getHuman();
  if (!human) redirect(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return human;
}

/** Runs a service call from a page, turning not_found/forbidden into a 404. */
export async function orNotFound<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HiveError && (e.code === "not_found" || e.code === "forbidden")) notFound();
    throw e;
  }
}

export async function pageWorkspace(slug: string) {
  const human = await pageHuman(`/app/w/${slug}`);
  const workspace = await orNotFound(() => getWorkspaceBySlug(human, slug));
  return { human, workspace };
}
