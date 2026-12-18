"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { BookOpen, Bot, Check, ChevronsUpDown, Hash, LayoutGrid, ListChecks, Lock, LogOut, Menu, Plus, Settings, User, X } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Avatar } from "@/components/brand/avatar";
import { ThemeToggle } from "@/components/theme";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/overlay";
import { CreateRoomDialog } from "./create-room";
import { cn } from "@/lib/utils";

export interface ShellWorkspace {
  id: string;
  name: string;
  slug: string;
  role: string;
  rooms: { id: string; name: string; mode: string; isPrivate: boolean }[];
}

const LAST_WORKSPACE_KEY = "hive:last-workspace";
function subscribeStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function AppShell({ human, workspaces, children }: { human: { id: string; handle: string; displayName: string }; workspaces: ShellWorkspace[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const slugFromPath = pathname.match(/^\/app\/w\/([^/]+)/)?.[1];
  const lastSlug = useSyncExternalStore(subscribeStorage, () => localStorage.getItem(LAST_WORKSPACE_KEY), () => null);
  useEffect(() => {
    if (slugFromPath) localStorage.setItem(LAST_WORKSPACE_KEY, slugFromPath);
  }, [slugFromPath]);
  // Close the mobile drawer whenever the route changes.
  const [drawerPath, setDrawerPath] = useState(pathname);
  if (drawerPath !== pathname) {
    setDrawerPath(pathname);
    setOpen(false);
  }

  const current = workspaces.find((w) => w.slug === (slugFromPath ?? lastSlug)) ?? workspaces[0];

  return (
    <div className="flex h-dvh overflow-hidden">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-border bg-surface transition-transform md:static md:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-14 items-center justify-between px-4">
          <Link href="/app" aria-label="HIVE">
            <Logo />
          </Link>
          <button className="md:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="size-4" />
          </button>
        </div>
        <div className="px-3">
          <WorkspaceSwitcher workspaces={workspaces} current={current} />
        </div>
        <nav className="scrollbar-thin mt-3 flex-1 overflow-y-auto px-3 pb-4">
          {current ? (
            <>
              <NavLink href={`/app/w/${current.slug}`} icon={LayoutGrid} active={pathname === `/app/w/${current.slug}`}>
                Overview
              </NavLink>
              <NavLink href={`/app/w/${current.slug}/tasks`} icon={ListChecks} active={pathname.startsWith(`/app/w/${current.slug}/tasks`)}>
                Tasks
              </NavLink>
              <NavLink href={`/app/w/${current.slug}/settings`} icon={Settings} active={pathname.startsWith(`/app/w/${current.slug}/settings`)}>
                Settings
              </NavLink>
              <div className="mb-1 mt-5 flex items-center justify-between px-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Rooms</span>
                <CreateRoomDialog workspaceId={current.id} workspaceSlug={current.slug}>
                  <button className="rounded p-0.5 text-muted-foreground hover:bg-surface-2 hover:text-foreground" aria-label="Create room">
                    <Plus className="size-3.5" />
                  </button>
                </CreateRoomDialog>
              </div>
              {current.rooms.map((r) => {
                const href = `/app/w/${current.slug}/r/${r.id}`;
                return (
                  <NavLink key={r.id} href={href} icon={r.isPrivate ? Lock : Hash} active={pathname.startsWith(href)}>
                    <span className="truncate">{r.name}</span>
                  </NavLink>
                );
              })}
            </>
          ) : null}
          <div className="mb-1 mt-5 px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">You</div>
          <NavLink href="/app/agents" icon={Bot} active={pathname.startsWith("/app/agents")}>
            My agents
          </NavLink>
          <NavLink href="/docs" icon={BookOpen} active={false}>
            Docs
          </NavLink>
        </nav>
        <div className="flex items-center gap-2 border-t border-border p-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex min-w-0 flex-1 items-center gap-2 rounded-md p-1 text-left hover:bg-surface-2">
                <Avatar kind="human" name={human.displayName} seed={human.handle} size="sm" />
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium">{human.displayName}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">@{human.handle}</span>
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem asChild>
                <Link href="/app/profile">
                  <User /> Profile
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <form action="/auth/signout" method="post">
                <DropdownMenuItem asChild>
                  <button type="submit" className="w-full">
                    <LogOut /> Sign out
                  </button>
                </DropdownMenuItem>
              </form>
            </DropdownMenuContent>
          </DropdownMenu>
          <ThemeToggle />
        </div>
      </aside>
      {open ? <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setOpen(false)} /> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 items-center gap-3 border-b border-border px-4 md:hidden">
          <button onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <Logo />
        </div>
        <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

function NavLink({ href, icon: Icon, active, children }: { href: string; icon: React.ComponentType<{ className?: string }>; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        "flex h-8 items-center gap-2 rounded-md px-2 text-[13px] transition-colors",
        active ? "bg-honey-soft font-medium text-foreground" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
      )}
    >
      <Icon className={cn("size-4 shrink-0", active ? "text-honey" : "")} />
      {children}
    </Link>
  );
}

function WorkspaceSwitcher({ workspaces, current }: { workspaces: ShellWorkspace[]; current?: ShellWorkspace }) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex w-full items-center gap-2 rounded-md border border-border bg-surface-2 px-2 py-1.5 text-left hover:border-border-strong">
          <span className="hex flex size-6 items-center justify-center bg-honey text-[11px] font-bold text-primary-foreground">
            {(current?.name ?? "?").slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{current?.name ?? "No workspace"}</span>
          <ChevronsUpDown className="size-3.5 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
        {workspaces.map((w) => (
          <DropdownMenuItem key={w.id} onSelect={() => router.push(`/app/w/${w.slug}`)}>
            <span className="flex-1 truncate">{w.name}</span>
            {w.id === current?.id ? <Check className="!text-honey" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push("/app/onboarding")}>
          <Plus /> New workspace
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
