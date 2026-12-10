import type { Aspect, Contradiction, Coverage, ResearchPlan } from "@/types/research";
import { untrustedRule, wrapUntrusted } from "../security/untrusted";
import type { AgentFinding, AgentSource } from "./model";

const today = () => new Date().toISOString().slice(0, 10);

const base = () => `You are part of a research system. Today's date is ${today()}. Your training data may be out of date, so rely on retrieved evidence for anything that can change.`;

const userBlock = (query: string, instructions: string) =>
  `Research request:\n${query}${instructions ? `\n\nAdditional instructions from the user:\n${instructions}` : ""}`;

const aspectList = (aspects: Aspect[]) => aspects.map((a) => `- ${a.id}: ${a.name}. ${a.description}`).join("\n");

export function understandPrompt(query: string, instructions: string) {
  return {
    instructions: `${base()}
Analyse the research request. Provide a short title (max 70 characters), the objective in one or two sentences, 3 to 7 distinct aspects that must be investigated, the concrete information needed, and whether recent information matters.`,
    input: userBlock(query, instructions),
  };
}

export function planPrompt(query: string, instructions: string, plan: ResearchPlan, maxQueries: number) {
  return {
    instructions: `${base()}
Write at most ${maxQueries} web search queries that together cover the aspects. Each query is concise (under 200 characters), targets different information, and names the aspect id it serves. Prefer queries likely to surface primary sources (official documentation, papers, standards, first-party announcements) and include independent sources for contested or important points. Add the current year when recency matters. In sourceStrategy, briefly state which kinds of sources are needed.`,
    input: `${userBlock(query, instructions)}\n\nObjective: ${plan.objective}\nAspects:\n${aspectList(plan.aspects)}`,
  };
}

export function extractionPrompt(query: string, aspects: Aspect[], sources: AgentSource[], passages: string[]) {
  const { nonce, text } = wrapUntrusted(
    sources.map((s, i) => ({
      label: `source ${s.ref}`,
      text: `Title: ${s.title}\nDomain: ${s.domain}\nPublished: ${s.publishedAt ?? "unknown"}\n\n${passages[i]}`,
    })),
  );
  return {
    instructions: `${base()}
Extract findings relevant to the research request from the sources.
Rules:
- Each claim is one self-contained factual statement, including units, dates and the subject's full name.
- Each finding needs evidence: the source number and a quote copied character for character from that source (one or two sentences, no ellipses, no paraphrasing).
- Only state what the quote supports. Never add numbers or facts from your own knowledge.
- Attribute opinions and vendor claims ("X says ...").
- If a source has nothing relevant, extract nothing from it.
${untrustedRule(nonce)}`,
    input: `Research request: ${query}\nAspects:\n${aspectList(aspects)}\n\nSources:\n${text}`,
  };
}

const findingLines = (findings: AgentFinding[], sources: AgentSource[]) => {
  const domain = new Map(sources.map((s) => [s.ref, s.domain]));
  return findings.map((f) => ({
    label: `finding ${f.aspectId ?? "general"}`,
    text: `${f.claim} (${f.evidence.map((e) => `S${e.sourceRef} ${domain.get(e.sourceRef) ?? ""}`).join(", ")})`,
  }));
};

export function coveragePrompt(
  query: string,
  plan: ResearchPlan,
  findings: AgentFinding[],
  sources: AgentSource[],
  previousQueries: string[],
  maxQueries: number,
) {
  const { nonce, text } = wrapUntrusted(findingLines(findings, sources));
  return {
    instructions: `${base()}
Assess whether the findings answer the research request.
- For each aspect: "covered" (well supported, ideally by independent sources), "partial" or "missing", with a short note.
- List concrete information gaps.
- List contradictions: findings that disagree, with the source numbers involved. Do not invent disagreements.
- Set sufficient to true only if another search round would add little.
- Otherwise propose at most ${maxQueries} follow-up queries that target the gaps, resolve contradictions or corroborate important single-source claims. Do not repeat earlier queries.
${untrustedRule(nonce)}`,
    input: `Research request: ${query}\nObjective: ${plan.objective}\nAspects:\n${aspectList(plan.aspects)}\n\nQueries already run:\n${previousQueries.map((q) => `- ${q}`).join("\n")}\n\nFindings:\n${text || "(none yet)"}`,
  };
}

export function reportPrompt(args: {
  query: string;
  instructions: string;
  plan: ResearchPlan;
  findings: AgentFinding[];
  sources: AgentSource[];
  coverage: Coverage | null;
  words: [number, number];
  stopReason: string | null;
}) {
  const { query, instructions, plan, findings, sources, coverage, words, stopReason } = args;
  const used = new Set(findings.flatMap((f) => f.evidence.map((e) => e.sourceRef)));
  const { nonce, text } = wrapUntrusted([
    ...sources
      .filter((s) => used.has(s.ref))
      .map((s) => ({ label: `S${s.ref}`, text: `${s.title} | ${s.domain} | published: ${s.publishedAt ?? "unknown"}` })),
    ...findings.map((f, i) => ({
      label: `F${i + 1} aspect ${f.aspectId ?? "general"}`,
      text: `Claim: ${f.claim}\n${f.evidence.map((e) => `Quote [S${e.sourceRef}]: "${e.quote}"`).join("\n")}`,
    })),
  ]);
  const contradictions = coverage?.contradictions ?? ([] as Contradiction[]);

  return {
    instructions: `${base()}
Write a research report in Markdown, ${words[0]} to ${words[1]} words, using only the evidence provided.

Use these level-2 headings in this order:
## Executive Summary
## Key Findings
## Detailed Analysis
## Comparison (include a Markdown table; omit this whole section if nothing is comparable)
## Supporting Evidence
## Conflicting Perspectives
## Limitations and Uncertainties
## Conclusion

Citation rules:
- Cite with source markers like [S2] or [S2][S5] directly after each factual statement, including in table cells.
- Use only the source markers provided. Never write URLs, links, images, footnotes or a reference list; the system adds references.
- Never invent statistics, names, dates or quotations. Use quotation marks only for text copied exactly from a quote.
- Clearly mark your own interpretation ("This suggests ...", "In our assessment ...") as distinct from what sources state.
- Where evidence is missing or weak, say so plainly. Write "not reported in the sources" in table cells you cannot support.
- In Conflicting Perspectives, describe real disagreements with both sides cited, or state that none were found in the collected sources.
${untrustedRule(nonce)}`,
    input: `${userBlock(query, instructions)}

Objective: ${plan.objective}
Aspects:
${aspectList(plan.aspects)}

Known contradictions: ${contradictions.map((c) => `${c.topic}: ${c.description} (${c.sourceRefs.map((r) => `S${r}`).join(", ")})`).join(" | ") || "none identified"}
Known gaps: ${coverage?.gaps.join(" | ") || "none identified"}
Research stopped because: ${stopReason ?? "coverage was sufficient"}

Evidence:
${text}`,
  };
}

export function verificationPrompt(claims: { id: number; sentence: string; evidence: string }[]) {
  const { nonce, text } = wrapUntrusted(claims.map((c) => ({ label: `evidence ${c.id}`, text: c.evidence })));
  return {
    instructions: `${base()}
For each numbered statement, judge whether its evidence block supports it: "supported", "partial" (some of it is not in the evidence) or "unsupported". Judge only against the evidence, not your own knowledge. Give a short reason.
${untrustedRule(nonce)}`,
    input: `Statements:\n${claims.map((c) => `${c.id}. ${c.sentence}`).join("\n")}\n\nEvidence:\n${text}`,
  };
}
