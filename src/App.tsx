import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Check, CircleAlert, Inbox, Search, Trash2, X } from "lucide-react";
import { CaptureToast } from "./components/CaptureToast";
import { LinkRow } from "./components/LinkRow";
import { SiteFavicon } from "./components/SiteFavicon";
import { SourceTabs } from "./components/SourceTabs";
import { SettingsPanel } from "./components/SettingsPanel";
import { TitleBar } from "./components/TitleBar";
import { createLibraryBackup, parseLibraryBackup } from "./lib/backup";
import { isTauriRuntime } from "./lib/runtime";
import { extractClipboardUrl, normalizeAndClassifyUrl } from "./lib/links";
import { filterAndSortLinks } from "./lib/libraryView";
import { isExcludedHostname, readSettings, writeSettings, type CofreSettings } from "./lib/settings";
import { captureUrl, clearLinks, deleteLink, enrichLinkMetadata, importLinks, listLinks, restoreLinks, toggleFavorite, updateLinkNote } from "./lib/storage";
import { THEME_NAMES, type CaptureNotice, type LinkRecord, type SortOrder, type SourceFilter, type ThemeName } from "./types";
import "./styles/tokens.css";
import "./App.css";

type PendingDelete = { kind: "link"; link: LinkRecord } | { kind: "all" };
const LIBRARY_PREFERENCES_KEY = "cofre-library-preferences-v1";
const SORT_ORDERS: SortOrder[] = ["newest", "oldest", "website", "favorites"];

function readLibraryPreferences(): { activeSource: SourceFilter; sortOrder: SortOrder } {
  try {
    const stored = JSON.parse(localStorage.getItem(LIBRARY_PREFERENCES_KEY) ?? "{}") as { activeSource?: unknown; sortOrder?: unknown };
    return {
      activeSource: typeof stored.activeSource === "string" ? stored.activeSource : "All",
      sortOrder: SORT_ORDERS.includes(stored.sortOrder as SortOrder) ? stored.sortOrder as SortOrder : "newest",
    };
  } catch {
    return { activeSource: "All", sortOrder: "newest" };
  }
}

function App() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("view") === "capture") return <CaptureToast params={params} />;
  return <LibraryApp />;
}

