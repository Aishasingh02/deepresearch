"use client";

import { Pencil, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { api, errorText } from "@/lib/client/api";
import { formatDate, MODE_LABELS, sessionHref } from "@/lib/client/format";
import { ACTIVE_STATUSES, type SessionSummaryDTO } from "@/types/research";
import { RunActions } from "./research/run-actions";
import { StatusBadge } from "./status-badge";
import { Button } from "./ui/button";
import { EmptyState } from "./ui/card";
import { Dialog, DialogContent } from "./ui/dialog";
import { Input } from "./ui/form";

export function HistoryList({ sessions }: { sessions: SessionSummaryDTO[] }) {
  const router = useRouter();
  const [filter, setFilter] = React.useState("");
  const [renaming, setRenaming] = React.useState<SessionSummaryDTO | null>(null);
  const [deleting, setDeleting] = React.useState<SessionSummaryDTO | null>(null);
  const [title, setTitle] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  // Refresh while anything is still running so statuses stay current.
  const hasActive = sessions.some((s) => ACTIVE_STATUSES.includes(s.status));
  React.useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [hasActive, router]);

  const needle = filter.trim().toLowerCase();
  const visible = needle
    ? sessions.filter((s) => `${s.title} ${s.query}`.toLowerCase().includes(needle))
    : sessions;

  async function mutate(request: () => Promise<unknown>, success: string, close: () => void) {
    setBusy(true);
    try {
      await request();
      toast.success(success);
      close();
      router.refresh();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  if (sessions.length === 0) {
    return (
      <EmptyState title="No research yet" description="Your sessions and reports will be kept here.">
        <Button asChild className="mt-2">
          <Link href="/">Start researching</Link>
        </Button>
      </EmptyState>
    );
  }

  return (
    <>
      <div className="relative mb-4">
        <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
        <Input
          aria-label="Search history"
          placeholder="Search history"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="pl-9"
        />
      </div>

      {visible.length === 0 ? (
        <EmptyState title="Nothing matches" />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {visible.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 p-3">
              <Link href={sessionHref(s)} className="min-w-48 flex-1">
                <span className="block text-sm font-medium hover:underline">{s.title}</span>
                <span className="line-clamp-1 text-xs text-muted-foreground">{s.query}</span>
                <span className="text-xs text-muted-foreground">
                  {formatDate(s.createdAt)} · {MODE_LABELS[s.mode].name} · {s.sourceCount} sources
                </span>
              </Link>
              <StatusBadge status={s.status} />
              <div className="flex items-center gap-1">
                {s.status !== "COMPLETED" && <RunActions id={s.id} status={s.status} onChange={() => router.refresh()} />}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Rename ${s.title}`}
                  onClick={() => {
                    setTitle(s.title);
                    setRenaming(s);
                  }}
                >
                  <Pencil />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Delete ${s.title}`} onClick={() => setDeleting(s)}>
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
        <DialogContent title="Rename research">
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void mutate(
                () => api(`/api/research/${renaming!.id}`, { method: "PATCH", body: { title } }),
                "Renamed",
                () => setRenaming(null),
              );
            }}
          >
            <Input aria-label="Title" value={title} maxLength={120} required onChange={(e) => setTitle(e.target.value)} />
            <Button type="submit" disabled={busy || !title.trim()} className="self-end">
              Save
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent title="Delete research?" description={`"${deleting?.title}" and its report and sources will be permanently removed.`}>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Keep
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() =>
                mutate(
                  () => api(`/api/research/${deleting!.id}`, { method: "DELETE" }),
                  "Deleted",
                  () => setDeleting(null),
                )
              }
            >
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
