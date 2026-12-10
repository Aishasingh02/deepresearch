"use client";

import { Activity, Copy, Download } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { plainClaim } from "@/lib/citations/plain";
import { api } from "@/lib/client/api";
import { formatCount, formatDate, formatDuration, MODE_LABELS } from "@/lib/client/format";
import type { EventDTO, SessionDetailDTO } from "@/types/research";
import { Button } from "../ui/button";
import { Card, EmptyState } from "../ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { ActivityLog } from "./activity-log";
import { Markdown } from "./markdown";
import { SourceDialog } from "./source-dialog";
import { SourceList } from "./source-list";

const WARNING_LABELS = {
  "uncited-figure": "Figure without citation",
  "figure-not-in-source": "Figure not found in source",
  "unsupported-claim": "Claim not confirmed",
  quote: "Quote not found",
};

function useEventHistory(sessionId: string, enabled: boolean) {
  const [events, setEvents] = React.useState<EventDTO[]>([]);
  React.useEffect(() => {
    if (!enabled) return;
    const seen = new Map<number, EventDTO>();
    const source = new EventSource(`/api/research/${sessionId}/events`);
    source.addEventListener("research", (m) => {
      const event = JSON.parse((m as MessageEvent).data) as EventDTO;
      seen.set(event.seq, event);
    });
    source.addEventListener("end", () => {
      source.close();
      setEvents([...seen.values()]);
    });
    return () => source.close();
  }, [sessionId, enabled]);
  return events;
}

export function ReportView({ session }: { session: SessionDetailDTO }) {
  const report = session.report!;
  const { validation } = report;
  const [inspecting, setInspecting] = React.useState<number | null>(null);
  const [tab, setTab] = React.useState("sources");
  const events = useEventHistory(session.id, tab === "activity");

  async function copy() {
    try {
      const { markdown } = await api<{ markdown: string }>(`/api/research/${session.id}/report`);
      await navigator.clipboard.writeText(`# ${session.title}\n\n${markdown}`);
      toast.success("Report copied as Markdown");
    } catch {
      toast.error("Could not copy the report");
    }
  }

  const removed = validation.removedUnknownCitations + validation.removedUrls;

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <article className="min-w-0">
        <header className="mb-6 border-b pb-5">
          <h1 className="font-serif text-3xl font-semibold tracking-tight">{session.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{session.query}</p>
          <p className="mt-3 text-xs text-muted-foreground">
            {formatDate(session.completedAt ?? session.createdAt)} · {MODE_LABELS[session.mode].name} ·{" "}
            {validation.citedSources} sources cited of {session.sources.length} read · {formatDuration(session.usage.activeMs)} ·{" "}
            {formatCount(session.usage.inputTokens + session.usage.outputTokens)} tokens
            {session.estimatedCostUsd !== null && ` · about $${session.estimatedCostUsd.toFixed(3)} in model usage`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2 print:hidden">
            <Button variant="outline" size="sm" onClick={copy}>
              <Copy />
              Copy
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href={`/api/research/${session.id}/report?format=md`}>
                <Download />
                Markdown
              </a>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/research/${session.id}`}>
                <Activity />
                Research details
              </Link>
            </Button>
          </div>
        </header>

        <Markdown sources={session.sources} onInspect={setInspecting}>
          {report.markdown}
        </Markdown>
      </article>

      <aside className="min-w-0 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto print:hidden">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="sources">Sources ({session.sources.length})</TabsTrigger>
            <TabsTrigger value="findings">Findings</TabsTrigger>
            <TabsTrigger value="checks">Checks ({validation.warnings.length})</TabsTrigger>
            <TabsTrigger value="activity">Activity</TabsTrigger>
          </TabsList>

          <TabsContent value="sources" className="mt-3">
            <SourceList sources={session.sources} onInspect={setInspecting} />
          </TabsContent>

          <TabsContent value="findings" className="mt-3">
            {session.findings.length === 0 ? (
              <EmptyState title="No verified findings" />
            ) : (
              <ul className="flex flex-col gap-2">
                {session.findings.map((f) => (
                  <li key={f.id} className="rounded-lg border bg-card p-3 text-sm">
                    <details>
                      <summary className="cursor-pointer">{f.claim}</summary>
                      {f.evidence.map((e) => (
                        <div key={e.sourceRef} className="mt-2 border-l-2 border-primary pl-2 text-xs">
                          <p className="text-muted-foreground">“{e.quote}”</p>
                          <button type="button" className="mt-1 text-primary hover:underline" onClick={() => setInspecting(e.sourceRef)}>
                            Source S{e.sourceRef}
                          </button>
                        </div>
                      ))}
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>

          <TabsContent value="checks" className="mt-3 flex flex-col gap-2">
            <Card className="p-3 text-xs text-muted-foreground">
              {validation.citationCount} citations checked against stored sources. {removed} invented or unknown links and
              citations removed. {validation.claimsChecked} statements compared with source text by the model. Automated
              checks can miss errors, so verify anything important at the source.
            </Card>
            {validation.warnings.map((w, i) => (
              <div key={i} className="rounded-lg border bg-card p-3 text-xs">
                <p className="font-semibold text-warning">{WARNING_LABELS[w.kind]}</p>
                <p className="mt-1">{plainClaim(w.text)}</p>
                <p className="mt-1 text-muted-foreground">{w.detail}</p>
              </div>
            ))}
            {validation.warnings.length === 0 && <EmptyState title="No problems detected" />}
          </TabsContent>

          <TabsContent value="activity" className="mt-3">
            <Card className="p-3">
              <ActivityLog events={events} />
            </Card>
          </TabsContent>
        </Tabs>
      </aside>

      <SourceDialog sessionId={session.id} sourceRef={inspecting} onClose={() => setInspecting(null)} />
    </div>
  );
}
