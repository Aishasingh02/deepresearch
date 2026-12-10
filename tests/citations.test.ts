import { describe, expect, it } from "vitest";
import { quoteAppearsIn } from "@/lib/citations/text";
import { renderReport, validateDraft, type CitableSource } from "@/lib/citations/validate";

const source = (ref: number, content: string, url = `https://example${ref}.com/a`): CitableSource => ({
  ref,
  url,
  title: `Source ${ref}`,
  domain: `example${ref}.com`,
  publishedAt: null,
  retrievedAt: "2026-12-10T00:00:00.000Z",
  content,
});

const sources = [
  source(1, "Model Alpha scores 71.5% on the benchmark and is released under the Apache 2.0 license."),
  source(2, "Model Beta needs 24 GB of GPU memory to run at full precision."),
];

describe("quoteAppearsIn", () => {
  it("ignores Markdown, curly quotes and spacing", () => {
    expect(quoteAppearsIn("the “fast” path is  40% quicker", 'We found [the "fast" path](x) is **40%** quicker.')).toBe(true);
  });

  it("requires ellipsis parts in order", () => {
    expect(quoteAppearsIn("Model Alpha scores ... Apache 2.0 license", sources[0].content)).toBe(true);
    expect(quoteAppearsIn("Apache 2.0 license ... Model Alpha scores", sources[0].content)).toBe(false);
  });

  it("rejects invented and trivially short quotes", () => {
    expect(quoteAppearsIn("Model Alpha is the best model available", sources[0].content)).toBe(false);
    expect(quoteAppearsIn("Model", sources[0].content)).toBe(false);
  });
});

describe("validateDraft", () => {
  it("numbers citations by first appearance and builds references from stored sources", () => {
    const result = validateDraft("## Findings\n\nBeta needs 24 GB [S2]. Alpha scores 71.5% [S1][S2].", sources);
    expect(result.citedRefs).toEqual([2, 1]);
    const markdown = renderReport(result, sources, { ...result.stats, claimsChecked: 0 });
    expect(markdown).toContain("Beta needs 24 GB [\\[1\\]](<https://example2.com/a>).");
    expect(markdown).toContain("## References\n\n1. [Source 2](<https://example2.com/a>)");
    expect(markdown).toContain("2. [Source 1](<https://example1.com/a>)");
  });

  it("removes invented citations, links, bare URLs, images and model-written references", () => {
    const draft = [
      "Alpha is open [S1][S9]. See [this page](https://invented.example.org/x) or https://made-up.example.net/y now.",
      "![tracker](https://evil.example.com/p.png)",
      "Also noted [7].",
      "## References",
      "1. https://fabricated.example.com",
    ].join("\n\n");
    const result = validateDraft(draft, sources);
    expect(result.body).not.toMatch(/https?:|S9|\[7\]|References|tracker/);
    expect(result.body).toContain("See this page or");
    expect(result.stats.removedUnknownCitations).toBe(2);
    expect(result.stats.removedUrls).toBe(3);
  });

  it("turns a link to a real source into a citation", () => {
    const result = validateDraft("Alpha ([details](https://www.example1.com/a/?utm_source=x)) is open.", sources);
    expect(result.body).toContain("details [S1]");
    expect(result.citedRefs).toEqual([1]);
  });

  it("flags figures that are uncited or absent from the cited source", () => {
    const result = validateDraft("Alpha scores 93.2% [S1]. Beta costs $450 per month.", sources);
    expect(result.stats.warnings.map((w) => w.kind).sort()).toEqual(["figure-not-in-source", "uncited-figure"]);
  });

  it("removes quotation marks from quotes that no source contains", () => {
    const result = validateDraft(
      'It is "released under the Apache 2.0 license" [S1] and "the best model anyone has ever built" [S1].',
      sources,
    );
    expect(result.body).toContain('"released under the Apache 2.0 license"');
    expect(result.body).toContain("and the best model anyone has ever built");
    expect(result.stats.unverifiedQuotes).toBe(1);
  });

  it("leaves code untouched", () => {
    const draft = "Call `GET https://api.example.com/v1` [S1].\n\n```sh\ncurl https://api.example.com/v1 [S99]\n```";
    expect(validateDraft(draft, sources).body).toBe(draft);
  });
});
