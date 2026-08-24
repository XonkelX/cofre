import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ListX, Minus, Palette, Settings, Square, X } from "lucide-react";
import { isTauriRuntime } from "../lib/runtime";
import type { ThemeName } from "../types";

interface TitleBarProps {
  theme: ThemeName;
  onThemeChange: (theme: ThemeName) => void;
  onRequestClear: () => void;
  canClear: boolean;
  onOpenSettings: () => void;
  captureEnabled: boolean;
}

interface ThemeOption {
  id: ThemeName;
  label: string;
  colors: [string, string, string, string];
}

const THEME_OPTIONS: ThemeOption[] = [
  { id: "ember", label: "Ember Forge", colors: ["#16100e", "#ff5d3a", "#f6bd60", "#9a6aff"] },
  { id: "cyberpunk", label: "Cyborg Neon", colors: ["#060417", "#00fff7", "#ff2e97", "#fcee0a"] },
  { id: "crystal", label: "Crystal Glass", colors: ["#e8f5f7", "#23a6b8", "#d95c9a", "#7b61d1"] },
  { id: "catppuccin", label: "Catppuccin Mocha", colors: ["#1e1e2e", "#89b4fa", "#f5c2e7", "#fab387"] },
  { id: "kanagawa", label: "Kanagawa Ink", colors: ["#1f1f28", "#7e9cd8", "#d27e99", "#dca561"] },
];

async function withCurrentWindow(action: "minimize" | "toggleMaximize" | "hide") {
  if (!isTauriRuntime()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("main_window_action", { action });
}

export function TitleBar({ theme, onThemeChange, onRequestClear, canClear, onOpenSettings, captureEnabled }: TitleBarProps) {
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeControlRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!themeMenuOpen) return;

    function closeOnOutsidePress(event: PointerEvent) {
      if (!themeControlRef.current?.contains(event.target as Node)) setThemeMenuOpen(false);
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setThemeMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", closeOnOutsidePress);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePress);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [themeMenuOpen]);

  function selectTheme(nextTheme: ThemeName) {
    onThemeChange(nextTheme);
    setThemeMenuOpen(false);
  }

  return (
    <header className="title-bar" data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <img className="brand-mark" src="/cofre-icon.png" alt="" />
        <span data-tauri-drag-region>Cofre</span>
        <i className={`capture-indicator${captureEnabled ? "" : " paused"}`} title={captureEnabled ? "Automatic capture is active" : "Automatic capture is paused"} />
      </div>
      <div className="title-actions">
        <button
          className="title-button clear-library"
          type="button"
          onClick={onRequestClear}
          disabled={!canClear}
          title="Clear library"
          aria-label="Clear all saved links"
        >
          <ListX size={16} />
        </button>
        <button className="title-button" type="button" onClick={onOpenSettings} title="Settings" aria-label="Open settings">
          <Settings size={16} />
        </button>
        <div className="theme-control" ref={themeControlRef}>
          <button
            className="title-button"
            type="button"
            onClick={() => setThemeMenuOpen((current) => !current)}
            title="Choose theme"
            aria-label="Choose theme"
            aria-haspopup="menu"
            aria-expanded={themeMenuOpen}
          >
            <Palette size={16} />
          </button>
          <AnimatePresence>
            {themeMenuOpen ? (
              <motion.div
                className="theme-menu"
                role="menu"
                aria-label="Themes"
                initial={{ opacity: 0, y: -5, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -3, scale: 0.98 }}
                transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
              >
                {THEME_OPTIONS.map((option) => (
                  <button
                    className={`theme-option${theme === option.id ? " selected" : ""}`}
                    key={option.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={theme === option.id}
                    onClick={() => selectTheme(option.id)}
                  >
                    <span className="theme-swatches" aria-hidden="true">
                      {option.colors.map((color) => <i key={color} style={{ backgroundColor: color }} />)}
                    </span>
                    <span>{option.label}</span>
                    {theme === option.id ? <Check size={14} aria-hidden="true" /> : null}
                  </button>
                ))}
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
        <button className="title-button" type="button" onClick={() => void withCurrentWindow("minimize")} title="Minimize" aria-label="Minimize">
          <Minus size={16} />
        </button>
        <button className="title-button" type="button" onClick={() => void withCurrentWindow("toggleMaximize")} title="Maximize" aria-label="Maximize">
          <Square size={13} />
        </button>
        <button className="title-button close" type="button" onClick={() => void withCurrentWindow("hide")} title="Close to tray" aria-label="Close to tray">
          <X size={18} />
        </button>
      </div>
    </header>
  );
}