function LibraryApp() {
  const [links, setLinks] = useState<LinkRecord[]>([]);
  const [query, setQuery] = useState("");
  const [activeSource, setActiveSource] = useState<SourceFilter>(() => readLibraryPreferences().activeSource);
  const [sortOrder, setSortOrder] = useState<SortOrder>(() => readLibraryPreferences().sortOrder);
  const [siteBrowserOpen, setSiteBrowserOpen] = useState(false);
  const [siteQuery, setSiteQuery] = useState("");
  const [selectedSiteIndex, setSelectedSiteIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<CaptureNotice | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [undoLinks, setUndoLinks] = useState<LinkRecord[] | null>(null);
  const [dataBusy, setDataBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<CofreSettings>(readSettings);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [autostartAvailable, setAutostartAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<ThemeName>(() => {
    const storedTheme = localStorage.getItem("link-inbox-theme") as ThemeName | null;
    return storedTheme && THEME_NAMES.includes(storedTheme) ? storedTheme : "ember";
  });
  const searchRef = useRef<HTMLInputElement>(null);
  const noticeTimerRef = useRef<number | undefined>(undefined);
  const undoTimerRef = useRef<number | undefined>(undefined);
  const ignoredClipboardRef = useRef<{ text: string; expiresAt: number } | null>(null);
  const captureQueueRef = useRef<Promise<void>>(Promise.resolve());
  const metadataBackfillStartedRef = useRef(false);

  const sources = useMemo<SourceFilter[]>(() => {
    const discovered = new Set(links.map((link) => link.source));
    return ["All", ...Array.from(discovered)] as SourceFilter[];
  }, [links]);

  const sourceMeta = useMemo(() => {
    const metadata: Record<string, { hostname: string; faviconUrl: string | null; count: number }> = {};
    for (const link of links) {
      const current = metadata[link.source];
      metadata[link.source] = {
        hostname: link.hostname,
        faviconUrl: current?.faviconUrl ?? link.faviconUrl,
        count: (current?.count ?? 0) + 1,
      };
    }
    return metadata;
  }, [links]);

  const favoriteCount = useMemo(() => links.filter((link) => link.isFavorite).length, [links]);

  const filteredLinks = useMemo(
    () => filterAndSortLinks(links, activeSource, query, sortOrder),
    [activeSource, links, query, sortOrder],
  );

  const filteredSources = useMemo(() => {
    const normalizedQuery = siteQuery.trim().toLowerCase();
    return sources
      .filter((source) => source !== "All")
      .filter((source) => source.toLowerCase().includes(normalizedQuery));
  }, [siteQuery, sources]);

  const selectedIndex = Math.max(0, filteredLinks.findIndex((link) => link.id === selectedId));
  const selectedLink = filteredLinks[selectedIndex] ?? null;

  const showNotice = useCallback((nextNotice: CaptureNotice, duration = 2400) => {
    window.clearTimeout(noticeTimerRef.current);
    setNotice(nextNotice);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), duration);
  }, []);

  const refreshLinks = useCallback(async () => {
    const records = await listLinks();
    setLinks(records);
    setSelectedId((current) => records.some((link) => link.id === current) ? current : records[0]?.id ?? null);
    setLoading(false);

    if (isTauriRuntime() && !metadataBackfillStartedRef.current) {
      metadataBackfillStartedRef.current = true;
      const pending = records.filter((link) => !link.faviconUrl);
      let nextIndex = 0;
      const worker = async () => {
        while (nextIndex < pending.length) {
          const link = pending[nextIndex++];
          try {
            const enrichedLink = await enrichLinkMetadata(link);
            setLinks((current) => current.map((item) => item.id === enrichedLink.id ? enrichedLink : item));
          } catch {
            // Sites that reject metadata requests keep their local fallback.
          }
        }
      };
      void Promise.all([worker(), worker()]);
    }
  }, []);

  const showNativeCaptureToast = useCallback(async (nextNotice: CaptureNotice, link: LinkRecord) => {
    if (!isTauriRuntime()) return;
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("show_capture_toast", {
      title: nextNotice.title,
      source: nextNotice.source,
      status: nextNotice.status,
      hostname: link.hostname,
      faviconUrl: link.faviconUrl,
      theme,
      motion: settings.animationIntensity,
    });
  }, [settings.animationIntensity, theme]);

  const saveClipboardUrl = useCallback(async (clipboardText: string) => {
    try {
      if (!settings.captureEnabled) return;
      const clipboardUrl = extractClipboardUrl(clipboardText);
      if (!clipboardUrl) return;
      const classified = normalizeAndClassifyUrl(clipboardUrl);
      if (isExcludedHostname(classified.hostname, settings.excludedDomains)) return;
      const result = await captureUrl(clipboardUrl, settings.duplicateBehavior);
      await refreshLinks();
      const nextNotice: CaptureNotice = {
        status: result.wasDuplicate ? "duplicate" : "saved",
        title: result.link.title,
        source: `${result.link.source} · ${result.link.contentType}`,
      };
      showNotice(nextNotice);
      void enrichLinkMetadata(result.link)
        .then((enrichedLink) => {
          setLinks((current) => current.map((link) => link.id === enrichedLink.id ? enrichedLink : link));
        })
        .catch(() => undefined);
      if (settings.notificationsEnabled) await showNativeCaptureToast(nextNotice, result.link);
    } catch {
      // Ordinary copied text is intentionally ignored.
    }
  }, [refreshLinks, settings, showNativeCaptureToast, showNotice]);

  const openLink = useCallback(async (link: LinkRecord) => {
    if (isTauriRuntime()) {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(link.canonicalUrl);
      return;
    }
    window.open(link.canonicalUrl, "_blank", "noopener,noreferrer");
  }, []);

  const copyLink = useCallback(async (link: LinkRecord) => {
    ignoredClipboardRef.current = { text: link.canonicalUrl, expiresAt: Date.now() + 2000 };
    if (isTauriRuntime()) {
      const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
      await writeText(link.canonicalUrl);
    } else {
      await navigator.clipboard.writeText(link.canonicalUrl);
    }
    showNotice({ status: "copied", title: "Link copied", source: link.hostname });
  }, [showNotice]);

  const favoriteLink = useCallback(async (link: LinkRecord) => {
    const updated = await toggleFavorite(link.id);
    setLinks((current) => current.map((item) => (item.id === updated.id ? updated : item)));
  }, []);

  const saveLinkNote = useCallback(async (link: LinkRecord, note: string) => {
    const updated = await updateLinkNote(link.id, note);
    setLinks((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    showNotice({
      status: "saved",
      title: updated.note ? "Note saved" : "Note removed",
      source: link.hostname,
    });
  }, [showNotice]);

  const confirmDelete = useCallback(async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      const removedLinks = pendingDelete.kind === "all" ? links : [pendingDelete.link];
      if (pendingDelete.kind === "all") {
        await clearLinks();
        setActiveSource("All");
        setQuery("");
        showNotice({ status: "deleted", title: "Library cleared", source: "All saved links were removed" }, 7000);
      } else {
        await deleteLink(pendingDelete.link.id);
        showNotice({ status: "deleted", title: "Link deleted", source: pendingDelete.link.hostname }, 7000);
      }
      window.clearTimeout(undoTimerRef.current);
      setUndoLinks(removedLinks);
      undoTimerRef.current = window.setTimeout(() => setUndoLinks(null), 7000);
      setPendingDelete(null);
      await refreshLinks();
    } finally {
      setDeleting(false);
    }
  }, [deleting, links, pendingDelete, refreshLinks, showNotice]);

  const undoDelete = useCallback(async () => {
    if (!undoLinks) return;
    window.clearTimeout(undoTimerRef.current);
    try {
      await restoreLinks(undoLinks);
      setUndoLinks(null);
      await refreshLinks();
      showNotice({ status: "saved", title: "Deletion undone", source: `${undoLinks.length} ${undoLinks.length === 1 ? "link" : "links"} restored` });
    } catch {
      showNotice({ status: "invalid", title: "Undo failed", source: "The deleted links could not be restored" });
    }
  }, [refreshLinks, showNotice, undoLinks]);

  const exportLibrary = useCallback(async () => {
    if (!isTauriRuntime() || dataBusy) return;
    setDataBusy(true);
    try {
      const [{ save }, { writeTextFile }] = await Promise.all([
        import("@tauri-apps/plugin-dialog"),
        import("@tauri-apps/plugin-fs"),
      ]);
      const date = new Date().toISOString().slice(0, 10);
      const path = await save({ defaultPath: `Cofre-backup-${date}.json`, filters: [{ name: "Cofre backup", extensions: ["json"] }] });
      if (!path) return;
      await writeTextFile(path, createLibraryBackup(await listLinks()));
      showNotice({ status: "saved", title: "Backup exported", source: `${links.length} ${links.length === 1 ? "link" : "links"} saved` });
    } catch {
      showNotice({ status: "invalid", title: "Export failed", source: "The backup file could not be written" });
    } finally {
      setDataBusy(false);
    }
  }, [dataBusy, links.length, showNotice]);

  const importLibrary = useCallback(async () => {
    if (!isTauriRuntime() || dataBusy) return;
    setDataBusy(true);
    try {
      const [{ open }, { readTextFile }] = await Promise.all([
        import("@tauri-apps/plugin-dialog"),
        import("@tauri-apps/plugin-fs"),
      ]);
      const path = await open({ multiple: false, directory: false, filters: [{ name: "Cofre backup", extensions: ["json"] }] });
      if (!path || Array.isArray(path)) return;
      const importedLinks = parseLibraryBackup(await readTextFile(path));
      const result = await importLinks(importedLinks);
      await refreshLinks();
      showNotice({
        status: "saved",
        title: "Backup imported",
        source: `${result.imported} added · ${result.duplicates} ${result.duplicates === 1 ? "duplicate" : "duplicates"} merged`,
      });
    } catch {
      showNotice({ status: "invalid", title: "Import failed", source: "Choose a valid Cofre backup file" });
    } finally {
      setDataBusy(false);
    }
  }, [dataBusy, refreshLinks, showNotice]);

  const selectSource = useCallback((source: SourceFilter) => {
    setActiveSource(source);
    setSiteBrowserOpen(false);
    setSiteQuery("");
    setSelectedSiteIndex(0);
  }, []);

  const hideWindow = useCallback(async () => {
    if (!isTauriRuntime()) return;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().hide();
  }, []);

  const changeAutostart = useCallback(async (enabled: boolean) => {
    if (!isTauriRuntime()) return;
    const { enable, disable } = await import("@tauri-apps/plugin-autostart");
    await (enabled ? enable() : disable());
    if (enabled) {
      const { invoke } = await import("@tauri-apps/api/core");
      const executable = await invoke<string>("current_executable");
      localStorage.setItem("cofre-autostart-executable", executable);
    } else {
      localStorage.removeItem("cofre-autostart-executable");
    }
    setAutostartEnabled(enabled);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("link-inbox-theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(LIBRARY_PREFERENCES_KEY, JSON.stringify({ activeSource, sortOrder }));
  }, [activeSource, sortOrder]);

  useEffect(() => {
    if (!loading && activeSource !== "All" && activeSource !== "Favorites" && !sources.includes(activeSource)) {
      setActiveSource("All");
    }
  }, [activeSource, loading, sources]);

  useEffect(() => {
    writeSettings(settings);
    document.documentElement.dataset.motion = settings.animationIntensity;
    if (isTauriRuntime()) {
      void import("@tauri-apps/api/core").then(({ invoke }) => invoke("set_capture_enabled", { enabled: settings.captureEnabled }));
    }
  }, [settings]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    void Promise.all([
      import("@tauri-apps/plugin-autostart"),
      import("@tauri-apps/api/core"),
    ]).then(async ([{ isEnabled, disable, enable }, { invoke }]) => {
      let enabled = await isEnabled();
      const executable = await invoke<string>("current_executable");
      const registeredExecutable = localStorage.getItem("cofre-autostart-executable");
      if (registeredExecutable && registeredExecutable !== executable) {
        await disable();
        await enable();
        localStorage.setItem("cofre-autostart-executable", executable);
        enabled = true;
      }
      if (!disposed) {
        setAutostartEnabled(enabled);
        setAutostartAvailable(true);
      }
    }).catch(() => undefined);
    return () => { disposed = true; };
  }, []);

  useEffect(() => {
    void refreshLinks();
    return () => {
      window.clearTimeout(noticeTimerRef.current);
      window.clearTimeout(undoTimerRef.current);
    };
  }, [refreshLinks]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let stopListening: (() => void) | undefined;

    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      stopListening = await listen<string>("clipboard-text-changed", ({ payload }) => {
        const ignored = ignoredClipboardRef.current;
        ignoredClipboardRef.current = null;
        if (ignored && ignored.text === payload && ignored.expiresAt >= Date.now()) return;
        captureQueueRef.current = captureQueueRef.current.then(() => saveClipboardUrl(payload));
      });
      const stopCaptureStateListening = await listen<boolean>("capture-state-changed", ({ payload }) => {
        setSettings((current) => ({ ...current, captureEnabled: payload }));
      });
      const previousStopListening = stopListening;
      stopListening = () => {
        previousStopListening();
        stopCaptureStateListening();
      };
      if (disposed) stopListening();
    })();

    return () => {
      disposed = true;
      stopListening?.();
    };
  }, [saveClipboardUrl]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      const isTyping = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

      if (pendingDelete) {
        if (event.key === "Escape") {
          event.preventDefault();
          setPendingDelete(null);
        }
        return;
      }

      if (event.key === "Escape" && settingsOpen) {
        event.preventDefault();
        setSettingsOpen(false);
        return;
      }
      if (settingsOpen) return;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === "/" && !isTyping) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (event.key === "Escape") {
        if (siteBrowserOpen) {
          setSiteBrowserOpen(false);
          setSiteQuery("");
        } else if (query) {
          setQuery("");
          searchRef.current?.blur();
        } else {
          void hideWindow();
        }
        return;
      }
      if (siteBrowserOpen) {
        const columnCount = 4;
        if (event.key.startsWith("Arrow") && filteredSources.length > 0) {
          event.preventDefault();
          const offsets: Record<string, number> = {
            ArrowLeft: -1,
            ArrowRight: 1,
            ArrowUp: -columnCount,
            ArrowDown: columnCount,
          };
          const nextIndex = Math.min(
            filteredSources.length - 1,
            Math.max(0, selectedSiteIndex + offsets[event.key]),
          );
          setSelectedSiteIndex(nextIndex);
        } else if (event.key === "Enter" && filteredSources[selectedSiteIndex]) {
          event.preventDefault();
          selectSource(filteredSources[selectedSiteIndex]);
        }
        return;
      }
      if (!isTyping && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        selectSource(activeSource === "Favorites" ? "All" : "Favorites");
        return;
      }
      if (!isTyping && event.shiftKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        setSortOrder((current) => SORT_ORDERS[(SORT_ORDERS.indexOf(current) + 1) % SORT_ORDERS.length]);
        return;
      }
      if (isTyping || !selectedLink) return;

      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        const nextIndex = Math.min(filteredLinks.length - 1, Math.max(0, selectedIndex + direction));
        setSelectedId(filteredLinks[nextIndex]?.id ?? null);
      } else if (event.key === "Enter") {
        void openLink(selectedLink);
      } else if (event.key.toLowerCase() === "c") {
        void copyLink(selectedLink);
      } else if (event.key.toLowerCase() === "f") {
        void favoriteLink(selectedLink);
      } else if (event.key === "Delete") {
        setPendingDelete({ kind: "link", link: selectedLink });
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeSource, copyLink, favoriteLink, filteredLinks, filteredSources, hideWindow, openLink, pendingDelete, query, selectSource, selectedIndex, selectedLink, selectedSiteIndex, settingsOpen, siteBrowserOpen]);

  return (
    <MotionConfig reducedMotion={settings.animationIntensity === "reduced" ? "always" : "never"}>
    <main className="app-shell">
      <TitleBar
        theme={theme}
        onThemeChange={setTheme}
        onRequestClear={() => setPendingDelete({ kind: "all" })}
        canClear={links.length > 0}
        onOpenSettings={() => setSettingsOpen(true)}
        captureEnabled={settings.captureEnabled}
      />

      <section className="library-controls" aria-label="Library controls">
        <label className="search-field">
          <Search aria-hidden="true" size={22} strokeWidth={1.8} />
          <span className="sr-only">{siteBrowserOpen ? "Search websites" : "Search links"}</span>
          <input
            ref={searchRef}
            value={siteBrowserOpen ? siteQuery : query}
            onChange={(event) => {
              if (siteBrowserOpen) {
                setSiteQuery(event.currentTarget.value);
                setSelectedSiteIndex(0);
              } else {
                setQuery(event.currentTarget.value);
              }
            }}
            placeholder={siteBrowserOpen ? "Search websites" : "Search or filter"}
          />
          {(siteBrowserOpen ? siteQuery : query) ? (
            <button
              className="clear-search"
              type="button"
              onClick={() => siteBrowserOpen ? setSiteQuery("") : setQuery("")}
              aria-label="Clear search"
            >
              <X size={16} />
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </label>

        <SourceTabs
          sources={sources}
          sourceMeta={sourceMeta}
          activeSource={activeSource}
          favoriteCount={favoriteCount}
          sortOrder={sortOrder}
          browseOpen={siteBrowserOpen}
          onChange={selectSource}
          onSortChange={setSortOrder}
          onBrowseChange={(open) => {
            setSiteBrowserOpen(open);
            setSiteQuery("");
            setSelectedSiteIndex(0);
            if (open) searchRef.current?.focus();
          }}
        />
      </section>

      <section className="link-list" aria-label={siteBrowserOpen ? "Websites" : "Saved links"} aria-busy={loading}>
        <AnimatePresence initial={false} mode="wait">
          {siteBrowserOpen ? (
            <motion.div
              className="site-browser"
              key="site-browser"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 12 }}
              transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {filteredSources.map((source, index) => {
                const metadata = sourceMeta[source];
                if (!metadata) return null;
                return (
                  <button
                    className={`site-browser-item${selectedSiteIndex === index ? " selected" : ""}`}
                    key={source}
                    type="button"
                    onClick={() => selectSource(source)}
                    onMouseEnter={() => setSelectedSiteIndex(index)}
                  >
                    <span className="site-browser-icon">
                      <SiteFavicon hostname={metadata.hostname} preferredUrl={metadata.faviconUrl} size={24} className="site-favicon" />
                    </span>
                    <strong title={source}>{source}</strong>
                    <small>{metadata.count}</small>
                  </button>
                );
              })}
              {filteredSources.length === 0 ? <p className="no-websites">No websites found</p> : null}
            </motion.div>
          ) : (
            <motion.div
              className="link-results"
              key="link-results"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <AnimatePresence initial={false} mode="popLayout">
                {filteredLinks.map((link, index) => (
                  <LinkRow
                    key={link.id}
                    link={link}
                    index={index + 1}
                    selected={link.id === selectedLink?.id}
                    onSelect={() => setSelectedId(link.id)}
                    onOpen={() => void openLink(link)}
                    onCopy={() => void copyLink(link)}
                    onFavorite={() => void favoriteLink(link)}
                    onDelete={() => setPendingDelete({ kind: "link", link })}
                    onNoteSave={(note) => saveLinkNote(link, note)}
                  />
                ))}
              </AnimatePresence>

              {!loading && filteredLinks.length === 0 ? (
                <div className="empty-state">
                  <Inbox size={27} strokeWidth={1.5} />
                  <strong>{links.length === 0 ? "Your Cofre is empty" : "No matching links"}</strong>
                  <span>{links.length === 0 ? "Copy any web link with Ctrl + C" : "Try another source or search"}</span>
                </div>
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <footer className="shortcut-bar">
        {siteBrowserOpen ? (
          <>
            <span><kbd>↑↓←→</kbd> Navigate</span>
            <span><kbd>Enter</kbd> Select</span>
            <span><kbd>Esc</kbd> Links</span>
          </>
        ) : (
          <>
            <span><kbd>↑↓</kbd> Navigate</span>
            <span><kbd>Enter</kbd> Open</span>
            <span><kbd>C</kbd> Copy</span>
            <span><kbd>F</kbd> Favorite</span>
            <span><kbd>/</kbd> Filter</span>
          </>
        )}
      </footer>

      <AnimatePresence>
        {notice ? (
          <motion.div
            className={`inline-notice notice-${notice.status}`}
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
            role="status"
          >
            {notice.status === "invalid" ? <CircleAlert size={18} /> : <Check size={18} />}
            <span><strong>{notice.title}</strong><small>{notice.source}</small></span>
            {undoLinks && notice.status === "deleted" ? (
              <button className="notice-action" type="button" onClick={() => void undoDelete()}>Undo</button>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {pendingDelete ? (
          <motion.div
            className="confirm-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onMouseDown={(event) => {
              if (event.currentTarget === event.target && !deleting) setPendingDelete(null);
            }}
          >
            <motion.div
              className="confirm-dialog"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="delete-dialog-title"
              aria-describedby="delete-dialog-description"
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <span className="confirm-icon" aria-hidden="true"><Trash2 size={19} /></span>
              <div className="confirm-copy">
                <strong id="delete-dialog-title">
                  {pendingDelete.kind === "all" ? "Clear the entire library?" : "Delete this link?"}
                </strong>
                <p id="delete-dialog-description">
                  {pendingDelete.kind === "all"
                    ? `${links.length} saved ${links.length === 1 ? "link" : "links"} will be removed. You can undo briefly.`
                    : pendingDelete.link.title}
                </p>
              </div>
              <div className="confirm-actions">
                <button type="button" className="dialog-button" autoFocus onClick={() => setPendingDelete(null)} disabled={deleting}>Cancel</button>
                <button type="button" className="dialog-button danger-button" onClick={() => void confirmDelete()} disabled={deleting}>
                  {deleting ? "Removing..." : pendingDelete.kind === "all" ? "Clear all" : "Delete"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <SettingsPanel
        open={settingsOpen}
        settings={settings}
        autostartEnabled={autostartEnabled}
        autostartAvailable={autostartAvailable}
        dataBusy={dataBusy}
        onChange={setSettings}
        onAutostartChange={(enabled) => void changeAutostart(enabled)}
        onExport={() => void exportLibrary()}
        onImport={() => void importLibrary()}
        onClose={() => setSettingsOpen(false)}
      />
    </main>
    </MotionConfig>
  );
}

export default App;
