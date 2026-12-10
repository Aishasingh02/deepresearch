/** Reduces Markdown and typography differences so quotes can be compared. */
export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″«»]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/[*_`#>|\\]/g, "")
    .replace(/\[\d+\]/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

/**
 * True when the quote appears in the content. Ellipses split the quote into parts
 * that must appear in order.
 */
export function quoteAppearsIn(quote: string, content: string, minLength = 15): boolean {
  const haystack = normalizeForMatch(content);
  const parts = normalizeForMatch(quote)
    .split(/\.{3,}|…/)
    .map((p) => p.replace(/^["' ]+|["' .,;:]+$/g, ""))
    .filter(Boolean);
  if (parts.join("").length < minLength) return false;
  let from = 0;
  for (const part of parts) {
    const at = haystack.indexOf(part, from);
    if (at === -1) return false;
    from = at + part.length;
  }
  return true;
}
