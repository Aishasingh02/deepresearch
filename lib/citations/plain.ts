/** A sentence or table row without citation markers or table syntax. Safe for client code. */
export const plainClaim = (text: string) =>
  text
    .replace(/\s*\[S\d+\]/g, "")
    .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
    .replace(/\s*\|\s*/g, " · ")
    .replace(/^\s*[-*+]\s+/, "")
    .trim();
