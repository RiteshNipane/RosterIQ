import range from "../../demo-range.json";

export const DEMO_RANGE = range;

export function hasSeededConstraints(month: string): boolean {
  return month >= DEMO_RANGE.start && month <= DEMO_RANGE.end;
}

export function isValidMonth(month: string | null | undefined): month is string {
  return Boolean(month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month));
}

export function preferredMonthFromBrowser(): string {
  if (typeof window === "undefined") return DEMO_RANGE.default;
  const fromUrl = new URL(window.location.href).searchParams.get("month");
  if (isValidMonth(fromUrl)) return fromUrl;
  const fromViewer = window.localStorage.getItem("rosteriq:view-month");
  return isValidMonth(fromViewer) ? fromViewer : DEMO_RANGE.default;
}

export function savePreferredMonth(month: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem("rosteriq:view-month", month);
  const url = new URL(window.location.href);
  url.searchParams.set("month", month);
  window.history.replaceState(window.history.state, "", url);
}

export function shouldSkipWorkspaceSaveForMonthView(skipNextSave: boolean): boolean {
  return skipNextSave;
}
