"use client";

import { Check, Circle, CircleAlert, CircleSlash, FileText, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { formatCount, formatDuration, MODE_LABELS, STAGES } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import type { SessionDetailDTO, TaskStatus } from "@/types/research";
import { StatusBadge } from "../status-badge";
import { Button } from "../ui/button";
import { Card, CardTitle, Progress } from "../ui/card";
import { ActivityLog } from "./activity-log";
import { Markdown } from "./markdown";
import { RunActions } from "./run-actions";
import { SourceDialog } from "./source-dialog";
import { SourceList } from "./source-list";
import { useResearchStream } from "./use-research-stream";

const TASK_ICONS: Record<TaskStatus, React.ReactNode> = {
  PENDING: <Circle className="size-3.5 text-muted-foreground" />,
  RUNNING: <Loader2 className="size-3.5 animate-spin text-primary" />,
  COMPLETED: <Check className="size-3.5 text-success" />,
  FAILED: <CircleAlert className="size-3.5 text-destructive" />,
  SKIPPED: <CircleSlash className="size-3.5 text-muted-foreground" />,
};

const ASPECT_TONE = { covered: "text-success", partial: "text-warning", missing: "text-muted-foreground" };

/** A range, because the agent decides after each round whether to search again. */
function remainingSteps(session: SessionDetailDTO): string {
  if (session.status === "COMPLETED") return "None";
  const index = session.stage ? STAGES.findIndex((s) => s.id === session.stage) : -1;
  const writing = STAGES.findIndex((s) => s.id === "SYNTHESIZE");
  if (session.stopReason || index >= writing) {
    return String(index >= writing ? STAGES.length - index : STAGES.length - writing);
  }
  const min = STAGES.length - index - 1;
  const roundsLeft = Math.max(0, session.limits.maxIterations - session.iteration - 1);
  return roundsLeft > 0 ? `${min} to ${min + roundsLeft * 3}` : String(min);
}

function Metric({ label, value, detail, percent }: { label: string; value: string; detail?: string; percent?: number }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums">{value}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      {percent !== undefined && <Progress value={percent} label={label} className="mt-2" />}
    </div>
  );
}

