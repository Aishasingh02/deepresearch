"use client";

import { History, LogOut, Menu, Plus, Settings, Telescope } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import * as React from "react";
import { sessionHref } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import type { SessionSummaryDTO } from "@/types/research";
import { ThemeSwitch } from "./theme";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTrigger } from "./ui/dialog";

interface Props {
  user: { email: string; name: string | null } | null;
  recent: SessionSummaryDTO[];
  children: React.ReactNode;
}

function Navigation({ user, recent, onNavigate }: Omit<Props, "children"> & { onNavigate?: () => void }) {
  const pathname = usePathname();
  const link = (href: string, label: string, Icon: typeof Plus) => (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={pathname === href ? "page" : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm hover:bg-muted",
        pathname === href && "bg-muted font-medium",
      )}
    >
      <Icon className="size-4 text-muted-foreground" />
      {label}
    </Link>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <nav className="flex flex-col gap-0.5" aria-label="Main">
        {link("/", "New research", Plus)}
        {link("/history", "History", History)}
        {link("/settings", "Settings", Settings)}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {recent.length > 0 && (
          <>
            <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">Recent</p>
            <ul>
              {recent.map((s) => (
                <li key={s.id}>
                  <Link
                    href={sessionHref(s)}
                    onClick={onNavigate}
                    title={s.title}
                    className={cn(
                      "block truncate rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground",
                      pathname.startsWith(`/research/${s.id}`) && "bg-muted text-foreground",
                    )}
                  >
                    {s.title}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="flex flex-col gap-3 border-t pt-3">
        <ThemeSwitch />
        {user ? (
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm text-muted-foreground" title={user.email}>
              {user.name || user.email}
            </span>
            <Button variant="ghost" size="icon" aria-label="Sign out" onClick={() => signOut({ redirectTo: "/login" })}>
              <LogOut />
            </Button>
          </div>
        ) : (
          <Button asChild variant="outline" size="sm">
            <Link href="/login">Sign in</Link>
          </Button>
        )}
      </div>
    </div>
  );
}

const Brand = () => (
  <Link href="/" className="flex items-center gap-2 px-2.5 font-serif text-base font-semibold">
    <Telescope className="size-5 text-primary" />
    Deep Research
  </Link>
);

export function AppShell({ user, recent, children }: Props) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col gap-5 border-r bg-card p-3 pt-4 lg:flex print:hidden">
        <Brand />
        <Navigation user={user} recent={recent} />
      </aside>

      <header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-background/95 p-2 lg:hidden print:hidden">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Open menu">
              <Menu />
            </Button>
          </DialogTrigger>
          <DialogContent title="Menu" side="left">
            <Navigation user={user} recent={recent} onNavigate={() => setOpen(false)} />
          </DialogContent>
        </Dialog>
        <Brand />
      </header>

      <main>{children}</main>
    </div>
  );
}
