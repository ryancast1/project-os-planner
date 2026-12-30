export type WindowET = { start: string; end: string };
export const categories = ["Weather", "Markets", "Personal", "Fun"] as const;
export type Category = (typeof categories)[number];
export type Assignment = Category | "None";
export type Display = WindowET & {
  brightness: number;
  night: "disabled" | "blank" | "clock";
};
export type Placement = {
  id: string;
  app: string;
  category?: Assignment;
  name: string;
  seconds: number;
  enabled: boolean;
  window?: WindowET;
  settings: Record<string, string>;
};
export type Override = { id: string; until: number | null };
export type Rotation = {
  dark: boolean;
  rainAt?: number | null;
  marketAt?: Partial<Record<string, number>> | null;
  revision: number;
  catalog: App[];
  eligible: string[];
  reasons: Record<string, string>;
  expiry: number | null;
  playback: Partial<
    Record<
      "simulation" | "screen",
      {
        id: string | null;
        at: number | null;
        recent: boolean;
        errors: number;
        lastError: number | null;
        frames: number;
        bytes: number;
        revision: number | null;
      }
    >
  >;
  rows: Placement[];
  pins: Override[];
  mutes: Override[];
  mutedCategories: Category[];
  categoryLayout: string[];
  display: Display;
};
export type Command =
  | { type: "categorize"; id: string; category: Assignment; to?: number }
  | { type: "categoryMute"; category: Category; muted: boolean }
  | { type: "save"; row: Placement; copyFrom?: string }
  | { type: "remove"; id: string }
  | { type: "pin" | "mute"; id: string; until: number | null | false }
  | { type: "duration"; seconds: Record<string, number> }
  | { type: "move"; id: string; to: number; pinned: boolean }
  | { type: "display"; display: Display }
  | { type: "normal" };

export const radarZoom = ["24", "34", "65"];
export const radarLoop = ["5", "10"];
export const markets: Record<string, string> = {
  dow: "Dow",
  sp500: "S&P 500",
  nasdaq: "Nasdaq",
  symbol: "Stock symbol",
};
export const tidbytDevice = "nyc-test";
export type Definition = {
  name: string;
  renderer:
    | "movie-night"
    | "subway"
    | "radar"
    | "rain"
    | "stocks"
    | "markets"
    | "bitcoin"
    | "pixels"
    | "treasury"
    | "weather"
    | "forecast"
    | "elapsed"
    | "trich"
    | "indoor"
    | "inout"
    | "barometer"
    | "dashboard"
    | "nfl"
    | "nfl-probability";
  movieTitle?: string | null;
  defaults: Record<string, string>;
  privacy: "private";
  delayMs?: number;
  palette?: Record<string, string>;
  frames?: string[][];
};
export type App = Definition & {
  id: string;
  version: number;
  defaultCategory: Category;
};
export function marketFeed(renderer: string, settings: Record<string, string>) {
  if (renderer === "bitcoin" || renderer === "markets") return renderer;
  if (renderer === "stocks" && Object.hasOwn(markets, settings?.market))
    return settings.market === "symbol"
      ? "symbol:" + settings.symbol
      : settings.market;
  return null;
}
export function createPlacement(def: App): Placement {
  return {
    id: crypto.randomUUID(),
    app: def.id,
    category: def.defaultCategory,
    name: def.id === "stocks" ? "S&P 500" : def.name,
    settings: { ...def.defaults },
    seconds: 15,
    enabled: true,
  };
}
function checkWindow({ start, end }: WindowET) {
  if (
    ![start, end].every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) ||
    start === end
  )
    throw Error("Choose different start and end times.");
}
export const minSeconds = 5;
export const maxSeconds = 86400;
export function adjustDuration(current: number, direction: 1 | -1) {
  return Math.max(minSeconds, Math.min(maxSeconds, current + direction * 5));
}
export function validateDuration(seconds: number) {
  if (
    !Number.isSafeInteger(seconds) ||
    seconds < minSeconds ||
    seconds > maxSeconds
  )
    throw Error("Choose a whole number of seconds from 5 to 86,400.");
}
export function validate(row: Placement, def: Definition) {
  if (
    !row ||
    typeof row.name !== "string" ||
    !row.name.trim() ||
    row.name.length > 80
  )
    throw Error("Give this app a name up to 80 characters.");
  if (
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.id) ||
    typeof row.enabled !== "boolean"
  )
    throw Error("Invalid app instance.");
  validateDuration(row.seconds);
  if (row.window) checkWindow(row.window);
  const s = row.settings;
  if (
    !def ||
    !s ||
    Array.isArray(s) ||
    typeof s !== "object" ||
    (def.renderer === "nfl" || def.renderer === "nfl-probability"
      ? Object.keys(s).some((key) => key !== "game") ||
        ("game" in s &&
          (typeof s.game !== "string" || !/^\d{1,12}$/.test(s.game)))
      : def.renderer === "radar"
        ? Object.keys(s).some(
            (k) => !["zoom", "loop", "wetOnly"].includes(k),
          ) ||
          ("wetOnly" in s && s.wetOnly !== "true")
        : Object.keys(s).length !== Object.keys(def.defaults).length) ||
    !Object.keys(def.defaults).every((k) => typeof s[k] === "string")
  )
    throw Error("Invalid app settings.");
  if (
    def.renderer === "radar" &&
    (!radarZoom.includes(s.zoom) || !radarLoop.includes(s.loop))
  )
    throw Error("Choose a radar width and loop duration.");
  if (
    def.renderer === "rain" &&
    (!["Live", "Wet", "Dry"].includes(s.sample) ||
      !/^#[0-9a-f]{6}$/i.test(s.accent))
  )
    throw Error("Invalid rain settings.");
  if (
    def.renderer === "stocks" &&
    (!Object.hasOwn(markets, s.market) ||
      (s.market === "symbol"
        ? !/^[A-Z][A-Z0-9.-]{0,11}$/.test(s.symbol)
        : s.symbol !== ""))
  )
    throw Error("Check the market and symbol.");
}

export function screenWarning(state: Rotation, syncError: boolean) {
  const screen = state.playback.screen;
  if (syncError) return "Couldn’t sync the latest settings.";
  if (!screen?.at) return "Waiting for the screen’s first request.";
  if (!screen.recent) return "The screen hasn’t checked in recently.";
  if (
    (screen.lastError ?? 0) > screen.at ||
    Object.values(state.reasons).some((reason) =>
      reason.startsWith("Render failed"),
    )
  )
    return "An app failed to render. Retrying soon.";
  return null;
}
