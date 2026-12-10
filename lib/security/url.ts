import { createHash } from "node:crypto";

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".intranet", ".lan", ".home", ".home.arpa", ".test", ".invalid", ".onion"];
const TRACKING_PARAMS = /^(utm_.+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|ref_src|_hsenc|_hsmi)$/i;

/**
 * Accepts only public-looking http(s) URLs. IP literals, single-label hosts and
 * internal suffixes are rejected. The app never fetches pages itself; this guards
 * what gets stored, linked, and forwarded to the extraction provider.
 */
export function parsePublicUrl(raw: string): URL | null {
  if (raw.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  // The URL parser normalises hex, octal and integer IPv4 forms to dotted decimal.
  if (host.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  if (!host.includes(".") || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return null;
  return url;
}

/** Canonical form used to recognise the same page behind different URLs. */
export function dedupeKey(url: URL): string {
  const copy = new URL(url.href);
  copy.hash = "";
  for (const name of [...copy.searchParams.keys()]) {
    if (TRACKING_PARAMS.test(name)) copy.searchParams.delete(name);
  }
  copy.searchParams.sort();
  const host = copy.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  const path = copy.pathname.replace(/\/+$/, "") || "/";
  return `${host}${path}${copy.search}`;
}

export function urlHash(url: URL): string {
  return createHash("sha256").update(dedupeKey(url)).digest("hex").slice(0, 32);
}

export function domainOf(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, "");
}
