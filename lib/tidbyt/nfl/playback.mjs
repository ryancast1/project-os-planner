import {
  getBoard,
  gamesForWeek,
  gameOptions,
  active,
  featuredGames,
  weeklyPages,
  renderBoxes,
  box,
} from "./nfl-slate.mjs";
import { normalize, renderNFL } from "./nfl-renderer.mjs";
import { series, render } from "./nfl-probability.mjs";

// Only public scoreboard responses are shared across the NFL apps.
// Expired results are never served after provider failure.
export function scoreboard(request = fetch, clock = Date.now) {
  const cache = new Map();
  return async function get(path, field = "events") {
    const now = clock();
    const hit = cache.get(path);
    if (hit && now < hit.until) return hit.pending;
    const pending = (async () => {
      for (const host of ["site.api.espn.com", "site.web.api.espn.com"]) {
        try {
          const response = await request(
            "https://" + host + "/apis/site/v2/sports/football/nfl/" + path,
            {
              signal: AbortSignal.timeout(1200),
              cache: "no-store",
              redirect: "error",
              headers: {
                "User-Agent": "Mozilla/5.0",
                Accept: "application/json",
              },
            },
          );
          if (!response.ok || Number(response.headers.get("age")) > 90)
            continue;
          const data = await response.json();
          if (
            Array.isArray(data[field]) &&
            (data[field].length ||
              field === "winprobability" ||
              data.leagues?.length)
          )
            return data;
        } catch {
          /* Retry the other provider host once. */
        }
      }
      throw Error("Scores unavailable");
    })();
    cache.set(path, { pending, until: now + 14000 });
    if (cache.size > 20) cache.delete(cache.keys().next().value);
    try {
      return await pending;
    } catch (error) {
      if (cache.get(path)?.pending === pending) cache.delete(path);
      throw error;
    }
  };
}
const get = scoreboard();

export async function weeklyGames(read = get, now = new Date()) {
  return gameOptions(await getBoard(read, now));
}

export async function football(
  renderer,
  seconds,
  read = get,
  now = new Date(),
  game = "",
) {
  const events = gamesForWeek(await getBoard(read, now));
  if (!events.length) return null;
  let frames;
  const games = featuredGames(events, game, now);
  if (renderer === "nfl-week") {
    frames = weeklyPages(events).map((page) => renderBoxes(page.map(box)));
  } else if (renderer === "nfl-probability") {
    const live = games.filter(active);
    if (!live.length) return null;
    if (live.length > 16) throw Error("Too many live games");
    // One missing ESPN chart should not take the other games off screen.
    const results = await Promise.allSettled(
      live.map(async (match) => {
        const summary = await read(
          "summary?event=" + match.id,
          "winprobability",
        );
        if (
          summary.header?.id &&
          String(summary.header.id) !== String(match.id)
        )
          throw Error("Wrong game");
        if (
          !summary.winprobability?.length ||
          summary.header?.competitions?.[0]?.status?.type?.completed
        )
          return null;
        return render(series(match, summary));
      }),
    );
    frames = results.flatMap((r) =>
      r.status === "fulfilled" && r.value ? [r.value] : [],
    );
    if (!frames.length) {
      const failed = results.find((r) => r.status === "rejected");
      if (failed) throw failed.reason;
      return null;
    }
  } else {
    if (!games.length) return null;
    frames = games.map((match) => renderNFL(normalize(match)));
  }
  if (frames.length > 16) throw Error("Too many NFL pages");
  // Each game or weekly page gets the saved time within the WebP and device limits.
  const perPage = Math.min(
    seconds,
    Math.floor(295 / frames.length),
    frames.length > 1 ? 65 : 295,
  );
  return {
    frames,
    delay: frames.length === 1 ? 1000 : perPage * 1000,
    dwell: perPage * frames.length,
  };
}
