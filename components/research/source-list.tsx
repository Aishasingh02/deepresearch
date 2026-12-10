"use client";

import { ExternalLink, FileSearch } from "lucide-react";
import type { SourceDTO } from "@/types/research";
import { formatDate } from "@/lib/client/format";
import { Button } from "../ui/button";
import { EmptyState, Progress } from "../ui/card";
import { ExternalSourceLink } from "./source-dialog";

export function SourceList({ sources, onInspect }: { sources: SourceDTO[]; onInspect: (ref: number) => void }) {
  if (sources.length === 0) {
    return <EmptyState title="No sources yet" description="Sources appear here as searches return them." />;
  }
  const ordered = [...sources].sort(
    (a, b) => (a.citationNumber ?? Infinity) - (b.citationNumber ?? Infinity) || a.ref - b.ref,
  );
  return (
    <ul className="flex flex-col gap-2">
      {ordered.map((s) => (
        <li key={s.ref} className="rounded-lg border bg-card p-3">
          <div className="flex items-start gap-2">
            <span className="mt-0.5 shrink-0 rounded bg-accent px-1.5 text-xs font-semibold text-accent-foreground">
              {s.citationNumber ?? `S${s.ref}`}
            </span>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-medium">{s.title}</p>
              <p className="truncate text-xs text-muted-foreground" title={s.url}>
                {s.domain}
                {s.publishedAt ? ` · ${s.publishedAt}` : ""} · retrieved {formatDate(s.retrievedAt)}
              </p>
            </div>
          </div>
          <p className="mt-2 line-clamp-3 text-xs text-muted-foreground">{s.excerpt}</p>
          <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <span className="shrink-0">Relevance {Math.round(s.relevanceScore * 100)}%</span>
            <Progress value={s.relevanceScore * 100} label="Search relevance" className="flex-1" />
          </div>
          {s.qualitySignals.length > 0 && (
            <p className="mt-1.5 text-xs text-muted-foreground" title="Automatic hints from the address and metadata. Not a judgement of accuracy.">
              Hints: {s.qualitySignals.join(", ")}
            </p>
          )}
          <div className="mt-2 flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => onInspect(s.ref)}>
              <FileSearch />
              Evidence
            </Button>
            <Button asChild variant="ghost" size="sm">
              <ExternalSourceLink url={s.url}>
                <ExternalLink />
                Open
              </ExternalSourceLink>
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
