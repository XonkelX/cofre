import { useEffect } from "react";
import { Check, CircleAlert, Info, Pause, ShieldBan, X } from "lucide-react";
import { motion } from "motion/react";
import { isTauriRuntime } from "../lib/runtime";
import { SiteFavicon } from "./SiteFavicon";

interface CaptureToastProps {
  params: URLSearchParams;
}

const STATUS_LABELS: Record<string, string> = {
  saved: "Saved to Cofre",
  duplicate: "Already in Cofre",
  paused: "Capture paused",
  excluded: "Website excluded",
  invalid: "Could not save",
};

function StatusIcon({ status }: { status: string }) {
  if (status === "duplicate") return <Info size={13} />;
  if (status === "paused") return <Pause size={13} />;
  if (status === "excluded") return <ShieldBan size={13} />;
  if (status === "invalid") return <CircleAlert size={13} />;
  return <Check size={13} strokeWidth={2.4} />;
}

async function closeToast() {
  if (!isTauriRuntime()) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().close();
}

export function CaptureToast({ params }: CaptureToastProps) {
  const status = params.get("status") ?? "saved";
  const title = params.get("title") ?? "Saved to Cofre";
  const source = params.get("source") ?? "Web · Webpage";
  const hostname = params.get("hostname") ?? "cofre.local";
  const faviconUrl = params.get("faviconUrl") || null;

  useEffect(() => {
    const timer = window.setTimeout(() => void closeToast(), 3800);
    return () => window.clearTimeout(timer);
  }, []);

  async function openCofre() {
    if (!isTauriRuntime()) return;
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("focus_main_window");
    await closeToast();
  }

  return (
    <motion.main
      className={`capture-toast-shell status-${status}`}
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <span className="capture-status-rail" aria-hidden="true" />
      <button
        className="capture-open"
        type="button"
        aria-label={`${STATUS_LABELS[status] ?? "Cofre notification"}: ${title}. Open Cofre`}
        onClick={() => void openCofre()}
      >
        <span className="capture-site-icon">
          <SiteFavicon hostname={hostname} preferredUrl={faviconUrl} size={26} className="site-favicon" />
          <i className="capture-status-badge" aria-hidden="true"><StatusIcon status={status} /></i>
        </span>
        <span className="capture-toast-copy">
          <small>{STATUS_LABELS[status] ?? "Cofre notification"}</small>
          <strong title={title}>{title}</strong>
          <span title={source}>{source}</span>
        </span>
      </button>
      <button className="capture-dismiss" type="button" onClick={() => void closeToast()} aria-label="Dismiss notification" title="Dismiss">
        <X size={17} />
      </button>
    </motion.main>
  );
}
