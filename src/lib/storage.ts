import type { CaptureResult, LinkRecord } from "../types";
import { normalizeAndClassifyUrl, sourceForHostname } from "./links";
import { isTauriRuntime } from "./runtime";

const STORAGE_KEY = "link-inbox-links-v1";

const DEMO_LINKS: LinkRecord[] = [
  makeDemo("https://github.com/microsoft/terminal", "microsoft / terminal", "GitHub", "Repository", false, 1),
  makeDemo("https://youtube.com/watch?v=power-workflow", "Build a faster workflow with PowerToys", "YouTube", "Video", false, 2),
  makeDemo("https://en.wikipedia.org/wiki/Keyboard_shortcut", "Keyboard shortcut", "en.wikipedia.org", "Article", true, 3),
  makeDemo("https://stackoverflow.com/questions/tagged/keyboard-shortcuts", "Keyboard shortcuts in Windows", "stackoverflow.com", "Article", false, 4),
  makeDemo("https://learn.microsoft.com/windows/powertoys/", "PowerToys documentation", "learn.microsoft.com", "Article", false, 5),
];

function makeDemo(
  canonicalUrl: string,
  title: string,
  source: LinkRecord["source"],
  contentType: LinkRecord["contentType"],
  isFavorite: boolean,
  order: number,
): LinkRecord {
  const date = new Date(Date.now() - order * 90_000).toISOString();
  return {
    id: `demo-${order}`,
    originalUrl: canonicalUrl,
    canonicalUrl,
    title,
    hostname: new URL(canonicalUrl).hostname.replace(/^www\./, ""),
    source,
    contentType,
    faviconUrl: null,
    thumbnailUrl: null,
    note: "",
    isFavorite,
    createdAt: date,
    updatedAt: date,
  };
}

interface DatabaseRow {
  id: string;
  original_url: string;
  canonical_url: string;
  title: string;
  hostname: string;
  source: LinkRecord["source"];
  content_type: LinkRecord["contentType"];
  favicon_url: string | null;
  thumbnail_url: string | null;
  note: string;
  is_favorite: number;
  created_at: string;
  updated_at: string;
}

let databasePromise: Promise<import("@tauri-apps/plugin-sql").default> | null = null;

