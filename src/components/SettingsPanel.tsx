import { AnimatePresence, motion } from "motion/react";
import { Bell, CopyCheck, Download, Gauge, MonitorUp, Pause, ShieldBan, Upload, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { normalizeExcludedDomains, type CofreSettings } from "../lib/settings";

interface SettingsPanelProps {
  open: boolean;
  settings: CofreSettings;
  autostartEnabled: boolean;
  autostartAvailable: boolean;
  dataBusy: boolean;
  onChange: (settings: CofreSettings) => void;
  onAutostartChange: (enabled: boolean) => void;
  onExport: () => void;
  onImport: () => void;
  onClose: () => void;
}

interface SettingToggleProps {
  checked: boolean;
  disabled?: boolean;
  label: string;
  description: string;
  icon: ReactNode;
  onChange: (checked: boolean) => void;
}

function SettingToggle({ checked, disabled, label, description, icon, onChange }: SettingToggleProps) {
  return (
    <div className="setting-row">
      <span className="setting-icon" aria-hidden="true">{icon}</span>
      <span className="setting-copy"><strong>{label}</strong><small>{description}</small></span>
      <button
        className={`switch${checked ? " active" : ""}`}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      ><i /></button>
    </div>
  );
}

export function SettingsPanel({ open, settings, autostartEnabled, autostartAvailable, dataBusy, onChange, onAutostartChange, onExport, onImport, onClose }: SettingsPanelProps) {
  const [excludedText, setExcludedText] = useState(settings.excludedDomains.join("\n"));

  useEffect(() => {
    if (open) setExcludedText(settings.excludedDomains.join("\n"));
  }, [open, settings.excludedDomains]);

  return (
    <AnimatePresence>
      {open ? (
        <motion.section
          className="settings-panel"
          aria-label="Cofre settings"
          initial={{ opacity: 0, x: 18 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 14 }}
          transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <header className="settings-header">
            <div><strong>Settings</strong><span>Cofre stays quiet until you need it.</span></div>
            <button type="button" onClick={onClose} aria-label="Close settings" title="Close settings"><X size={18} /></button>
          </header>

          <div className="settings-scroll">
            <p className="settings-section-label">System</p>
            <SettingToggle
              checked={autostartEnabled}
              disabled={!autostartAvailable}
              label="Start with Windows"
              description={autostartAvailable ? "Keep Cofre ready in the system tray." : "Available in the installed Windows app."}
              icon={<MonitorUp size={17} />}
              onChange={onAutostartChange}
            />
            <SettingToggle
              checked={settings.captureEnabled}
              label="Automatic capture"
              description="Save copied web links while Cofre is running."
              icon={settings.captureEnabled ? <CopyCheck size={17} /> : <Pause size={17} />}
              onChange={(captureEnabled) => onChange({ ...settings, captureEnabled })}
            />
            <SettingToggle
              checked={settings.notificationsEnabled}
              label="Capture notifications"
              description="Show a small confirmation after saving a link."
              icon={<Bell size={17} />}
              onChange={(notificationsEnabled) => onChange({ ...settings, notificationsEnabled })}
            />

            <p className="settings-section-label">Capture rules</p>
            <label className="setting-field">
              <span><CopyCheck size={17} aria-hidden="true" /><strong>Copied duplicates</strong></span>
              <select
                value={settings.duplicateBehavior}
                onChange={(event) => onChange({ ...settings, duplicateBehavior: event.currentTarget.value as CofreSettings["duplicateBehavior"] })}
              >
                <option value="refresh">Move to the top</option>
                <option value="ignore">Leave in place</option>
              </select>
            </label>
            <label className="setting-field excluded-field">
              <span><ShieldBan size={17} aria-hidden="true" /><strong>Excluded websites</strong></span>
              <textarea
                value={excludedText}
                placeholder="example.com, work.internal"
                onChange={(event) => setExcludedText(event.currentTarget.value)}
                onBlur={() => {
                  const excludedDomains = normalizeExcludedDomains(excludedText);
                  setExcludedText(excludedDomains.join("\n"));
                  onChange({ ...settings, excludedDomains });
                }}
              />
              <small>Separate domains with commas or new lines.</small>
            </label>

            <p className="settings-section-label">Motion</p>
            <div className="setting-field motion-setting">
              <span><Gauge size={17} aria-hidden="true" /><strong>Animation intensity</strong></span>
              <div className="segmented-control" role="group" aria-label="Animation intensity">
                {(["full", "reduced"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={settings.animationIntensity === value ? "active" : ""}
                    aria-pressed={settings.animationIntensity === value}
                    onClick={() => onChange({ ...settings, animationIntensity: value })}
                  >{value === "full" ? "Full" : "Reduced"}</button>
                ))}
              </div>
            </div>

            <p className="settings-section-label">Library data</p>
            <div className="data-actions">
              <button type="button" onClick={onExport} disabled={dataBusy}>
                <Download size={16} aria-hidden="true" /> Export
              </button>
              <button type="button" onClick={onImport} disabled={dataBusy}>
                <Upload size={16} aria-hidden="true" /> Import
              </button>
            </div>
          </div>
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}
