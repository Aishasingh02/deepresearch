import { STAGES } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import type { EventDTO } from "@/types/research";

/** Fields used across event types; each type fills only its own. */
interface Payload {
  aspects?: number;
  queries?: string[];
  query?: string;
  [field: string]: string | number | boolean | string[] | undefined;
}

function describe(event: EventDTO): { text: string; tone?: "bad" | "good" | "strong" } {
  const p = event.payload as Payload;
  switch (event.type) {
    case "run.queued":
      return { text: "Queued" };
    case "run.started":
      return { text: p.resumed ? "Resumed from the last completed step" : "Research started", tone: "strong" };
    case "run.completed":
      return { text: "Research completed", tone: "good" };
    case "run.failed":
      return { text: `Failed: ${p.message}`, tone: "bad" };
    case "run.cancelled":
      return { text: "Cancelled", tone: "bad" };
    case "stage.started":
      return { text: `${STAGES.find((s) => s.id === String(p.stage))?.label ?? p.stage}`, tone: "strong" };
    case "plan.created":
      return { text: `Plan ready: ${p.aspects} aspects, ${p.queries?.length ?? 0} searches` };
    case "task.started":
      return { text: `Searching: ${p.query}` };
    case "task.completed":
      return { text: `${p.results} results, ${p.newSources} new${p.cached ? " (cached)" : ""}: ${p.query}` };
    case "task.failed":
      return { text: `Search failed: ${p.query}. ${p.error}`, tone: "bad" };
    case "task.skipped":
      return { text: `Skipped (budget): ${p.query}` };
    case "source.added":
      return { text: `Source S${p.ref}: ${p.domain}` };
    case "pages.retrieved":
      return { text: `Retrieved full text for ${p.retrieved} of ${p.requested} pages` };
    case "findings.extracted":
      return { text: `${p.added} new findings (${p.total} total)${p.rejected ? `, ${p.rejected} rejected as unverifiable` : ""}` };
    case "coverage.assessed":
      return { text: `Round ${p.iteration}: ${p.overall}% coverage. ${p.reason}` };
    case "citations.validated":
      return { text: `Checked ${p.citations} citations across ${p.citedSources} sources, ${p.warnings} warnings` };
    case "report.completed":
      return { text: "Report saved", tone: "good" };
    case "warning":
      return { text: String(p.message), tone: "bad" };
    default:
      return { text: event.type };
  }
}

/** Newest first. Every line is an event the agent actually recorded. */
export function ActivityLog({ events, className }: { events: EventDTO[]; className?: string }) {
  if (events.length === 0) return <p className="text-sm text-muted-foreground">No activity recorded yet.</p>;
  return (
    <ol className={cn("flex flex-col gap-1.5 overflow-y-auto text-xs", className)} aria-label="Research activity">
      {[...events].reverse().map((event) => {
        const { text, tone } = describe(event);
        return (
          <li key={event.seq} className="flex gap-2">
            <time className="shrink-0 tabular-nums text-muted-foreground" dateTime={event.createdAt} suppressHydrationWarning>
              {new Date(event.createdAt).toLocaleTimeString([], { hour12: false })}
            </time>
            <span
              className={cn(
                "min-w-0 break-words text-muted-foreground",
                tone === "bad" && "text-destructive",
                tone === "good" && "text-success",
                tone === "strong" && "font-medium text-foreground",
              )}
            >
              {text}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
