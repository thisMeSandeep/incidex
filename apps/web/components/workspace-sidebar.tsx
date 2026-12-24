"use client";

import {
  ActivityIcon,
  BotIcon,
  CheckIcon,
  ChevronsUpDownIcon,
  LayoutDashboardIcon,
  LightbulbIcon,
  LogOutIcon,
  MenuIcon,
  SearchIcon,
  UsersIcon,
} from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/logo";
import { useSignOut } from "@/components/sign-out-button";
import { ThemeChoices } from "@/components/theme";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { type OpenCount, useOpenCount } from "@/lib/use-open-count";

interface Workspace {
  slug: string;
  name: string;
}

interface SidebarProps {
  current: Workspace;
  /** Every workspace of this person, the current one included. */
  workspaces: Workspace[];
  user: { name: string; email: string };
  /** The page itself checks too; this only hides a link that would lead to a refusal. */
  showAgents: boolean;
  openIncidents: OpenCount;
}

/** From this width the sidebar is always there (Tailwind's md). Below, it is a drawer. */
const WIDE = "(min-width: 48rem)";

/** The frame around every workspace page: a sidebar, or on phones a bar with a drawer. */
export function WorkspaceSidebar({ openIncidents, ...props }: SidebarProps) {
  const [open, setOpen] = useState(false);
  // Here and not in the content, which is there twice while the drawer is open.
  const openCount = useOpenCount(props.current.slug, openIncidents);

  // Turning a tablet can hide the drawer's button while the drawer is open: without this, the
  // page behind it would stay locked.
  useEffect(() => {
    const wide = window.matchMedia(WIDE);
    const close = () => {
      if (wide.matches) setOpen(false);
    };
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);

  return (
    <>
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b bg-background pr-2 pl-4 md:hidden">
        <HomeLink slug={props.current.slug} />
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            render={<Button variant="ghost" size="icon" aria-label="Menu" />}
          >
            <MenuIcon aria-hidden="true" />
          </SheetTrigger>
          <SheetContent title="Menu">
            <SidebarContent
              {...props}
              openCount={openCount}
              onNavigate={() => setOpen(false)}
            />
          </SheetContent>
        </Sheet>
      </header>
      <aside className="sticky top-0 hidden h-dvh w-58 shrink-0 overflow-y-auto md:flex">
        <SidebarContent {...props} openCount={openCount} />
      </aside>
    </>
  );
}

function HomeLink({
  slug,
  onNavigate,
}: {
  slug: string;
  onNavigate?: () => void;
}) {
  return (
    <Link href={`/w/${slug}`} onClick={onNavigate} className="w-fit">
      <Logo />
    </Link>
  );
}

function SidebarContent({
  current,
  workspaces,
  user,
  showAgents,
  openCount,
  onNavigate,
}: Omit<SidebarProps, "openIncidents"> & {
  openCount: number;
  onNavigate?: () => void;
}) {
  const base = `/w/${current.slug}`;
  return (
    <div className="flex min-w-0 flex-1 flex-col p-3">
      <div className="px-2 pt-1.5 pb-5">
        <HomeLink slug={current.slug} onNavigate={onNavigate} />
      </div>
      <WorkspaceSwitcher
        current={current}
        workspaces={workspaces}
        onNavigate={onNavigate}
      />
      <Form
        action={`${base}/incidents`}
        role="search"
        className="relative mt-2"
        onSubmit={(event) => {
          onNavigate?.();
          // The list has its own search field, which now holds these words.
          const form = event.currentTarget;
          setTimeout(() => form.reset());
        }}
      >
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          name="q"
          type="search"
          placeholder="Search incidents"
          aria-label="Search incidents"
          maxLength={200}
          className="w-full pl-8.5"
        />
      </Form>
      <nav aria-label="Workspace" className="mt-3 flex flex-col gap-0.5">
        <NavLink href={base} exact onNavigate={onNavigate}>
          <LayoutDashboardIcon aria-hidden="true" />
          Overview
        </NavLink>
        <NavLink href={`${base}/incidents`} onNavigate={onNavigate}>
          <ActivityIcon aria-hidden="true" />
          Incidents
          {openCount > 0 && (
            <span className="ml-auto text-xs tabular-nums">
              {openCount}
              <span className="sr-only"> open</span>
            </span>
          )}
        </NavLink>
        <NavLink href={`${base}/solutions`} onNavigate={onNavigate}>
          <LightbulbIcon aria-hidden="true" />
          Solutions
        </NavLink>
        <NavLink href={`${base}/members`} onNavigate={onNavigate}>
          <UsersIcon aria-hidden="true" />
          Members
        </NavLink>
        {showAgents && (
          <NavLink href={`${base}/agents`} onNavigate={onNavigate}>
            <BotIcon aria-hidden="true" />
            Agents
          </NavLink>
        )}
      </nav>
      <div className="mt-auto pt-6">
        <AccountMenu user={user} />
      </div>
    </div>
  );
}

function NavLink({
  href,
  exact = false,
  onNavigate,
  children,
}: {
  href: string;
  /** Only this page. Otherwise the pages under it count too, like one incident. */
  exact?: boolean;
  onNavigate?: () => void;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const here = pathname === href;
  const active = here || (!exact && pathname.startsWith(`${href}/`));
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={here ? "page" : active ? "true" : undefined}
      className="flex h-8 items-center gap-2.5 rounded-md px-2 text-sm text-muted-foreground transition-colors duration-150 ease-quiet hover:bg-secondary hover:text-foreground aria-[current]:bg-secondary-hover aria-[current]:font-medium aria-[current]:text-foreground pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:shrink-0"
    >
      {children}
    </Link>
  );
}

const rowClass =
  "flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm";
const rowButtonClass = `${rowClass} cursor-pointer transition-colors duration-150 ease-quiet select-none hover:bg-secondary aria-expanded:bg-secondary pointer-coarse:min-h-11`;

/** With one workspace (all that is allowed today) there is nothing to switch: only its name. */
function WorkspaceSwitcher({
  current,
  workspaces,
  onNavigate,
}: {
  current: Workspace;
  workspaces: Workspace[];
  onNavigate?: () => void;
}) {
  const name = (
    <>
      <Initial text={current.name} className="rounded-md" />
      <span className="truncate font-medium" title={current.name}>
        {current.name}
      </span>
    </>
  );
  if (workspaces.length < 2) return <div className={rowClass}>{name}</div>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Workspace: ${current.name}. Switch`}
        className={rowButtonClass}
      >
        {name}
        <ChevronsUpDownIcon
          aria-hidden="true"
          className="ml-auto size-4 shrink-0 text-muted-foreground"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
          {workspaces.map((workspace) => (
            <DropdownMenuLinkItem
              key={workspace.slug}
              closeOnClick
              onClick={onNavigate}
              aria-current={workspace.slug === current.slug || undefined}
              render={<Link href={`/w/${workspace.slug}`} />}
            >
              <span className="truncate">{workspace.name}</span>
              {workspace.slug === current.slug && (
                <CheckIcon aria-hidden="true" className="ml-auto" />
              )}
            </DropdownMenuLinkItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AccountMenu({ user }: { user: SidebarProps["user"] }) {
  const { pending, signOut } = useSignOut();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account: ${user.name}`}
        className={rowButtonClass}
      >
        <Initial text={user.name} className="rounded-full" />
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate font-medium">{user.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {user.email}
          </span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <ThemeChoices />
        <DropdownMenuSeparator />
        {/* Stays open until it has worked, so "Signing out…" can be seen. */}
        <DropdownMenuItem
          closeOnClick={false}
          disabled={pending}
          onClick={signOut}
        >
          <LogOutIcon aria-hidden="true" />
          {pending ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The first letter; [...text] keeps an emoji or accented letter whole. */
function Initial({ text, className }: { text: string; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex size-6 shrink-0 items-center justify-center bg-secondary-hover text-xs font-medium uppercase ${className}`}
    >
      {[...text.trim()][0]}
    </span>
  );
}
