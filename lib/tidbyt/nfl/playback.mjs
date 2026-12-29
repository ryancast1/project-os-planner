import { getBoard, plan, renderBoxes, box } from "./nfl-slate.mjs";
import { normalize, renderNFL } from "./nfl-renderer.mjs";
import { chooseGames } from "./nfl-select.mjs";
import { pick, series, render } from "./nfl-probability.mjs";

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
          if (Array.isArray(data[field]) && data[field].length) return data;
        } catch {
          /* Retry the other provider host once. */
        }
      }
      throw Error("Scores unavailable");
    })();
    cache.set(path, { pending, until: now + 14000 });
    if (cache.size > 6) cache.delete(cache.keys().next().value);
    try {
      return await pending;
    } catch (error) {
      if (cache.get(path)?.pending === pending) cache.delete(path);
      throw error;
    }
  };
}
const get = scoreboard();

export async function football(
  renderer,
  seconds,
  read = get,
  now = new Date(),
) {
  const second = renderer === "nfl-probability";
  const board = await getBoard(read, now);
  const events = board.events.filter(
    (e) => !/(CANCEL|POSTPON)/.test(e.status?.type?.name ?? ""),
  );
  const selection = plan(events, second, now);
  let frames;
  if (selection.pages) {
    frames = selection.pages.map((page) =>
      selection.mode === "featured"
        ? renderNFL(normalize(page[0]))
        : renderBoxes(page.map(box)),
    );
  } else if (second) {
    const game = pick(events);
    if (!game) throw Error("No available game");
    const summary = await read("summary?event=" + game.id, "winprobability");
    if (summary.header?.id && String(summary.header.id) !== String(game.id))
      throw Error("Wrong game");
    frames = [render(series(game, summary))];
  } else {
    const games = chooseGames(events, now);
    if (!games.length || games.length > 16) throw Error("No supported slate");
    frames = games.map((event) => renderNFL(normalize(event)));
  }
  // Fit the whole selected slate into one turn, even when a busy rotation
  // would previously revisit the same two-game batch every time.
  return {
    frames,
    delay: Math.max(
      100,
      Math.floor((Math.min(15, seconds) * 1000) / frames.length),
    ),
  };
}
