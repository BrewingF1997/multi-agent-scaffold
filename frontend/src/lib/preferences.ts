export type ThemePreference = "light" | "dark";

const THEME_KEY = "agent-workshop-theme";
const COMPACT_KEY = "agent-workshop-sidebar";

export function getTheme(): ThemePreference {
  return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
}

export function setTheme(theme: ThemePreference): void {
  localStorage.setItem(THEME_KEY, theme);
  document.documentElement.dataset.theme = theme;
  window.dispatchEvent(new CustomEvent("preferences:changed"));
}

export function getSidebarCompact(): boolean {
  return localStorage.getItem(COMPACT_KEY) === "compact";
}

export function setSidebarCompact(compact: boolean): void {
  localStorage.setItem(COMPACT_KEY, compact ? "compact" : "expanded");
  window.dispatchEvent(new CustomEvent("preferences:changed"));
}

