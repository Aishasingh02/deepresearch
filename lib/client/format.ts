import type { ResearchMode, ResearchStage, SessionStatus } from "@/types/research";

export const MODE_LABELS: Record<ResearchMode, { name: string; hint: string }> = {
  QUICK: { name: "Quick", hint: "One round, a few sources" },
  STANDARD: { name: "Standard", hint: "Up to 3 rounds, claim checks" },
  DEEP: { name: "Deep", hint: "Up to 5 rounds, many sources" },
};

export const STAGES: { id: ResearchStage; label: string }[] = [
  { id: "UNDERSTAND", label: "Understand" },
  { id: "PLAN", label: "Plan" },
  { id: "SEARCH", label: "Search" },
  { id: "EXTRACT", label: "Extract" },
  { id: "EVALUATE", label: "Evaluate" },
  { id: "SYNTHESIZE", label: "Write" },
  { id: "VALIDATE", label: "Verify" },
  { id: "PUBLISH", label: "Publish" },
];

export const STATUS_LABELS: Record<SessionStatus, { label: string; className: string }> = {
  DRAFT: { label: "Not started", className: "text-muted-foreground" },
  QUEUED: { label: "Queued", className: "text-warning" },
  RUNNING: { label: "Researching", className: "text-primary" },
  COMPLETED: { label: "Completed", className: "text-success" },
  FAILED: { label: "Failed", className: "text-destructive" },
  CANCELLED: { label: "Cancelled", className: "text-muted-foreground" },
  INTERRUPTED: { label: "Interrupted", className: "text-warning" },
};

// A fixed locale and time zone keep server and browser rendering identical.
export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const formatCount = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : String(n));

export const formatDuration = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

export const sessionHref = (session: { id: string; status: SessionStatus }) =>
  session.status === "COMPLETED" ? `/research/${session.id}/report` : `/research/${session.id}`;
