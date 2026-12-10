import type { SearchResult } from "../search/types";
import { looksLikeInjection, sanitizeText } from "../security/untrusted";
import { domainOf, parsePublicUrl, urlHash } from "../security/url";
import type { SourceCandidate } from "./model";

export const MAX_SOURCE_CONTENT = 24_000;

const STOP_WORDS = new Set(
  "the and for with that this from what which are was were has have how does about into over their its latest best compare based between".split(" "),
);

export function keywords(text: string): string[] {
  return [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].filter((w) => !STOP_WORDS.has(w));
}

/**
 * A rough signal for ordering and for the user to weigh. It looks only at the
 * domain and metadata, and says nothing about whether a claim is true.
 */
export function assessQuality(url: URL, publishedAt: string | null, content: string): { score: number; signals: string[] } {
  const host = domainOf(url);
  const signals: string[] = [];
  let score = 0.5;
  const add = (delta: number, label: string) => {
    score += delta;
    signals.push(label);
  };

  if (/\.(gov|mil)(\.[a-z]{2})?$/.test(host)) add(0.3, "Government domain");
  else if (/\.edu(\.[a-z]{2})?$|\.ac\.[a-z]{2}$/.test(host)) add(0.25, "Academic domain");
  if (/(^|\.)(arxiv\.org|nature\.com|science\.org|acm\.org|ieee\.org|nih\.gov|springer\.com|aclanthology\.org|openreview\.net)$/.test(host))
    add(0.25, "Research publisher or preprint archive");
  if (/^(docs|developer|developers)\./.test(host) || /(^|\.)(github\.com|huggingface\.co)$/.test(host))
    add(0.15, "Documentation or project host");
  if (/(^|\.)(reddit\.com|quora\.com|medium\.com|substack\.com|pinterest\.com|facebook\.com|tiktok\.com|x\.com)$/.test(host))
    add(-0.2, "User-generated content");
  if (url.protocol === "http:") add(-0.1, "Not served over HTTPS");
  if (publishedAt) add(0.05, "Has publication date");
  if (content.length < 500) add(-0.1, "Very little page text");
  if (looksLikeInjection(content)) add(-0.4, "Contains text that tries to instruct AI systems");

  return { score: Math.round(Math.min(1, Math.max(0, score)) * 100) / 100, signals };
}

/** Picks the paragraphs most related to the question, keeping them in page order. */
export function selectPassages(content: string, terms: string[], maxChars: number): string {
  if (content.length <= maxChars) return content;
  const paragraphs = content.split(/\n{2,}/).flatMap((p) => p.match(/[\s\S]{1,1500}/g) ?? []);
  const ranked = paragraphs
    .map((text, index) => {
      const lower = text.toLowerCase();
      const hits = terms.reduce((n, t) => n + (lower.includes(t) ? 1 : 0), 0);
      const numbers = /\d/.test(text) ? 0.5 : 0;
      return { text, index, score: hits + numbers + (index < 3 ? 1 : 0) };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const chosen: typeof ranked = [];
  let size = 0;
  for (const p of ranked) {
    if (size + p.text.length > maxChars) continue;
    chosen.push(p);
    size += p.text.length + 2;
  }
  return chosen.sort((a, b) => a.index - b.index).map((p) => p.text).join("\n\n");
}

export function toCandidate(result: SearchResult, terms: string[]): SourceCandidate | null {
  const url = parsePublicUrl(result.url);
  if (!url) return null;
  url.hash = "";
  const content = selectPassages(sanitizeText(result.content ?? result.snippet, 200_000), terms, MAX_SOURCE_CONTENT);
  const publishedAt = result.publishedAt ? sanitizeText(result.publishedAt, 40) : null;
  const quality = assessQuality(url, publishedAt, content);
  return {
    url: url.href,
    urlHash: urlHash(url),
    domain: domainOf(url),
    title: sanitizeText(result.title, 300) || domainOf(url),
    publishedAt,
    excerpt: sanitizeText(result.snippet || content, 600),
    content,
    relevanceScore: result.score,
    qualityScore: quality.score,
    qualitySignals: quality.signals,
  };
}
