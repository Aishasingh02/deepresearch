"use client";

import { ExternalLink } from "lucide-react";
import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import type { SourceDTO } from "@/types/research";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { ExternalSourceLink } from "./source-dialog";

function Citation({ source, number, onInspect }: { source: SourceDTO; number: number; onInspect?: (ref: number) => void }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`Citation ${number}: ${source.title}`}
        className="ml-0.5 inline-flex -translate-y-0.5 items-center rounded bg-accent px-1 text-[0.7em] font-semibold leading-snug text-accent-foreground no-underline hover:ring-1 hover:ring-ring"
      >
        {number}
      </PopoverTrigger>
      <PopoverContent>
        <p className="font-medium">{source.title}</p>
        <p className="text-xs text-muted-foreground">
          {source.domain}
          {source.publishedAt ? ` · ${source.publishedAt}` : ""}
        </p>
        <p className="mt-2 line-clamp-4 text-xs text-muted-foreground">{source.excerpt}</p>
        <div className="mt-3 flex items-center gap-3 text-xs font-medium text-primary">
          <ExternalSourceLink url={source.url} className="inline-flex items-center gap-1 hover:underline">
            Open source <ExternalLink className="size-3" />
          </ExternalSourceLink>
          {onInspect && (
            <button type="button" className="hover:underline" onClick={() => onInspect(source.ref)}>
              View evidence
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Report content is derived from untrusted pages: raw HTML is skipped, output is
 * sanitised, images are never loaded and links open without referrer access.
 */
export const Markdown = React.memo(function Markdown({
  children,
  sources = [],
  onInspect,
}: {
  children: string;
  sources?: SourceDTO[];
  onInspect?: (ref: number) => void;
}) {
  const byNumber = new Map(sources.filter((s) => s.citationNumber).map((s) => [s.citationNumber!, s]));
  const components: Components = {
    a({ href, children }) {
      const text = React.Children.toArray(children).join("");
      const citation = /^\[(\d+)\]$/.exec(text);
      const source = citation ? byNumber.get(Number(citation[1])) : undefined;
      if (source) return <Citation source={source} number={Number(citation![1])} onInspect={onInspect} />;
      if (!href || !/^https?:\/\//i.test(href)) return <>{children}</>;
      return <ExternalSourceLink url={href}>{children}</ExternalSourceLink>;
    },
    img: () => null,
    table: ({ children }) => (
      <div className="overflow-x-auto">
        <table>{children}</table>
      </div>
    ),
  };

  return (
    <div className="report prose prose-sm sm:prose-base max-w-none">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize, rehypeHighlight]}
        components={components}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
