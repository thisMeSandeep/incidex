"use client";

import { type MemberRole, userColor } from "@incidex/shared";
import {
  ActivityIcon,
  BotIcon,
  CheckIcon,
  ChevronsUpDownIcon,
  ClipboardCheckIcon,
  LayoutDashboardIcon,
  LightbulbIcon,
  LogOutIcon,
  MenuIcon,
  PanelLeftIcon,
  PlusIcon,
  ScrollTextIcon,
  SearchIcon,
  UsersIcon,
} from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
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
import { Tooltip, TooltipProvider } from "@/components/ui/tooltip";
import { rememberWorkspace } from "@/lib/last-workspace";
import { setSidebarCollapsed, useSidebarCollapsed } from "@/lib/use-sidebar";

interface Workspace {
  slug: string;
  name: string;
}

interface SidebarProps {
  current: Workspace;
  /** Every workspace of this person, the current one included. */
  workspaces: Workspace[];
  user: { id: string; name: string; email: string };
  /** What this person is in the current workspace. Only shown: core checks it on every call. */
  role: MemberRole;
  /** The page itself checks too; this only hides a link that would lead to a refusal. */
  showAgents: boolean;
  /** As showAgents. */
  showAudit: boolean;
  /** Viewers can read the page, but there is nothing on it for them to do. */
  showApprovals: boolean;
}

/** From this width the sidebar is always there (Tailwind's md). Below, it is a drawer. */
const WIDE = "(min-width: 48rem)";

/** The frame around every workspace page: a sidebar, or on phones a bar with a drawer. */
export function WorkspaceSidebar(props: SidebarProps) {
  const [open, setOpen] = useState(false);
  const { slug } = props.current;
  useEffect(() => rememberWorkspace(slug), [slug]);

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
            <SidebarContent {...props} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
      </header>
      {/* Stays while the page scrolls. In a low window it scrolls by itself, and never passes that
          on to the page (overscroll-contain). */}
      <aside
        data-rail
        className="sticky top-0 hidden h-dvh w-58 shrink-0 overflow-y-auto overscroll-contain border-r rail:w-15.25 md:flex"
      >
        <SidebarContent {...props} collapsible />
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
    <Link
      href={`/w/${slug}`}
      onClick={onNavigate}
      // Narrow, it is cut down to the symbol, which is as wide as it is high.
      className="block w-fit rail:w-5 rail:overflow-hidden"
    >
      <Logo />
    </Link>
  );
}

function SidebarContent({
  current,
  workspaces,
  user,
  role,
  showAgents,
  showApprovals,
  showAudit,
  collapsible = false,
  onNavigate,
}: SidebarProps & {
  /** The one beside the page. The drawer is closed instead. */
  collapsible?: boolean;
  onNavigate?: () => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  const base = `/w/${current.slug}`;
  return (
    <TooltipProvider delay={300}>
      <div className="flex min-w-0 flex-1 flex-col p-3">
        <div className="mb-4 flex min-h-9 items-center justify-between pl-2 rail:flex-col rail:gap-3 rail:pt-2 rail:pl-0">
          <HomeLink slug={current.slug} onNavigate={onNavigate} />
          {collapsible && <CollapseButton />}
        </div>
        <WorkspaceSwitcher
          current={current}
          workspaces={workspaces}
          onNavigate={onNavigate}
        />
        {collapsible && (
          <Tooltip label="Search incidents">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Search incidents"
              className="mt-3 hidden rounded-md rail:flex"
              onClick={() => {
                setSidebarCollapsed(false);
                search.current?.focus();
              }}
            >
              <SearchIcon aria-hidden="true" />
            </Button>
          </Tooltip>
        )}
        <Form
          action={`${base}/incidents`}
          role="search"
          className="relative mt-3 rail:hidden"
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
            ref={search}
            name="q"
            type="search"
            placeholder="Search incidents"
            aria-label="Search incidents"
            maxLength={200}
            className="w-full pl-8.5"
          />
        </Form>
        <nav
          aria-label="Workspace"
          className="mt-5 flex flex-col gap-1.5 rail:mt-3"
        >
          <NavLink
            href={base}
            exact
            icon={<LayoutDashboardIcon aria-hidden="true" />}
            label="Overview"
            onNavigate={onNavigate}
          />
          <NavLink
            href={`${base}/incidents`}
            icon={<ActivityIcon aria-hidden="true" />}
            label="Incidents"
            onNavigate={onNavigate}
          />
          {showApprovals && (
            <NavLink
              href={`${base}/approvals`}
              icon={<ClipboardCheckIcon aria-hidden="true" />}
              label="Approvals"
              onNavigate={onNavigate}
            />
          )}
          <NavLink
            href={`${base}/solutions`}
            icon={<LightbulbIcon aria-hidden="true" />}
            label="Solutions"
            onNavigate={onNavigate}
          />
          <NavLink
            href={`${base}/members`}
            icon={<UsersIcon aria-hidden="true" />}
            label="Members"
            onNavigate={onNavigate}
          />
          {showAgents && (
            <NavLink
              href={`${base}/agents`}
              icon={<BotIcon aria-hidden="true" />}
              label="Agents"
              onNavigate={onNavigate}
            />
          )}
          {showAudit && (
            <NavLink
              href={`${base}/audit`}
              icon={<ScrollTextIcon aria-hidden="true" />}
              label="Audit log"
              onNavigate={onNavigate}
            />
          )}
        </nav>
        <div className="mt-auto pt-6">
          <AccountMenu user={user} role={role} workspace={current} />
        </div>
      </div>
    </TooltipProvider>
  );
}

/** The same button both ways, so it keeps the keyboard focus. */
function CollapseButton() {
  const collapsed = useSidebarCollapsed();
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <Tooltip label={label}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        className="rounded-md"
        onClick={() => setSidebarCollapsed(!collapsed)}
      >
        <PanelLeftIcon aria-hidden="true" />
      </Button>
    </Tooltip>
  );
}

