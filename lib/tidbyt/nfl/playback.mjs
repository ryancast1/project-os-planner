import {
  getBoard,
  gamesForWeek,
  gameOptions,
  plan,
  renderBoxes,
  box,
} from "./nfl-slate.mjs";
import { normalize, renderNFL } from "./nfl-renderer.mjs";
import { series, render } from "./nfl-probability.mjs";

// Only public scoreboard responses are shared between the two renderers.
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
            (data[field].length || field === "winprobability")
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
  if (!events.length) throw Error("No supported games");
  let frames;
  let weekly = false;
  if (renderer === "nfl-probability") {
    const selected = events.find((e) => String(e.id) === game);
    const live = (selected ? [selected] : events).filter(
      (e) => e.status.type.state === "in",
    );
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
    const { mode, pages } = plan(events, game, now);
    if (!pages.length || pages.length > 16) throw Error("No supported slate");
    weekly = mode === "slate";
    frames = pages.map((page) =>
      weekly ? renderBoxes(page.map(box)) : renderNFL(normalize(page[0])),
    );
  }
  // Whole seconds keep the animated WebP aligned with Tronbyt's dwell header.
  const perPage = weekly
    ? 5
    : Math.min(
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
