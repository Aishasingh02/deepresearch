"use client";

import { ExternalLink } from "lucide-react";
import * as React from "react";
import { api, errorText } from "@/lib/client/api";
import { formatDate } from "@/lib/client/format";
import { Skeleton } from "../ui/card";
import { Dialog, DialogContent } from "../ui/dialog";

interface SourceEvidence {
  ref: number;
  url: string;
  title: string;
  domain: string;
  publishedAt: string | null;
  retrievedAt: string;
  content: string;
  evidence: { claim: string; quote: string }[];
}

export function ExternalSourceLink({ url, children, className }: { url: string; children: React.ReactNode; className?: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer nofollow" className={className}>
      {children}
    </a>
  );
}

function Evidence({ sessionId, sourceRef }: { sessionId: string; sourceRef: number }) {
  const [data, setData] = React.useState<SourceEvidence | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api<{ source: SourceEvidence }>(`/api/research/${sessionId}/sources/${sourceRef}`)
      .then((r) => setData(r.source))
      .catch((e) => setError(errorText(e)));
  }, [sessionId, sourceRef]);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!data) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
      <div>
        <ExternalSourceLink url={data.url} className="inline-flex items-start gap-1.5 text-sm font-medium text-primary hover:underline">
          {data.title}
          <ExternalLink className="mt-0.5 size-3.5 shrink-0" />
        </ExternalSourceLink>
        <p className="mt-1 break-all text-xs text-muted-foreground">{data.url}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {data.publishedAt ? `Published ${data.publishedAt}. ` : "No publication date. "}
          Retrieved {formatDate(data.retrievedAt)}.
        </p>
      </div>

      <section>
        <h3 className="mb-2 text-xs font-semibold">Evidence used from this source</h3>
        {data.evidence.length === 0 ? (
          <p className="text-sm text-muted-foreground">No findings were extracted from this source.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {data.evidence.map((e, i) => (
              <li key={i} className="rounded-lg border p-3 text-sm">
                <p className="text-xs font-medium text-muted-foreground">Quoted from the page</p>
                <blockquote className="mt-1 border-l-2 border-primary pl-2">{e.quote}</blockquote>
                <p className="mt-2 text-xs font-medium text-muted-foreground">Model&apos;s summary</p>
                <p className="mt-0.5">{e.claim}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="text-sm">
        <summary className="cursor-pointer text-xs font-semibold">Retrieved page text</summary>
        <p className="mt-2 max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{data.content}</p>
      </details>
    </div>
  );
}

export function SourceDialog({
  sessionId,
  sourceRef,
  onClose,
}: {
  sessionId: string;
  sourceRef: number | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={sourceRef !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent title={`Source S${sourceRef}`} className="max-w-2xl">
        {sourceRef !== null && <Evidence key={sourceRef} sessionId={sessionId} sourceRef={sourceRef} />}
      </DialogContent>
    </Dialog>
  );
}
