import { describe, expect, it } from "vitest";
import type { LinkRecord } from "../types";
import { filterAndSortLinks } from "./libraryView";

function link(id: string, source: string, favorite: boolean, updatedAt: string): LinkRecord {
  return {
    id,
    originalUrl: `https://${source}/${id}?original=yes`,
    canonicalUrl: `https://${source}/${id}`,
    title: `Title ${id}`,
    hostname: source,
    source,
    contentType: "Webpage",
    faviconUrl: null,
    thumbnailUrl: null,
    note: id === "old" ? "Review for keyboard research" : "",
    isFavorite: favorite,
    createdAt: updatedAt,
    updatedAt,
  };
}

const links = [
  link("old", "z.example", false, "2026-01-01T00:00:00.000Z"),
  link("new", "a.example", true, "2026-02-01T00:00:00.000Z"),
];

describe("library filtering and sorting", () => {
  it("filters favorites and searches complete URLs", () => {
    expect(filterAndSortLinks(links, "Favorites", "", "newest").map((item) => item.id)).toEqual(["new"]);
    expect(filterAndSortLinks(links, "All", "original=yes", "newest")).toHaveLength(2);
    expect(filterAndSortLinks(links, "All", "z.example/old", "newest").map((item) => item.id)).toEqual(["old"]);
    expect(filterAndSortLinks(links, "All", "keyboard research", "newest").map((item) => item.id)).toEqual(["old"]);
  });

  it("supports each compact sort order", () => {
    expect(filterAndSortLinks(links, "All", "", "newest").map((item) => item.id)).toEqual(["new", "old"]);
    expect(filterAndSortLinks(links, "All", "", "oldest").map((item) => item.id)).toEqual(["old", "new"]);
    expect(filterAndSortLinks(links, "All", "", "website").map((item) => item.id)).toEqual(["new", "old"]);
    expect(filterAndSortLinks(links, "All", "", "favorites").map((item) => item.id)).toEqual(["new", "old"]);
  });
});
