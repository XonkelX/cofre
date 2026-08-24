import { THEME_NAMES } from "./types";

const params = new URLSearchParams(window.location.search);
const requestedTheme = params.get("theme");
const storedTheme = localStorage.getItem("link-inbox-theme");
const theme = requestedTheme ?? storedTheme;

if (theme && THEME_NAMES.includes(theme as (typeof THEME_NAMES)[number])) {
  document.documentElement.dataset.theme = theme;
}

const requestedMotion = params.get("motion");
if (requestedMotion === "full" || requestedMotion === "reduced") {
  document.documentElement.dataset.motion = requestedMotion;
}