export function ResearchDashboard({ initial }: { initial: SessionDetailDTO }) {
  const router = useRouter();
  const { session, events, draft, reconnecting, reconnect, active } = useResearchStream(initial);
  const [inspecting, setInspecting] = React.useState<number | null>(null);
  const previousStatus = React.useRef(initial.status);

  React.useEffect(() => {
    if (previousStatus.current === session.status) return;
    previousStatus.current = session.status;
    if (session.status === "COMPLETED") {
      toast.success("Your report is ready");
      router.push(`/research/${session.id}/report`);
    }
    router.refresh();
  }, [session.status, session.id, router]);

  const { plan, coverage, usage, limits } = session;
  const stageIndex = STAGES.findIndex((s) => s.id === session.stage);
  const done = session.status === "COMPLETED";
  const rounds = [...new Set(session.tasks.map((t) => t.iteration))].sort((a, b) => a - b);
  const tokens = usage.inputTokens + usage.outputTokens;
  const toolCalls = usage.searchCalls + usage.extractCalls;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="font-serif text-2xl font-semibold tracking-tight">{session.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{session.query}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <StatusBadge status={session.status} />
            <span>{MODE_LABELS[session.mode].name} research</span>
            {reconnecting && <span className="text-warning">Reconnecting to live updates…</span>}
          </div>
        </div>
        <div className="flex gap-2">
          {done && (
            <Button asChild size="sm">
              <Link href={`/research/${session.id}/report`}>
                <FileText />
                View report
              </Link>
            </Button>
          )}
          <RunActions id={session.id} status={session.status} onChange={reconnect} />
        </div>
      </header>

      {session.errorMessage && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-card p-3 text-sm">
          <span className="font-medium text-destructive">{session.errorMessage}</span>
          <span className="text-muted-foreground"> Completed work is saved. Resume to continue from where it stopped.</span>
        </p>
      )}

      <Card className="p-3">
        <ol className="grid grid-cols-4 gap-2 md:grid-cols-8" aria-label="Research stages">
          {STAGES.map((stage, i) => {
            const state = done || i < stageIndex ? "done" : i === stageIndex ? "current" : "todo";
            return (
              <li key={stage.id} aria-current={state === "current" ? "step" : undefined} className="flex flex-col gap-1.5">
                <span
                  className={cn(
                    "h-1 rounded-full bg-muted",
                    state === "done" && "bg-primary",
                    state === "current" && "bg-primary/60",
                    state === "current" && active && "animate-pulse",
                  )}
                />
                <span className={cn("text-xs text-muted-foreground", state === "current" && "font-semibold text-foreground")}>
                  {stage.label}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">
          Round {Math.min(session.iteration + (session.stopReason || done ? 0 : 1), limits.maxIterations) || 1} of up to{" "}
          {limits.maxIterations}. Estimated steps remaining: {remainingSteps(session)}.
        </p>
      </Card>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Sources" value={String(session.sources.length)} detail={`limit ${limits.maxSources}`} />
        <Metric label="Findings" value={String(session.findings.length)} detail="with verified quotes" />
        <Metric
          label="Coverage"
          value={coverage ? `${coverage.overall}%` : "…"}
          detail={coverage ? "of aspects" : "after round 1"}
          percent={coverage?.overall ?? 0}
        />
        <Metric
          label="Search calls"
          value={`${toolCalls} / ${limits.maxToolCalls}`}
          detail={`${formatCount(tokens)} of ${formatCount(limits.maxTokens)} tokens · ${formatDuration(usage.activeMs)}`}
          percent={(toolCalls / limits.maxToolCalls) * 100}
        />
      </div>

      {draft && active && (
        <Card>
          <CardTitle className="mb-1">Draft report</CardTitle>
          <p className="mb-4 text-xs text-warning">Citations in this draft have not been verified yet.</p>
          <Markdown>{draft}</Markdown>
        </Card>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardTitle>Research plan</CardTitle>
            {!plan ? (
              <p className="mt-2 text-sm text-muted-foreground">
                {active ? "Working out what needs to be investigated…" : "No plan was created."}
              </p>
            ) : (
              <>
                <p className="mt-2 text-sm">{plan.objective}</p>
                {plan.sourceStrategy && <p className="mt-1 text-xs text-muted-foreground">Sources: {plan.sourceStrategy}</p>}
                <ul className="mt-3 flex flex-col gap-2">
                  {plan.aspects.map((aspect) => {
                    const status = coverage?.aspects.find((a) => a.aspectId === aspect.id);
                    return (
                      <li key={aspect.id} className="rounded-lg border p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium">{aspect.name}</span>
                          {status && (
                            <span className={cn("shrink-0 text-xs capitalize", ASPECT_TONE[status.status])}>
                              {status.status} · {status.domainCount} {status.domainCount === 1 ? "domain" : "domains"}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">{status?.note || aspect.description}</p>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </Card>

          {rounds.length > 0 && (
            <Card>
              <CardTitle>Searches</CardTitle>
              {rounds.map((round) => (
                <div key={round} className="mt-3">
                  <p className="text-xs font-medium text-muted-foreground">{round === 1 ? "Initial plan" : `Follow-up round ${round}`}</p>
                  <ul className="mt-1.5 flex flex-col gap-1.5">
                    {session.tasks
                      .filter((t) => t.iteration === round)
                      .map((task) => (
                        <li key={task.key} className="flex items-start gap-2 text-sm">
                          <span className="mt-1" aria-label={task.status.toLowerCase()}>
                            {TASK_ICONS[task.status]}
                          </span>
                          <span className="min-w-0">
                            {task.query}
                            <span className="block text-xs text-muted-foreground">
                              {task.error ?? (task.status === "COMPLETED" ? `${task.resultCount} results` : task.purpose)}
                            </span>
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </Card>
          )}

          {coverage && (coverage.gaps.length > 0 || coverage.contradictions.length > 0) && (
            <Card>
              <CardTitle>Open questions</CardTitle>
              <ul className="mt-2 list-disc pl-5 text-sm text-muted-foreground">
                {coverage.gaps.map((gap) => (
                  <li key={gap}>{gap}</li>
                ))}
                {coverage.contradictions.map((c) => (
                  <li key={c.topic}>
                    <span className="font-medium text-warning">Conflict:</span> {c.topic}. {c.description}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {session.findings.length > 0 && (
            <Card>
              <CardTitle>Latest findings</CardTitle>
              <ul className="mt-2 flex flex-col gap-2 text-sm">
                {session.findings.slice(-8).reverse().map((f) => (
                  <li key={f.id}>
                    {f.claim}{" "}
                    {f.evidence.map((e) => (
                      <button
                        key={e.sourceRef}
                        type="button"
                        onClick={() => setInspecting(e.sourceRef)}
                        className="mr-1 rounded bg-accent px-1 text-xs font-semibold text-accent-foreground"
                      >
                        S{e.sourceRef}
                      </button>
                    ))}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <Card>
            <CardTitle className="mb-3">Activity</CardTitle>
            <ActivityLog events={events} className="max-h-80" />
          </Card>
          <section>
            <h2 className="mb-2 text-sm font-semibold">Sources discovered</h2>
            <div className="max-h-[36rem] overflow-y-auto">
              <SourceList sources={session.sources} onInspect={setInspecting} />
            </div>
          </section>
        </div>
      </div>

      <SourceDialog sessionId={session.id} sourceRef={inspecting} onClose={() => setInspecting(null)} />
    </div>
  );
}
