import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownWideNarrow, Check, Grid2X2, Layers3, Star } from "lucide-react";
import type { SortOrder, SourceFilter } from "../types";
import { SiteFavicon } from "./SiteFavicon";

interface SourceTabsProps {
  sources: SourceFilter[];
  sourceMeta: Record<string, { hostname: string; faviconUrl: string | null; count: number }>;
  activeSource: SourceFilter;
  favoriteCount: number;
  sortOrder: SortOrder;
  browseOpen: boolean;
  onChange: (source: SourceFilter) => void;
  onSortChange: (sortOrder: SortOrder) => void;
  onBrowseChange: (open: boolean) => void;
}

export function SourceTabs({
  sources,
  sourceMeta,
  activeSource,
  favoriteCount,
  sortOrder,
  browseOpen,
  onChange,
  onSortChange,
  onBrowseChange,
}: SourceTabsProps) {
  const [sortOpen, setSortOpen] = useState(false);
  const sortControlRef = useRef<HTMLDivElement>(null);
  const websiteSources = useMemo(() => sources.filter((source) => source !== "All"), [sources]);
  const visibleSources = useMemo(() => {
    const recent = websiteSources.slice(0, 5);
    if (activeSource === "All" || activeSource === "Favorites" || recent.includes(activeSource)) return recent;
    return [...recent.slice(0, 4), activeSource];
  }, [activeSource, websiteSources]);

  useEffect(() => {
    if (!sortOpen) return;
    function closeMenu(event: PointerEvent) {
      if (!sortControlRef.current?.contains(event.target as Node)) setSortOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setSortOpen(false);
    }
    document.addEventListener("pointerdown", closeMenu);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeMenu);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [sortOpen]);

  return (
    <nav className="source-dock" aria-label="Link sources">
      <motion.button
        layout
        className={`dock-all${activeSource === "All" && !browseOpen ? " active" : ""}`}
        type="button"
        onClick={() => onChange("All")}
        aria-current={activeSource === "All" && !browseOpen ? "page" : undefined}
      >
        <Layers3 size={17} strokeWidth={1.9} aria-hidden="true" />
        <span>All</span>
      </motion.button>

      <motion.button
        layout
        className={`dock-favorites${activeSource === "Favorites" && !browseOpen ? " active" : ""}`}
        type="button"
        onClick={() => onChange("Favorites")}
        title="Favorites"
        aria-label={`Favorites, ${favoriteCount} saved links`}
        aria-current={activeSource === "Favorites" && !browseOpen ? "page" : undefined}
      >
        <Star size={16} fill={activeSource === "Favorites" && !browseOpen ? "currentColor" : "none"} aria-hidden="true" />
      </motion.button>

      <div className="recent-sites">
        {visibleSources.map((source) => {
          const metadata = sourceMeta[source];
          if (!metadata) return null;
          const selected = activeSource === source && !browseOpen;
          return (
            <motion.button
              layout
              className={`dock-site${selected ? " active" : ""}`}
              key={source}
              type="button"
              onClick={() => onChange(source)}
              title={source}
              aria-label={`${source}, ${metadata.count} saved links`}
              aria-current={selected ? "page" : undefined}
            >
              <SiteFavicon hostname={metadata.hostname} preferredUrl={metadata.faviconUrl} size={17} className="source-tab-favicon" />
              <AnimatePresence initial={false}>
                {selected ? (
                  <motion.span
                    initial={{ opacity: 0, width: 0 }}
                    animate={{ opacity: 1, width: "auto" }}
                    exit={{ opacity: 0, width: 0 }}
                    transition={{ duration: 0.16 }}
                  >
                    {source}
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </motion.button>
          );
        })}
      </div>

      <motion.button
        layout
        className={`browse-sites${browseOpen ? " active" : ""}`}
        type="button"
        onClick={() => onBrowseChange(!browseOpen)}
        title="Browse websites"
        aria-label={`Browse ${websiteSources.length} websites`}
        aria-pressed={browseOpen}
      >
        <Grid2X2 size={17} strokeWidth={1.9} aria-hidden="true" />
        <small>{websiteSources.length}</small>
      </motion.button>

      <div className="sort-control" ref={sortControlRef}>
        <button
          className={`sort-button${sortOpen ? " active" : ""}`}
          type="button"
          onClick={() => setSortOpen((current) => !current)}
          title={`Sort: ${SORT_OPTIONS.find((option) => option.id === sortOrder)?.label}`}
          aria-label="Sort links"
          aria-haspopup="menu"
          aria-expanded={sortOpen}
        >
          <ArrowDownWideNarrow size={17} aria-hidden="true" />
        </button>
        <AnimatePresence>
          {sortOpen ? (
            <motion.div
              className="sort-menu"
              role="menu"
              aria-label="Sort links"
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -3, scale: 0.98 }}
              transition={{ duration: 0.13 }}
            >
              {SORT_OPTIONS.map((option) => (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={sortOrder === option.id}
                  key={option.id}
                  onClick={() => {
                    onSortChange(option.id);
                    setSortOpen(false);
                  }}
                >
                  <span>{option.label}</span>
                  {sortOrder === option.id ? <Check size={14} aria-hidden="true" /> : null}
                </button>
              ))}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </nav>
  );
}

const SORT_OPTIONS: Array<{ id: SortOrder; label: string }> = [
  { id: "newest", label: "Newest" },
  { id: "oldest", label: "Oldest" },
  { id: "website", label: "Website" },
  { id: "favorites", label: "Favorites first" },
];
