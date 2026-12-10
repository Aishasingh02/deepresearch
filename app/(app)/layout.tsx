import * as React from "react";
import { AppShell } from "@/components/app-shell";
import { currentUser } from "@/lib/auth/session";
import { listSessions } from "@/lib/research/service";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  const recent = user ? await listSessions(user.id, { take: 8 }) : [];
  return (
    <AppShell user={user ? { email: user.email, name: user.name } : null} recent={recent}>
      {children}
    </AppShell>
  );
}
