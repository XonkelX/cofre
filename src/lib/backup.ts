import type { ContentType, LinkRecord } from "../types";
import { normalizeAndClassifyUrl } from "./links";

const CONTENT_TYPES = new Set<ContentType>(["Video", "Repository", "Discussion", "Article", "Webpage"]);

interface CofreBackup {
  schema: "cofre-library";
  version: 1;
  exportedAt: string;
  links: LinkRecord[];
}

function optionalWebUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function validDate(value: unknown, fallback: string): string {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : fallback;
}

export function createLibraryBackup(links: LinkRecord[]): string {
  const backup: CofreBackup = {
    schema: "cofre-library",
    version: 1,
    exportedAt: new Date().toISOString(),
    links,
  };
  return JSON.stringify(backup, null, 2);
}

export function parseLibraryBackup(input: string): LinkRecord[] {
  const parsed: unknown = JSON.parse(input);
  if (!parsed || typeof parsed !== "object") throw new Error("This is not a Cofre backup");
  const backup = parsed as Partial<CofreBackup>;
  if (backup.schema !== "cofre-library" || backup.version !== 1 || !Array.isArray(backup.links)) {
    throw new Error("Unsupported Cofre backup format");
  }
  if (backup.links.length > 100_000) throw new Error("This backup is too large");

  const now = new Date().toISOString();
  const unique = new Map<string, LinkRecord>();
  for (const candidate of backup.links) {
    if (!candidate || typeof candidate !== "object") throw new Error("Backup contains an invalid link");
    const originalUrl = typeof candidate.originalUrl === "string"
      ? candidate.originalUrl
      : candidate.canonicalUrl;
    const classified = normalizeAndClassifyUrl(originalUrl);
    const title = typeof candidate.title === "string" && candidate.title.trim()
      ? candidate.title.trim().slice(0, 300)
      : classified.fallbackTitle;
    const createdAt = validDate(candidate.createdAt, now);
    const updatedAt = validDate(candidate.updatedAt, createdAt);

    unique.set(classified.canonicalUrl, {
      id: crypto.randomUUID(),
      originalUrl: originalUrl.trim(),
      canonicalUrl: classified.canonicalUrl,
      title,
      hostname: classified.hostname,
      source: classified.source,
      contentType: CONTENT_TYPES.has(candidate.contentType) ? candidate.contentType : classified.contentType,
      faviconUrl: optionalWebUrl(candidate.faviconUrl),
      thumbnailUrl: optionalWebUrl(candidate.thumbnailUrl),
      note: typeof candidate.note === "string" ? candidate.note.trim().slice(0, 600) : "",
      isFavorite: candidate.isFavorite === true,
      createdAt,
      updatedAt,
    });
  }
  return Array.from(unique.values());
}
