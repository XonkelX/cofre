export type LinkSource = string;
export type SourceFilter = "All" | LinkSource;
export type SortOrder = "newest" | "oldest" | "website" | "favorites";
export type ContentType = "Video" | "Repository" | "Discussion" | "Article" | "Webpage";
export const THEME_NAMES = ["ember", "cyberpunk", "crystal", "catppuccin", "kanagawa"] as const;
export type ThemeName = (typeof THEME_NAMES)[number];
export type CaptureStatus = "saved" | "duplicate" | "invalid" | "copied" | "deleted";

export interface LinkRecord {
  id: string;
  originalUrl: string;
  canonicalUrl: string;
  title: string;
  hostname: string;
  source: LinkSource;
  contentType: ContentType;
  faviconUrl: string | null;
  thumbnailUrl: string | null;
  note: string;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CaptureResult {
  link: LinkRecord;
  wasDuplicate: boolean;
}

export interface CaptureNotice {
  status: CaptureStatus;
  title: string;
  source: string;
}
