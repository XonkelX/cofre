import type { ContentType, LinkSource } from "../types";

const TRACKING_PARAMETERS = new Set(["fbclid", "gclid", "mc_cid", "mc_eid", "ref", "ref_src", "si"]);

export interface ClassifiedUrl {
  canonicalUrl: string;
  hostname: string;
  source: LinkSource;
  contentType: ContentType;
  fallbackTitle: string;
}

function cleanTrackingParameters(url: URL) {
  for (const key of Array.from(url.searchParams.keys())) {
    const normalizedKey = key.toLowerCase();
    if (normalizedKey.startsWith("utm_") || TRACKING_PARAMETERS.has(normalizedKey)) url.searchParams.delete(key);
  }
}

function removeUnmatchedClosingPunctuation(value: string): string {
  let cleaned = value.replace(/[.,;:!?]+$/g, "");
  const pairs = [["(", ")"], ["[", "]"], ["{", "}"]] as const;
  for (const [opening, closing] of pairs) {
    const count = (character: string) => Array.from(cleaned).filter((item) => item === character).length;
    while (cleaned.endsWith(closing) && count(closing) > count(opening)) cleaned = cleaned.slice(0, -1);
  }
  return cleaned;
}

export function extractClipboardUrl(input: string): string | null {
  const matches = input.match(/(?:https?:\/\/|www\.)[^\s<>"']+/gi) ?? [];
  const candidates = new Map<string, string>();

  for (const match of matches) {
    const candidate = removeUnmatchedClosingPunctuation(match);
    const parseable = candidate.toLowerCase().startsWith("www.") ? `https://${candidate}` : candidate;
    try {
      const classified = normalizeAndClassifyUrl(parseable);
      candidates.set(classified.canonicalUrl, parseable);
    } catch {
      // Ignore malformed URL-shaped text.
    }
  }

  if (candidates.size !== 1) return null;
  return candidates.values().next().value ?? null;
}

function titleFromPath(url: URL, source: LinkSource): string {
  if (source === "YouTube") return "YouTube video";
  const readable = decodeURIComponent(url.pathname)
    .split("/")
    .filter(Boolean)
    .slice(-2)
    .join(" / ")
    .replace(/[-_]+/g, " ")
    .trim();
  if (readable) return readable;
  return url.hostname;
}

export function sourceForHostname(hostname: string): LinkSource {
  const normalized = hostname.toLowerCase().replace(/^www\./, "");
  if (normalized === "youtube.com" || normalized.endsWith(".youtube.com")) return "YouTube";
  if (normalized === "github.com") return "GitHub";
  if (normalized === "reddit.com" || normalized.endsWith(".reddit.com")) return "Reddit";
  return normalized;
}

export function normalizeAndClassifyUrl(input: string): ClassifiedUrl {
  const value = input.trim();
  if (!value) throw new Error("Clipboard is empty");

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Clipboard does not contain a valid URL");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only web links can be saved");
  if (url.username || url.password) throw new Error("Links containing credentials cannot be saved");

  url.protocol = "https:";
  url.hostname = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  url.hash = "";
  cleanTrackingParameters(url);

  if (url.hostname === "youtu.be") {
    const videoId = url.pathname.split("/").filter(Boolean)[0];
    if (videoId) {
      url.hostname = "youtube.com";
      url.pathname = "/watch";
      url.search = `?v=${encodeURIComponent(videoId)}`;
    }
  }

  if (url.hostname === "m.youtube.com" || url.hostname === "music.youtube.com") {
    url.hostname = "youtube.com";
  }
  if (url.hostname === "youtube.com") {
    const pathParts = url.pathname.split("/").filter(Boolean);
    if (["shorts", "embed", "live"].includes(pathParts[0]) && pathParts[1]) {
      url.pathname = "/watch";
      url.search = `?v=${encodeURIComponent(pathParts[1])}`;
    } else if (url.pathname === "/watch") {
      const videoId = url.searchParams.get("v");
      if (videoId) url.search = `?v=${encodeURIComponent(videoId)}`;
    }
  }

  const source = sourceForHostname(url.hostname);
  let contentType: ContentType = "Webpage";
  if (source === "YouTube") {
    contentType = "Video";
  } else if (source === "GitHub") {
    contentType = url.pathname.split("/").filter(Boolean).length >= 2 ? "Repository" : "Webpage";
  } else if (source === "Reddit") {
    contentType = "Discussion";
  } else if (/\/(article|blog|posts?|news)\b/i.test(url.pathname)) {
    contentType = "Article";
  }

  url.pathname = url.pathname.replace(/\/$/, "") || "/";
  url.searchParams.sort();
  return {
    canonicalUrl: url.toString(),
    hostname: url.hostname,
    source,
    contentType,
    fallbackTitle: titleFromPath(url, source),
  };
}