function NavLink({
  href,
  exact = false,
  icon,
  label,
  onNavigate,
}: {
  href: string;
  /** Only this page. Otherwise the pages under it count too, like one incident. */
  exact?: boolean;
  icon: React.ReactNode;
  label: string;
  onNavigate?: () => void;
}) {
  const collapsed = useSidebarCollapsed();
  const pathname = usePathname();
  const here = pathname === href;
  const active = here || (!exact && pathname.startsWith(`${href}/`));
  return (
    <Tooltip label={label} disabled={!collapsed}>
      <Link
        href={href}
        onClick={onNavigate}
        aria-current={here ? "page" : active ? "true" : undefined}
        className="flex h-9 items-center gap-2.5 rounded-md px-2 text-sm text-muted-foreground transition-colors duration-150 ease-quiet hover:bg-secondary hover:text-foreground aria-[current]:bg-secondary-hover aria-[current]:font-medium aria-[current]:text-foreground pointer-coarse:h-11 rail:justify-center rail:px-0 [&_svg]:size-4 [&_svg]:shrink-0"
      >
        {icon}
        <span className="rail:sr-only">{label}</span>
      </Link>
    </Tooltip>
  );
}

const rowButtonClass =
  "flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-150 ease-quiet select-none hover:bg-secondary aria-expanded:bg-secondary pointer-coarse:min-h-11 rail:justify-center rail:px-0";

/** The other workspaces, and the way to one more. */
function WorkspaceSwitcher({
  current,
  workspaces,
  onNavigate,
}: {
  current: Workspace;
  workspaces: Workspace[];
  onNavigate?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Workspace: ${current.name}. Switch`}
        title={current.name}
        className={rowButtonClass}
      >
        <WorkspaceMark workspace={current} />
        <span className="truncate font-medium rail:sr-only">
          {current.name}
        </span>
        <ChevronsUpDownIcon
          aria-hidden="true"
          className="ml-auto size-4 shrink-0 text-muted-foreground rail:hidden"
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
              <WorkspaceMark workspace={workspace} />
              <span className="truncate">{workspace.name}</span>
              {workspace.slug === current.slug && (
                <CheckIcon aria-hidden="true" className="ml-auto" />
              )}
            </DropdownMenuLinkItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLinkItem
          closeOnClick
          onClick={onNavigate}
          render={<Link href="/workspaces/new" />}
        >
          <span className="flex size-6 shrink-0 items-center justify-center">
            <PlusIcon aria-hidden="true" />
          </span>
          Create or join a workspace
        </DropdownMenuLinkItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ROLES: Record<MemberRole, { label: string; colour: string }> = {
  admin: { label: "Admin", colour: "text-link" },
  responder: { label: "Responder", colour: "text-foreground" },
  viewer: { label: "Viewer", colour: "text-muted-foreground" },
};

function AccountMenu({
  user,
  role,
  workspace,
}: {
  user: SidebarProps["user"];
  role: MemberRole;
  workspace: Workspace;
}) {
  const { label, colour } = ROLES[role];
  const { pending, signOut } = useSignOut();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account: ${user.name}, ${label}`}
        title={`${user.name}, ${label}`}
        className={rowButtonClass}
      >
        <Avatar id={user.id} name={user.name} />
        <span className="flex min-w-0 flex-col leading-tight rail:hidden">
          <span className="truncate font-medium">{user.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            <span className={`font-medium ${colour}`}>{label}</span> ·{" "}
            {user.email}
          </span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {/* In full: the button cuts long text short, and a collapsed sidebar shows none. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block wrap-anywhere">{user.email}</span>
            <span className="block wrap-anywhere">
              <span className={`font-medium ${colour}`}>{label}</span> in{" "}
              {workspace.name}
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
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

/**
 * A workspace's first letter on its own colour, so people see which one they are in. Square:
 * round is for people. The slug picks the colour, as a name can change.
 */
function WorkspaceMark({ workspace }: { workspace: Workspace }) {
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: userColor(workspace.slug) }}
      className="flex size-6 shrink-0 items-center justify-center rounded-md text-xs font-medium text-white uppercase"
    >
      {/* [...text] keeps an emoji or accented letter whole. */}
      {[...workspace.name.trim()][0]}
    </span>
  );
}
