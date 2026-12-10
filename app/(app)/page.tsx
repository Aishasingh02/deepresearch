import Link from "next/link";
import { ResearchComposer } from "@/components/research-composer";
import { StatusBadge } from "@/components/status-badge";
import { currentUser } from "@/lib/auth/session";
import { formatDate, MODE_LABELS, sessionHref } from "@/lib/client/format";
import { missingProviderKeys } from "@/lib/env";
import { listSessions } from "@/lib/research/service";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const user = await currentUser();
  const recent = user ? await listSessions(user.id, { take: 4 }) : [];
  const missing = missingProviderKeys();

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-12 sm:py-20">
      <header className="text-center">
        <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">Research with receipts</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          An agent plans the investigation, searches the web in rounds, and writes a report where every citation leads to
          a source it actually read.
        </p>
      </header>

      {missing.length > 0 && (
        <p role="status" className="rounded-lg border border-warning/40 bg-card p-3 text-sm">
          Research cannot run yet. Add {missing.join(" and ")} to the server&apos;s <code>.env</code> file and restart.
        </p>
      )}

      <ResearchComposer
        signedIn={Boolean(user)}
        initialQuery={q?.slice(0, 2000) ?? ""}
        defaultMode={user?.defaultMode ?? "QUICK"}
        defaultInstructions={user?.defaultInstructions ?? ""}
      />

      {recent.length > 0 && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-medium text-muted-foreground">Recent research</h2>
            <Link href="/history" className="text-xs text-primary hover:underline">
              View all
            </Link>
          </div>
          <ul className="divide-y rounded-xl border bg-card">
            {recent.map((s) => (
              <li key={s.id}>
                <Link href={sessionHref(s)} className="flex items-center justify-between gap-3 p-3 hover:bg-muted/60">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{s.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDate(s.createdAt)} · {MODE_LABELS[s.mode].name} · {s.sourceCount} sources
                    </span>
                  </span>
                  <StatusBadge status={s.status} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