function mapRow(row: DatabaseRow): LinkRecord {
  return {
    id: row.id,
    originalUrl: row.original_url,
    canonicalUrl: row.canonical_url,
    title: row.title,
    hostname: row.hostname,
    source: row.source === "Web" ? sourceForHostname(row.hostname) : row.source,
    contentType: row.content_type,
    faviconUrl: row.favicon_url ?? null,
    thumbnailUrl: row.thumbnail_url ?? null,
    note: row.note ?? "",
    isFavorite: Boolean(row.is_favorite),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function getDatabase() {
  databasePromise ??= import("@tauri-apps/plugin-sql").then(async ({ default: Database }) => {
    const database = await Database.load("sqlite:link-inbox.db");
    await database.execute(`
      CREATE TABLE IF NOT EXISTS links (
        id TEXT PRIMARY KEY,
        original_url TEXT NOT NULL,
        canonical_url TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        hostname TEXT NOT NULL,
        source TEXT NOT NULL,
        content_type TEXT NOT NULL,
        is_favorite INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    const columns = await database.select<Array<{ name: string }>>("PRAGMA table_info(links)");
    const columnNames = new Set(columns.map((column) => column.name));
    if (!columnNames.has("favicon_url")) {
      await database.execute("ALTER TABLE links ADD COLUMN favicon_url TEXT");
    }
    if (!columnNames.has("thumbnail_url")) {
      await database.execute("ALTER TABLE links ADD COLUMN thumbnail_url TEXT");
    }
    if (!columnNames.has("note")) {
      await database.execute("ALTER TABLE links ADD COLUMN note TEXT NOT NULL DEFAULT ''");
    }
    await database.execute("UPDATE links SET source = hostname WHERE source = 'Web'");
    await database.execute("CREATE INDEX IF NOT EXISTS idx_links_updated_at ON links(updated_at DESC)");
    return database;
  });
  return databasePromise;
}

function readBrowserLinks(): LinkRecord[] {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return DEMO_LINKS;
  try {
    return (JSON.parse(stored) as LinkRecord[]).map((link) => ({
      ...link,
      faviconUrl: link.faviconUrl ?? null,
      thumbnailUrl: link.thumbnailUrl ?? null,
      note: link.note ?? "",
    }));
  } catch {
    return DEMO_LINKS;
  }
}

function writeBrowserLinks(links: LinkRecord[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
}

export async function listLinks(): Promise<LinkRecord[]> {
  if (!isTauriRuntime()) return readBrowserLinks();
  const database = await getDatabase();
  const rows = await database.select<DatabaseRow[]>("SELECT * FROM links ORDER BY updated_at DESC");
  return rows.map(mapRow);
}

export async function captureUrl(input: string, duplicateBehavior: "refresh" | "ignore" = "refresh"): Promise<CaptureResult> {
  const classified = normalizeAndClassifyUrl(input);
  const now = new Date().toISOString();

  if (!isTauriRuntime()) {
    const links = readBrowserLinks();
    const existing = links.find((link) => link.canonicalUrl === classified.canonicalUrl);
    if (existing) {
      if (duplicateBehavior === "ignore") return { link: existing, wasDuplicate: true };
      const updated = { ...existing, updatedAt: now };
      writeBrowserLinks([updated, ...links.filter((link) => link.id !== existing.id)]);
      return { link: updated, wasDuplicate: true };
    }
    const link = createLink(input, classified, now);
    writeBrowserLinks([link, ...links]);
    return { link, wasDuplicate: false };
  }

  const database = await getDatabase();
  const existing = await database.select<DatabaseRow[]>(
    "SELECT * FROM links WHERE canonical_url = $1 LIMIT 1",
    [classified.canonicalUrl],
  );
  if (existing[0]) {
    if (duplicateBehavior === "ignore") return { link: mapRow(existing[0]), wasDuplicate: true };
    await database.execute("UPDATE links SET updated_at = $1 WHERE id = $2", [now, existing[0].id]);
    return { link: { ...mapRow(existing[0]), updatedAt: now }, wasDuplicate: true };
  }

  const link = createLink(input, classified, now);
  await database.execute(
    `INSERT INTO links
      (id, original_url, canonical_url, title, hostname, source, content_type, note, is_favorite, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, '', 0, $8, $9)`,
    [link.id, link.originalUrl, link.canonicalUrl, link.title, link.hostname, link.source, link.contentType, now, now],
  );
  return { link, wasDuplicate: false };
}

function createLink(
  input: string,
  classified: ReturnType<typeof normalizeAndClassifyUrl>,
  now: string,
): LinkRecord {
  return {
    id: crypto.randomUUID(),
    originalUrl: input.trim(),
    canonicalUrl: classified.canonicalUrl,
    title: classified.fallbackTitle,
    hostname: classified.hostname,
    source: classified.source,
    contentType: classified.contentType,
    faviconUrl: null,
    thumbnailUrl: null,
    note: "",
    isFavorite: false,
    createdAt: now,
    updatedAt: now,
  };
}

interface RemoteLinkMetadata {
  title: string | null;
  faviconUrl: string | null;
  thumbnailUrl: string | null;
  contentType: LinkRecord["contentType"] | null;
}

export async function enrichLinkMetadata(link: LinkRecord): Promise<LinkRecord> {
  if (!isTauriRuntime()) return link;
  const [{ invoke }, database] = await Promise.all([
    import("@tauri-apps/api/core"),
    getDatabase(),
  ]);
  const metadata = await invoke<RemoteLinkMetadata>("fetch_link_metadata", { url: link.canonicalUrl });
  const updated: LinkRecord = {
    ...link,
    title: metadata.title ?? link.title,
    faviconUrl: metadata.faviconUrl ?? link.faviconUrl,
    thumbnailUrl: metadata.thumbnailUrl ?? link.thumbnailUrl,
    contentType: metadata.contentType ?? link.contentType,
  };
  await database.execute(
    `UPDATE links
     SET title = $1, favicon_url = $2, thumbnail_url = $3, content_type = $4
     WHERE id = $5`,
    [updated.title, updated.faviconUrl, updated.thumbnailUrl, updated.contentType, updated.id],
  );
  return updated;
}

export async function toggleFavorite(id: string): Promise<LinkRecord> {
  if (!isTauriRuntime()) {
    const links = readBrowserLinks();
    const link = links.find((item) => item.id === id);
    if (!link) throw new Error("Link not found");
    const updated = { ...link, isFavorite: !link.isFavorite };
    writeBrowserLinks(links.map((item) => (item.id === id ? updated : item)));
    return updated;
  }

  const database = await getDatabase();
  await database.execute(
    "UPDATE links SET is_favorite = CASE WHEN is_favorite = 1 THEN 0 ELSE 1 END WHERE id = $1",
    [id],
  );
  const rows = await database.select<DatabaseRow[]>("SELECT * FROM links WHERE id = $1 LIMIT 1", [id]);
  if (!rows[0]) throw new Error("Link not found");
  return mapRow(rows[0]);
}

export async function updateLinkNote(id: string, note: string): Promise<LinkRecord> {
  const normalizedNote = note.trim().slice(0, 600);
  if (!isTauriRuntime()) {
    const links = readBrowserLinks();
    const link = links.find((item) => item.id === id);
    if (!link) throw new Error("Link not found");
    const updated = { ...link, note: normalizedNote };
    writeBrowserLinks(links.map((item) => (item.id === id ? updated : item)));
    return updated;
  }

  const database = await getDatabase();
  await database.execute("UPDATE links SET note = $1 WHERE id = $2", [normalizedNote, id]);
  const rows = await database.select<DatabaseRow[]>("SELECT * FROM links WHERE id = $1 LIMIT 1", [id]);
  if (!rows[0]) throw new Error("Link not found");
  return mapRow(rows[0]);
}

export async function deleteLink(id: string): Promise<void> {
  if (!isTauriRuntime()) {
    writeBrowserLinks(readBrowserLinks().filter((link) => link.id !== id));
    return;
  }

  const database = await getDatabase();
  await database.execute("DELETE FROM links WHERE id = $1", [id]);
}

export async function clearLinks(): Promise<void> {
  if (!isTauriRuntime()) {
    writeBrowserLinks([]);
    return;
  }

  const database = await getDatabase();
  await database.execute("DELETE FROM links");
}

export async function restoreLinks(links: LinkRecord[]): Promise<void> {
  if (!isTauriRuntime()) {
    const current = readBrowserLinks();
    const existingUrls = new Set(current.map((link) => link.canonicalUrl));
    writeBrowserLinks([...links.filter((link) => !existingUrls.has(link.canonicalUrl)), ...current]);
    return;
  }

  const database = await getDatabase();
  await database.execute("BEGIN IMMEDIATE");
  try {
    for (const link of links) {
      await database.execute(
        `INSERT OR IGNORE INTO links
          (id, original_url, canonical_url, title, hostname, source, content_type, favicon_url, thumbnail_url, note, is_favorite, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [link.id, link.originalUrl, link.canonicalUrl, link.title, link.hostname, link.source, link.contentType,
          link.faviconUrl, link.thumbnailUrl, link.note, link.isFavorite ? 1 : 0, link.createdAt, link.updatedAt],
      );
    }
    await database.execute("COMMIT");
  } catch (error) {
    await database.execute("ROLLBACK");
    throw error;
  }
}

export async function importLinks(links: LinkRecord[]): Promise<{ imported: number; duplicates: number }> {
  if (!isTauriRuntime()) {
    const current = readBrowserLinks();
    const byUrl = new Map(current.map((link) => [link.canonicalUrl, link]));
    let duplicates = 0;
    for (const link of links) {
      const existing = byUrl.get(link.canonicalUrl);
      if (existing) duplicates += 1;
      byUrl.set(link.canonicalUrl, existing
        ? { ...existing, note: existing.note || link.note, isFavorite: existing.isFavorite || link.isFavorite }
        : link);
    }
    writeBrowserLinks(Array.from(byUrl.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    return { imported: links.length - duplicates, duplicates };
  }

  const database = await getDatabase();
  const existing = await database.select<Array<{ canonical_url: string }>>("SELECT canonical_url FROM links");
  const existingUrls = new Set(existing.map((row) => row.canonical_url));
  await database.execute("BEGIN IMMEDIATE");
  try {
    for (const link of links) {
      await database.execute(
        `INSERT INTO links
          (id, original_url, canonical_url, title, hostname, source, content_type, favicon_url, thumbnail_url, note, is_favorite, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT(canonical_url) DO UPDATE SET
           is_favorite = MAX(links.is_favorite, excluded.is_favorite),
           favicon_url = COALESCE(links.favicon_url, excluded.favicon_url),
           thumbnail_url = COALESCE(links.thumbnail_url, excluded.thumbnail_url),
           note = CASE WHEN links.note = '' THEN excluded.note ELSE links.note END`,
        [link.id, link.originalUrl, link.canonicalUrl, link.title, link.hostname, link.source, link.contentType,
          link.faviconUrl, link.thumbnailUrl, link.note, link.isFavorite ? 1 : 0, link.createdAt, link.updatedAt],
      );
    }
    await database.execute("COMMIT");
  } catch (error) {
    await database.execute("ROLLBACK");
    throw error;
  }
  const duplicates = links.filter((link) => existingUrls.has(link.canonicalUrl)).length;
  return { imported: links.length - duplicates, duplicates };
}
