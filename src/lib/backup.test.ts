import { describe, expect, it } from "vitest";
import type { LinkRecord } from "../types";
import { createLibraryBackup, parseLibraryBackup } from "./backup";

const link: LinkRecord = {
  id: "one",
  originalUrl: "https://youtu.be/abc?si=tracking",
  canonicalUrl: "https://youtube.com/watch?v=abc",
  title: "A video",
  hostname: "youtube.com",
  source: "YouTube",
  contentType: "Video",
  faviconUrl: null,
  thumbnailUrl: null,
  note: "Remember this for the keyboard workflow",
  isFavorite: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
};

describe("Cofre library backups", () => {
  it("round-trips a versioned backup and canonicalizes imported links", () => {
    const [restored] = parseLibraryBackup(createLibraryBackup([link]));
    expect(restored.canonicalUrl).toBe("https://youtube.com/watch?v=abc");
    expect(restored.title).toBe("A video");
    expect(restored.isFavorite).toBe(true);
    expect(restored.note).toBe("Remember this for the keyboard workflow");
  });

  it("rejects unrelated JSON and invalid links", () => {
    expect(() => parseLibraryBackup('{"links":[]}')).toThrow("format");
    expect(() => parseLibraryBackup(JSON.stringify({ schema: "cofre-library", version: 1, links: [{ originalUrl: "notes" }] })))
      .toThrow("valid URL");
  });

  it("deduplicates equivalent records inside a backup", () => {
    const duplicate = { ...link, originalUrl: "https://youtube.com/watch?v=abc&t=20" };
    expect(parseLibraryBackup(createLibraryBackup([link, duplicate]))).toHaveLength(1);
  });
});
