export type DuplicateBehavior = "refresh" | "ignore";
export type AnimationIntensity = "full" | "reduced";

export interface CofreSettings {
  captureEnabled: boolean;
  notificationsEnabled: boolean;
  duplicateBehavior: DuplicateBehavior;
  excludedDomains: string[];
  animationIntensity: AnimationIntensity;
}

const SETTINGS_KEY = "cofre-settings-v1";

export const DEFAULT_SETTINGS: CofreSettings = {
  captureEnabled: true,
  notificationsEnabled: true,
  duplicateBehavior: "refresh",
  excludedDomains: [],
  animationIntensity: "full",
};

export function readSettings(): CofreSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as Partial<CofreSettings>;
    return {
      captureEnabled: stored.captureEnabled ?? DEFAULT_SETTINGS.captureEnabled,
      notificationsEnabled: stored.notificationsEnabled ?? DEFAULT_SETTINGS.notificationsEnabled,
      duplicateBehavior: stored.duplicateBehavior === "ignore" ? "ignore" : "refresh",
      excludedDomains: Array.isArray(stored.excludedDomains)
        ? stored.excludedDomains.filter((domain): domain is string => typeof domain === "string")
        : [],
      animationIntensity: stored.animationIntensity === "reduced" ? "reduced" : "full",
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function writeSettings(settings: CofreSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function normalizeExcludedDomains(value: string): string[] {
  return Array.from(new Set(
    value
      .split(/[\s,]+/)
      .map((domain) => domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0])
      .filter(Boolean),
  ));
}

export function isExcludedHostname(hostname: string, excludedDomains: string[]): boolean {
  const normalized = hostname.toLowerCase().replace(/^www\./, "");
  return excludedDomains.some((domain) => normalized === domain || normalized.endsWith(`.${domain}`));
}
