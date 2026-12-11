"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { Dialog, DropdownMenu } from "radix-ui";
import { MotionConfig, motion } from "motion/react";
import { Bot, CalendarDays, ChartNoAxesColumn, ChevronDown, CornerDownLeft, CreditCard, Image as ImageIcon, LayoutDashboard, LogOut, Menu, Palette as PaletteIcon, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, Share2, Sparkles, SquarePen, UploadCloud, UserRound, X } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import WorkspaceSwitcher from "@/components/layout/WorkspaceSwitcher";
import Logo, { Mark } from "@/components/site/Logo";
import { cn } from "@/lib/utils";
import AiUsageMeter from "@/components/layout/AiUsageMeter";
import PlanNotice from "@/components/layout/PlanNotice";
import NotificationBell from "@/components/layout/NotificationBell";
import WelcomeModal from "@/components/layout/WelcomeModal";

const GROUPS = [
  {
    name: "Workspace",
    items: [
      { name: "Overview", path: "/overview", Icon: LayoutDashboard, hint: "How your workspace is doing" },
      { name: "Calendar", path: "/calendar", Icon: CalendarDays, hint: "Plan and schedule your posts" },
      { name: "Create post", path: "/compose", Icon: SquarePen, hint: "Write, preview and schedule a post" },
      { name: "Analytics", path: "/analytics", Icon: ChartNoAxesColumn, hint: "See how posts are doing" },
      { name: "AI studio", path: "/studio", Icon: Sparkles, hint: "Brand, research, plans and posts" },
      { name: "Design studio", path: "/design", Icon: PaletteIcon, hint: "AI designs with your real logo and products" },
      { name: "AI agent", path: "/agents", Icon: Bot, hint: "Draft ideas and captions" },
    ],
  },
  {
    name: "Library",
    items: [
      { name: "Channels", path: "/integrations", Icon: Share2, hint: "Connect your social accounts" },
      { name: "Media", path: "/media", Icon: ImageIcon, hint: "Photos and videos you reuse" },
    ],
  },
  {
    name: "Account",
    items: [
      { name: "Account settings", path: "/account", Icon: Settings, hint: "Your profile and ways to log in" },
      { name: "Plans & billing", path: "/billing", Icon: CreditCard, hint: "Your plan, payments and invoices" },
    ],
  },
];
const ALL = GROUPS.flatMap((g) => g.items);
const byPath = (path) => ALL.find((i) => i.path === path);
const isActive = (pathname, path) => pathname === path || pathname.startsWith(`${path}/`) || (path === "/media" && pathname.startsWith("/gallery"));

// The sidebar choice lives in this browser only.
const KEY = "sg-sidebar";
const subscribe = (notify) => {
  window.addEventListener("storage", notify);
  window.addEventListener(KEY, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(KEY, notify);
  };
};
function readCollapsed() {
  try {
    return localStorage.getItem(KEY) === "closed";
  } catch {
    return false;
  }
}
function writeCollapsed(value) {
  try {
    localStorage.setItem(KEY, value ? "closed" : "open");
  } catch {}
  window.dispatchEvent(new Event(KEY));
}

const iconButton = "grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-hairline bg-card text-muted-ink transition-colors hover:border-brand/40 hover:text-foreground";

function Avatar({ user, className }) {
  if (user?.image) return <img src={user.image} alt="" referrerPolicy="no-referrer" className={cn("size-9 shrink-0 rounded-xl object-cover", className)} />;
  return <span aria-hidden className={cn("gradient-brand grid size-9 shrink-0 place-items-center rounded-xl text-sm font-semibold", className)}>{(user?.name || user?.email || "U").charAt(0).toUpperCase()}</span>;
}

