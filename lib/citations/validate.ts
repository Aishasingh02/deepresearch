// Deterministic checks on the model's draft. The model cites sources as [S3];
// anything it should not have written (URLs, unknown ids, own numbering) is removed.
import type { CitationValidation } from "@/types/research";
import { dedupeKey, parsePublicUrl } from "../security/url";
import { plainClaim } from "./plain";
import { quoteAppearsIn } from "./text";

export interface CitableSource {
  ref: number;
  url: string;
  title: string;
  domain: string;
  publishedAt: string | null;
  retrievedAt: string;
  content: string;
}

export interface CitedSentence {
  sentence: string;
  refs: number[];
  hasFigures: boolean;
}

export interface ValidatedDraft {
  /** Cleaned Markdown that still uses [S#] markers. */
  body: string;
  /** Source refs in order of first citation; index + 1 is the citation number. */
  citedRefs: number[];
  citedSentences: CitedSentence[];
  stats: Omit<CitationValidation, "claimsChecked">;
}

const MARKER = /\[S(\d+)\]/g;
const CODE = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/g;
const MAX_WARNINGS = 40;

function mapOutsideCode(text: string, fn: (segment: string) => string): string {
  return text
    .split(CODE)
    .map((segment, i) => (i % 2 ? segment : fn(segment)))
    .join("");
}

/** The system writes the reference list, so any the model wrote is dropped. */
function stripReferenceSection(markdown: string): string {
  const kept: string[] = [];
  let skipLevel = 0;
  for (const line of markdown.split("\n")) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      if (skipLevel && heading[1].length <= skipLevel) skipLevel = 0;
      if (/^\**(references|sources|citations|bibliography)\**\s*:?\s*$/i.test(heading[2].trim())) {
        skipLevel = heading[1].length;
      }
    }
    if (!skipLevel) kept.push(line);
  }
  return kept.join("\n");
}

function figuresIn(sentence: string): { all: string[]; significant: string[] } {
  const text = sentence.replace(MARKER, " ").replace(/^\s*(\d+\.|[-*+])\s+/, "");
  const matches = [...text.matchAll(/(?<![\p{L}\d.\-_/])([$€£]?)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(\s?%)?/gu)];
  const all: string[] = [];
  const significant: string[] = [];
  for (const [, currency, raw, percent] of matches) {
    const value = raw.replace(/,/g, "");
    const isYear = /^(19|20)\d\d$/.test(value) && !currency && !percent;
    if (isYear) continue;
    all.push(value);
    if (currency || percent || value.includes(".") || value.length >= 2) significant.push(value);
  }
  return { all, significant };
}

function containsFigure(content: string, value: string): boolean {
  const escaped = value.replace(/\./g, "\\.");
  return new RegExp(`(?<![\\d.])${escaped}(?!\\d|\\.\\d)`).test(content.replace(/(\d),(?=\d{3})/g, "$1"));
}

