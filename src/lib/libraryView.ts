import type { LinkRecord, SortOrder, SourceFilter } from "../types";

export function filterAndSortLinks(
  links: LinkRecord[],
  activeSource: SourceFilter,
  query: string,
  sortOrder: SortOrder,
): LinkRecord[] {
  const normalizedQuery = query.trim().toLowerCase();
  const visible = links.filter((link) => {
    const sourceMatches = activeSource === "All"
      || (activeSource === "Favorites" ? link.isFavorite : link.source === activeSource);
    const queryMatches = normalizedQuery.length === 0 || [
      link.title,
      link.hostname,
      link.source,
      link.contentType,
      link.originalUrl,
      link.canonicalUrl,
      link.note,
    ].some((value) => value.toLowerCase().includes(normalizedQuery));
    return sourceMatches && queryMatches;
  });

  return visible.sort((left, right) => {
    if (sortOrder === "oldest") return left.updatedAt.localeCompare(right.updatedAt);
    if (sortOrder === "website") {
      return left.source.localeCompare(right.source) || right.updatedAt.localeCompare(left.updatedAt);
    }
    if (sortOrder === "favorites") {
      return Number(right.isFavorite) - Number(left.isFavorite) || right.updatedAt.localeCompare(left.updatedAt);
    }
    return right.updatedAt.localeCompare(left.updatedAt);
  });
}