/** Top-right profile button: who is signed in, profile settings and sign out. */
function ProfileMenu({ user }) {
  const item = "flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-sm outline-none data-[highlighted]:bg-tint";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger aria-label="Your profile" title={user?.email || undefined} className="flex cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-card p-0.5 pr-1.5 transition-colors hover:border-brand/40 data-[state=open]:border-brand focus-visible:!outline-none">
        <Avatar user={user} className="size-8 rounded-full" />
        <ChevronDown aria-hidden className="size-3.5 text-muted-ink" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={8} className="brand brand-themed z-[60] w-64 rounded-2xl border border-hairline !bg-card p-1.5 shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95 motion-reduce:animate-none">
          <div className="flex items-center gap-3 border-b border-hairline px-2.5 pt-1.5 pb-3">
            <Avatar user={user} className="size-10 rounded-full" />
            <span className="min-w-0">
              <b className="block truncate text-sm font-semibold">{user?.name || "Your account"}</b>
              <span className="block truncate text-xs text-muted-ink">{user?.email}</span>
            </span>
          </div>
          <DropdownMenu.Item asChild className={cn(item, "mt-1.5")}><Link href="/account"><UserRound className="size-4" /> Profile settings</Link></DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-hairline" />
          <DropdownMenu.Item className={cn(item, "text-destructive")} onSelect={() => signOut({ callbackUrl: "/login" })}><LogOut className="size-4" /> Sign out</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function Nav({ pathname, compact, id, onGo }) {
  return (
    <nav aria-label="Dashboard" className="grid gap-5">
      {GROUPS.map((group) => (
        <div key={group.name} className="grid gap-0.5">
          <span className={cn("px-3 pb-1 text-xs font-medium text-muted-ink", compact && "sr-only")}>{group.name}</span>
          {group.items.map(({ name, path, Icon }) => {
            const on = isActive(pathname, path);
            return (
              <Link key={path} href={path} onClick={onGo} title={compact ? name : undefined} aria-label={name} aria-current={on ? "page" : undefined} className={cn("group relative flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors", compact && "justify-center px-0", on ? "font-semibold text-white" : "text-muted-ink hover:bg-tint hover:text-foreground")}>
                {on && <motion.span layoutId={`${id}-nav`} className="gradient-brand absolute inset-0 rounded-lg" transition={{ type: "spring", stiffness: 420, damping: 36 }} />}
                <Icon aria-hidden className="relative size-[1.15rem] shrink-0 transition-transform group-hover:scale-110 motion-reduce:transition-none" />
                {!compact && <span className="relative">{name}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function Palette({ open, onOpenChange, onAi }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef(null);
  const go = (path) => () => router.push(path);
  const actions = [
    { name: "Create post", hint: "Write and schedule", Icon: Plus, run: go("/compose"), group: "Actions" },
    { name: "Write with AI", hint: "Start from an idea", Icon: Sparkles, run: onAi, group: "Actions" },
    { name: "Upload media", hint: "Photos and videos", Icon: UploadCloud, run: go("/media"), group: "Actions" },
    { name: "Connect a channel", hint: "Facebook, Instagram and more", Icon: Share2, run: go("/integrations"), group: "Actions" },
    ...ALL.filter((i) => i.path !== "/compose").map((i) => ({ ...i, run: go(i.path), group: "Pages" })),
    { name: "Profile settings", hint: "Photo, password, login", Icon: UserRound, run: go("/account"), group: "Account" },
    { name: "Sign out", hint: "End this session", Icon: LogOut, run: () => signOut({ callbackUrl: "/login" }), group: "Account" },
  ];
  const q = query.trim().toLowerCase();
  const found = actions.filter((a) => `${a.name} ${a.hint}`.toLowerCase().includes(q));
  const change = (next) => {
    setQuery("");
    setAt(0);
    onOpenChange(next);
  };
  const run = (action) => {
    change(false);
    action?.run();
  };
  const move = (to) => {
    setAt(to);
    list.current?.querySelector(`#sg-cmd-${to}`)?.scrollIntoView({ block: "nearest" });
  };
  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-[#080718]/55 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in motion-reduce:animate-none" />
        <Dialog.Content aria-describedby={undefined} className="brand brand-themed fixed top-[12vh] left-1/2 z-[71] w-[min(600px,92vw)] -translate-x-1/2 overflow-hidden rounded-2xl border border-hairline !bg-card shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95 motion-reduce:animate-none">
          <Dialog.Title className="sr-only">Search and commands</Dialog.Title>
          <div className="flex items-center gap-3 border-b border-hairline px-4">
            <Search aria-hidden className="size-5 shrink-0 text-brand-ink" />
            <input
              role="combobox"
              aria-expanded="true"
              aria-controls="sg-palette"
              aria-activedescendant={found[at] ? `sg-cmd-${at}` : undefined}
              aria-label="Search pages and actions"
              value={query}
              placeholder="Search pages and actions…"
              className="min-h-14 flex-1 bg-transparent text-[15px] !outline-none placeholder:text-muted-ink"
              onChange={(e) => {
                setQuery(e.target.value);
                setAt(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  if (found.length) move((at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
                } else if (e.key === "Enter" && found[at]) {
                  e.preventDefault();
                  run(found[at]);
                }
              }}
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-ink hover:bg-tint"><X aria-hidden className="size-4" /></button>
            ) : (
              <kbd className="rounded-md border border-hairline px-1.5 py-0.5 font-sans text-[11px] text-muted-ink">Esc</kbd>
            )}
          </div>
          <div id="sg-palette" role="listbox" aria-label="Results" ref={list} className="max-h-[min(420px,60vh)] overflow-y-auto p-2">
            {found.map((action, i) => (
              <div key={`${action.group}-${action.name}`}>
                {(i === 0 || found[i - 1].group !== action.group) && <p className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-ink uppercase">{action.group}</p>}
                <div id={`sg-cmd-${i}`} role="option" aria-selected={i === at} onPointerMove={() => setAt(i)} onClick={() => run(action)} className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 transition-colors", i === at && "bg-tint-strong")}>
                  <span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-lg", i === at ? "bg-brand text-white" : "bg-tint text-brand-ink")}><action.Icon className="size-4" /></span>
                  <span className="text-sm font-medium">{action.name}</span>
                  <span className="ml-auto truncate pl-3 text-xs text-muted-ink">{action.hint}</span>
                  {i === at && <CornerDownLeft aria-hidden className="size-3.5 shrink-0 text-brand-ink" />}
                </div>
              </div>
            ))}
            {!found.length && (
              <div className="grid justify-items-center gap-2 px-3 py-10 text-center">
                <Search aria-hidden className="size-6 text-muted-ink" />
                <p className="text-sm font-medium">Nothing matches &ldquo;{query}&rdquo;</p>
                <p className="text-xs text-muted-ink">Try a page name, like Media or Calendar.</p>
              </div>
            )}
          </div>
          <div className="flex items-center gap-4 border-t border-hairline bg-tint/40 px-4 py-2 text-[11px] text-muted-ink">
            <span className="flex items-center gap-1"><kbd className="rounded border border-hairline bg-card px-1 font-sans">↑</kbd><kbd className="rounded border border-hairline bg-card px-1 font-sans">↓</kbd> to move</span>
            <span className="flex items-center gap-1"><kbd className="rounded border border-hairline bg-card px-1 font-sans">Enter</kbd> to open</span>
            <span className="ml-auto flex items-center gap-1"><kbd className="rounded border border-hairline bg-card px-1 font-sans">Ctrl K</kbd> anywhere</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function AppShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session } = useSession();
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const [now, setNow] = useState(null); // Set in the browser only, as the server's clock differs.
  const page = ALL.find((i) => isActive(pathname, i.path)) ?? ALL[0];

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const timer = setInterval(() => setNow(Date.now()), 600_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  // Creating a post has its own page now, rather than a pop-up over the calendar.
  const compose = (withAi) => router.push(withAi ? "/compose?ai=1" : "/compose");

  return (
    <MotionConfig reducedMotion="user">
      <div className="brand brand-themed sg-app fixed inset-0 flex overflow-hidden">
        <a href="#workspace" className="absolute -left-[999px] z-[80] rounded-lg bg-card px-4 py-2 focus:top-3 focus:left-3">Skip to content</a>
        <aside className={cn("hidden shrink-0 flex-col border-r border-hairline bg-card transition-[width] duration-300 motion-reduce:transition-none lg:flex", collapsed ? "w-[72px]" : "w-[232px]")}>
          <div className={cn("flex h-[62px] shrink-0 items-center px-3.5", collapsed ? "justify-center" : "justify-between")}>
            {collapsed ? <Link href="/overview" aria-label="SocialGem dashboard"><Mark className="size-11" /></Link> : <Link href="/overview" aria-label="SocialGem dashboard"><Logo tone="auto" className="h-10" /></Link>}
            {!collapsed && <button type="button" onClick={() => writeCollapsed(true)} aria-label="Collapse sidebar" className="grid size-9 cursor-pointer place-items-center rounded-lg text-muted-ink hover:bg-tint"><PanelLeftClose className="size-[1.1rem]" /></button>}
          </div>
          <div className={cn("flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3.5 pb-4", collapsed && "px-3")}>
            {!collapsed && <WorkspaceSwitcher />}
            <Nav pathname={pathname} compact={collapsed} id="side" />
          </div>
          <div className={cn("grid shrink-0 grid-cols-[minmax(0,1fr)] gap-3 border-t border-hairline p-3", collapsed && "justify-items-center px-3")}>
            {collapsed && <button type="button" onClick={() => writeCollapsed(false)} aria-label="Expand sidebar" className="grid size-10 cursor-pointer place-items-center rounded-lg text-muted-ink hover:bg-tint"><PanelLeftOpen className="size-[1.1rem]" /></button>}
            <AiUsageMeter compact={collapsed} />
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-[58px] shrink-0 items-center gap-2.5 border-b border-hairline bg-card/80 px-4 backdrop-blur-xl sm:px-6 lg:h-[62px]">
            <button type="button" onClick={() => setDrawer(true)} aria-label="Open navigation" className={cn(iconButton, "lg:hidden")}><Menu className="size-5" /></button>
            <div className="mr-auto min-w-0">
              <h1 className="truncate !text-base !leading-tight !tracking-tight">{page.name}</h1>
              <p className="hidden truncate text-xs text-muted-ink sm:block">{page.hint}</p>
            </div>
            <button type="button" onClick={() => setPalette(true)} aria-label="Search" aria-keyshortcuts="Control+K Meta+K" className="group flex min-h-9 cursor-pointer items-center gap-2.5 rounded-full bg-tint/70 px-3 text-sm text-muted-ink transition-colors hover:bg-tint-strong hover:text-foreground focus-visible:!outline-none whitespace-nowrap max-md:size-9 max-md:justify-center max-md:px-0 md:w-44 xl:w-72">
              <Search aria-hidden className="size-4 shrink-0 group-hover:text-brand-ink" /><span className="hidden md:inline xl:hidden">Search</span><span className="hidden xl:inline">Search pages and actions</span><kbd className="ml-auto hidden rounded-md bg-card px-1.5 py-0.5 font-sans text-[11px] shadow-sm md:inline">Ctrl K</kbd>
            </button>
            <NotificationBell />
            <ThemeToggle />
            <ProfileMenu user={session?.user} />
          </header>
          <PlanNotice now={now} />
          <main id="workspace" tabIndex={-1} className="sg-app-main min-h-0 flex-1 overflow-x-hidden overflow-y-auto pb-20 outline-none lg:pb-0">{children}</main>
        </div>

        <nav aria-label="Quick" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-hairline bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
          {[byPath("/overview"), byPath("/calendar")].map((i) => <Tab key={i.path} item={i} on={isActive(pathname, i.path)} />)}
          <button type="button" onClick={() => compose(false)} aria-label="Create post" className="grid min-h-16 cursor-pointer place-items-center"><span className="gradient-brand grid size-12 place-items-center rounded-2xl"><Plus className="size-6" /></span></button>
          {[byPath("/integrations"), byPath("/media")].map((i) => <Tab key={i.path} item={i} on={isActive(pathname, i.path)} />)}
        </nav>

        <Dialog.Root open={drawer} onOpenChange={setDrawer}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-[#080718]/55 backdrop-blur-sm lg:hidden" />
            <Dialog.Content aria-describedby={undefined} className="brand brand-themed fixed inset-y-0 left-0 z-50 flex w-[min(304px,86vw)] flex-col gap-5 overflow-y-auto border-r border-hairline !bg-card p-4 data-[state=open]:animate-in data-[state=open]:slide-in-from-left motion-reduce:animate-none lg:hidden">
              <Dialog.Title className="sr-only">Navigation</Dialog.Title>
              <div className="flex items-center justify-between"><Logo tone="auto" className="h-12" /><Dialog.Close aria-label="Close navigation" className="grid size-11 cursor-pointer place-items-center rounded-lg"><X className="size-5" /></Dialog.Close></div>
              <WorkspaceSwitcher />
              <Nav pathname={pathname} id="drawer" onGo={() => setDrawer(false)} />
              <div className="mt-auto"><AiUsageMeter /></div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        <Palette open={palette} onOpenChange={setPalette} onAi={() => compose(true)} />
        <WelcomeModal />
      </div>
    </MotionConfig>
  );
}

function Tab({ item: { name, path, Icon }, on }) {
  return (
    <Link href={path} aria-current={on ? "page" : undefined} className={cn("grid min-h-16 place-content-center justify-items-center gap-1 text-xs", on ? "font-semibold text-brand-ink" : "text-muted-ink")}>
      <Icon aria-hidden className="size-5" />{name}
    </Link>
  );
}
