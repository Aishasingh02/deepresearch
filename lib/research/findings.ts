import { createHash } from "node:crypto";
import { quoteAppearsIn } from "../citations/text";
import { sanitizeText } from "../security/untrusted";
import type { AgentFinding, AgentSource } from "./model";
import { keywords } from "./sources";

const MAX_FINDINGS = 250;

function similarity(a: string, b: string): number {
  const left = new Set(keywords(a));
  const right = new Set(keywords(b));
  const shared = [...left].filter((w) => right.has(w)).length;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
}

const numbersIn = (text: string) => (text.match(/\d+(\.\d+)?/g) ?? []).sort().join(",");

export interface RawFinding {
  aspectId: string;
  claim: string;
  evidence: { sourceRef: number; quote: string }[];
}

/**
 * Keeps only findings whose quotes really appear in the named source, then merges
 * restatements of the same claim so their sources accumulate.
 */
export function mergeFindings(
  existing: AgentFinding[],
  raw: RawFinding[],
  sources: AgentSource[],
  aspectIds: Set<string>,
): { findings: AgentFinding[]; rejected: number } {
  const byRef = new Map(sources.map((s) => [s.ref, s]));
  const findings = existing.map((f) => ({ ...f, evidence: [...f.evidence] }));
  let rejected = 0;

  for (const item of raw) {
    const claim = sanitizeText(item.claim, 600).replace(/\s+/g, " ");
    const evidence = item.evidence
      .map((e) => ({ sourceRef: e.sourceRef, quote: sanitizeText(e.quote, 800) }))
      .filter((e) => {
        const source = byRef.get(e.sourceRef);
        return source !== undefined && quoteAppearsIn(e.quote, source.content);
      });
    if (!claim || evidence.length === 0) {
      rejected++;
      continue;
    }

    // Claims that differ in any number stay separate: they may contradict each other.
    const match = findings.find((f) => numbersIn(f.claim) === numbersIn(claim) && similarity(f.claim, claim) >= 0.8);
    if (!match && findings.length >= MAX_FINDINGS) continue;
    const target: AgentFinding = match ?? {
      key: createHash("sha256").update(claim.toLowerCase()).digest("hex").slice(0, 24),
      aspectId: aspectIds.has(item.aspectId) ? item.aspectId : null,
      claim,
      evidence: [],
    };
    if (!match) findings.push(target);
    for (const e of evidence) {
      if (!target.evidence.some((x) => x.sourceRef === e.sourceRef)) target.evidence.push(e);
    }
  }
  return { findings, rejected };
}