function splitSentences(line: string): string[] {
  if (line.trimStart().startsWith("|")) return [line];
  return line.split(/(?<=[.!?])\s+(?=[\p{Lu}("“*[])/u);
}

export function validateDraft(draft: string, sources: CitableSource[]): ValidatedDraft {
  const known = new Set(sources.map((s) => s.ref));
  const byUrl = new Map<string, number>();
  for (const s of sources) {
    const url = parsePublicUrl(s.url);
    if (url) byUrl.set(dedupeKey(url), s.ref);
  }
  const refForUrl = (raw: string) => {
    const url = parsePublicUrl(raw.startsWith("www.") ? `https://${raw}` : raw);
    return url ? byUrl.get(dedupeKey(url)) : undefined;
  };

  let removedUnknownCitations = 0;
  let removedUrls = 0;
  let unverifiedQuotes = 0;
  const warnings: CitationValidation["warnings"] = [];
  const warn = (kind: CitationValidation["warnings"][number]["kind"], text: string, detail: string) => {
    if (warnings.length < MAX_WARNINGS) warnings.push({ kind, text: text.slice(0, 300), detail });
  };

  let body = stripReferenceSection(draft.replace(/\r\n/g, "\n")).replace(/【\s*(S\d+)\s*】/g, "[$1]");

  body = mapOutsideCode(body, (segment) =>
    segment
      .replace(/!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, () => {
        removedUrls++;
        return "";
      })
      .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?((?:[^()\s<>]|\([^()\s]*\))*)>?(?:\s+"[^"]*")?\s*\)/g, (_m, label: string, href: string) => {
        const ref = refForUrl(href);
        if (ref === undefined) {
          removedUrls++;
          return label;
        }
        return /^\[?S\d+\]?$/i.test(label.trim()) ? `[S${ref}]` : `${label} [S${ref}]`;
      })
      .replace(/^[ \t]*\[[^\]\n]+\]:[ \t]*\S.*$/gm, () => {
        removedUrls++;
        return "";
      })
      .replace(/<\/?[a-z][a-z0-9-]*(\s[^<>\n]*)?\/?>/gi, "")
      .replace(/<?\b(?:https?:\/\/|www\.)[^\s<>[\]"'|]+>?/gi, (match) => {
        const bare = match.replace(/^<|>$/g, "");
        const raw = bare.replace(/[.,;:!?)]+$/, "");
        const ref = refForUrl(raw);
        if (ref === undefined) removedUrls++;
        return (ref === undefined ? "" : `[S${ref}]`) + bare.slice(raw.length);
      })
      .replace(/\(\s*(S\d+(?:\s*[,;]\s*S\d+)*)\s*\)/g, "[$1]")
      .replace(/\[\s*(S\d+(?:\s*[,;]\s*S?\d+)*)\s*\]/gi, (_m, inner: string) => {
        const refs = [...new Set(inner.match(/\d+/g)!.map(Number))];
        removedUnknownCitations += refs.filter((r) => !known.has(r)).length;
        return refs.filter((r) => known.has(r)).map((r) => `[S${r}]`).join("");
      })
      // The model's own numeric footnotes would collide with the real numbering.
      .replace(/(?<=[\s.,;:)\]])\[\^?\d{1,3}\](?!\()/g, () => {
        removedUnknownCitations++;
        return "";
      })
      // Keep citations before the sentence's closing punctuation.
      .replace(/([.!?])[ \t]*((?:\[S\d+\])+)/g, " $2$1")
      .replace(/[ \t]+((?:\[S\d+\])+)/g, " $1")
      .replace(/(\S)[ \t]+([.,;:])(?=\s|$)/g, "$1$2"),
  );

  // Quotation marks promise exact wording, so unverifiable quotes lose them.
  const verifyQuote = (inner: string) => {
    if (inner.trim().split(/\s+/).length < 5) return true;
    if (sources.some((s) => quoteAppearsIn(inner, s.content))) return true;
    unverifiedQuotes++;
    warn("quote", inner, "This wording was not found in any source, so the quotation marks were removed.");
    return false;
  };
  body = mapOutsideCode(body, (segment) =>
    segment
      .replace(/“([^”\n]+)”/g, (m, inner: string) => (verifyQuote(inner) ? m : inner))
      .split("\n")
      .map((line) => {
        const parts = line.split('"');
        if (parts.length < 3 || parts.length % 2 === 0) return line;
        // Odd-indexed parts are the quoted spans.
        for (let i = parts.length - 2; i >= 1; i -= 2) {
          const quoted = verifyQuote(parts[i]) ? `"${parts[i]}"` : parts[i];
          parts.splice(i - 1, 3, parts[i - 1] + quoted + parts[i + 1]);
        }
        return parts[0];
      })
      .join("\n"),
  );
  body = body.replace(/\n{3,}/g, "\n\n").trim();

  const content = new Map(sources.map((s) => [s.ref, `${s.title}\n${s.publishedAt ?? ""}\n${s.content}`]));
  const citedRefs: number[] = [];
  const citedSentences: CitedSentence[] = [];
  let citationCount = 0;

  const prose = body.replace(CODE, " ");
  for (const line of prose.split("\n")) {
    if (!line.trim() || /^\s*#{1,6}\s/.test(line) || /^[\s|:-]+$/.test(line)) continue;
    for (const sentence of splitSentences(line)) {
      const markers = [...sentence.matchAll(MARKER)].map((m) => Number(m[1]));
      const refs = [...new Set(markers)];
      citationCount += markers.length;
      for (const ref of refs) if (!citedRefs.includes(ref)) citedRefs.push(ref);

      const figures = figuresIn(sentence);
      if (refs.length === 0) {
        if (figures.significant.length > 0) {
          warn("uncited-figure", sentence.trim(), "Contains a figure without a citation.");
        }
        continue;
      }
      const missing = figures.significant.filter((f) => !refs.some((r) => containsFigure(content.get(r) ?? "", f)));
      if (missing.length > 0) {
        warn("figure-not-in-source", sentence.trim(), `Not found in the cited source text: ${missing.join(", ")}. It may be derived or wrong.`);
      }
      citedSentences.push({ sentence: sentence.trim(), refs, hasFigures: figures.all.length > 0 });
    }
  }

  return {
    body,
    citedRefs,
    citedSentences,
    stats: { citedSources: citedRefs.length, citationCount, removedUnknownCitations, removedUrls, unverifiedQuotes, warnings },
  };
}

const markdownUrl = (url: string) => `<${url.replace(/\|/g, "%7C").replace(/</g, "%3C").replace(/>/g, "%3E")}>`;
const escapeLabel = (text: string) => text.replace(/[\\[\]|*_`<>]/g, "\\$&").replace(/\s+/g, " ");

/** Turns [S#] markers into numbered links and appends the reference list. */
export function renderReport(
  draft: Pick<ValidatedDraft, "body" | "citedRefs">,
  sources: CitableSource[],
  validation: CitationValidation,
): string {
  const byRef = new Map(sources.map((s) => [s.ref, s]));
  const numberOf = new Map(draft.citedRefs.map((ref, i) => [ref, i + 1]));
  const link = (ref: number) => `[\\[${numberOf.get(ref)}\\]](${markdownUrl(byRef.get(ref)!.url)})`;

  let markdown = mapOutsideCode(draft.body, (segment) => segment.replace(MARKER, (_m, ref) => link(Number(ref))));

  const unsupported = validation.warnings.filter((w) => w.kind === "unsupported-claim");
  if (unsupported.length > 0) {
    markdown += `\n\n## Verification Notes\n\nAn automated check could not fully confirm these statements against their cited sources:\n\n${unsupported
      .map((w) => `- ${plainClaim(w.text)} *(${escapeLabel(w.detail)})*`)
      .join("\n")}`;
  }

  if (draft.citedRefs.length > 0) {
    const references = draft.citedRefs.map((ref, i) => {
      const s = byRef.get(ref)!;
      const published = s.publishedAt ? `, published ${escapeLabel(s.publishedAt)}` : "";
      return `${i + 1}. [${escapeLabel(s.title)}](${markdownUrl(s.url)}). ${s.domain}${published}, retrieved ${s.retrievedAt.slice(0, 10)}.`;
    });
    markdown += `\n\n## References\n\n${references.join("\n")}`;
  }
  return markdown;
}
