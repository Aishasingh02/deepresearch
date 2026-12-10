"use client";

import { ArrowRight, ChevronDown, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { api, errorText } from "@/lib/client/api";
import { MODE_LABELS } from "@/lib/client/format";
import { cn } from "@/lib/utils";
import type { ResearchMode } from "@/types/research";
import { Button } from "./ui/button";
import { Label, Select, Textarea } from "./ui/form";

const SUGGESTIONS = [
  "Compare the latest open-source LLMs based on benchmarks, licensing, inference cost, and deployment requirements.",
  "What is the current evidence on the effects of four-day work weeks on productivity and wellbeing?",
  "Compare managed PostgreSQL providers on pricing, scaling limits, and backup guarantees.",
  "What are the main approaches to grid-scale energy storage, and how do their costs compare?",
];

interface Props {
  signedIn: boolean;
  initialQuery: string;
  defaultMode: ResearchMode;
  defaultInstructions: string;
}

export function ResearchComposer({ signedIn, initialQuery, defaultMode, defaultInstructions }: Props) {
  const router = useRouter();
  const [query, setQuery] = React.useState(initialQuery);
  const [mode, setMode] = React.useState<ResearchMode>(defaultMode);
  const [depth, setDepth] = React.useState("");
  const [instructions, setInstructions] = React.useState(defaultInstructions);
  const [showOptions, setShowOptions] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const input = React.useRef<HTMLTextAreaElement>(null);

  async function submit(event?: React.FormEvent) {
    event?.preventDefault();
    const text = query.trim();
    if (text.length < 8) {
      toast.error("Describe what you want researched.");
      input.current?.focus();
      return;
    }
    if (!signedIn) {
      router.push(`/login?callbackUrl=${encodeURIComponent(`/?q=${encodeURIComponent(text)}`)}`);
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ id: string; startError: string | null }>("/api/research", {
        method: "POST",
        body: { query: text, instructions, mode, depth: depth ? Number(depth) : null },
      });
      if (result.startError) toast.error(result.startError);
      router.push(`/research/${result.id}`);
      router.refresh();
    } catch (error) {
      toast.error(errorText(error));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <form onSubmit={submit} className="rounded-2xl border bg-card p-3 shadow-sm focus-within:border-ring">
        <label htmlFor="query" className="sr-only">
          Research question
        </label>
        <textarea
          id="query"
          ref={input}
          value={query}
          maxLength={2000}
          rows={3}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void submit();
          }}
          placeholder="What do you want to find out?"
          className="w-full resize-none bg-transparent p-2 text-base leading-relaxed placeholder:text-muted-foreground focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <fieldset className="flex gap-1 rounded-lg bg-muted p-1">
            <legend className="sr-only">Research mode</legend>
            {(Object.keys(MODE_LABELS) as ResearchMode[]).map((id) => (
              <label
                key={id}
                title={MODE_LABELS[id].hint}
                className={cn(
                  "cursor-pointer rounded-md px-3 py-1 text-sm text-muted-foreground has-focus-visible:outline-2 has-focus-visible:outline-ring",
                  mode === id && "bg-card font-medium text-foreground shadow-sm",
                )}
              >
                <input type="radio" name="mode" value={id} checked={mode === id} onChange={() => setMode(id)} className="sr-only" />
                {MODE_LABELS[id].name}
              </label>
            ))}
          </fieldset>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" aria-expanded={showOptions} onClick={() => setShowOptions((v) => !v)}>
              Options
              <ChevronDown className={cn("transition-transform", showOptions && "rotate-180")} />
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <ArrowRight />}
              Research
            </Button>
          </div>
        </div>

        {showOptions && (
          <div className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-[12rem_1fr] animate-in fade-in-0">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="depth">Research rounds</Label>
              <Select id="depth" value={depth} onChange={(e) => setDepth(e.target.value)}>
                <option value="">Set by mode</option>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    Up to {n}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="instructions">Instructions</Label>
              <Textarea
                id="instructions"
                value={instructions}
                maxLength={2000}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="For example: focus on 2026 sources, prefer official documentation, write for a technical audience."
              />
            </div>
          </div>
        )}
      </form>

      <p className="-mt-4 text-center text-xs text-muted-foreground">
        {MODE_LABELS[mode].hint}. Press Ctrl+Enter to start.
      </p>

      <div>
        <h2 className="mb-2 text-xs font-medium text-muted-foreground">Try one of these</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {SUGGESTIONS.map((topic) => (
            <li key={topic}>
              <button
                type="button"
                onClick={() => {
                  setQuery(topic);
                  input.current?.focus();
                }}
                className="h-full w-full rounded-lg border bg-card p-3 text-left text-sm text-muted-foreground transition-colors hover:border-ring hover:text-foreground"
              >
                {topic}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
