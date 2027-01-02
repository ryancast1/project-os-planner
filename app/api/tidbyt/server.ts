import { movieFrames } from "@/lib/tidbyt/renderers/movie.mjs";
import { unstable_cache } from "next/cache";
import { nightClock } from "@/lib/tidbyt/night.mjs";
import { createRadar, download } from "@/lib/tidbyt/radar/history.mjs";
import { createSubway } from "@/lib/tidbyt/subway/arrivals.mjs";
import { subwayFrames } from "@/lib/tidbyt/subway/board.mjs";
import { football } from "@/lib/tidbyt/nfl/playback.mjs";
import { createClient } from "@supabase/supabase-js";
import {
  encodeFrames,
  renderFrames,
  frameDelay,
  trichTurn,
} from "@/lib/tidbyt/frames.mjs";
import {
  validate,
  type Placement,
  type Definition,
} from "@/lib/tidbyt/rotation";

const subway = createSubway();

// Only immutable public tiles enter the shared cache, never a device response.
const radar = createRadar(
  unstable_cache(download, ["ues-radar-z7-v1"], { revalidate: 3 * 3600 }),
);

export const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
export function database(authorization?: string) {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: authorization
        ? { headers: { Authorization: authorization } }
        : undefined,
    },
  );
}
export async function render(
  row: Placement | null,
  definition: Definition | null,
  clock?: { at: number; seconds: number },
  segment?: { dwell: number; remaining: number },
) {
  if (clock) {
    const { frames, delays } = nightClock(clock.at, clock.seconds);
    return encodeFrames(frames, delays);
  }
  if (!row) return encodeFrames([new Uint8Array(6144)]);
  if (!definition) throw Error("Unknown app.");
  validate(row, definition);
  if (definition.renderer === "trich") {
    const { frames, delays } = trichTurn(definition, row.seconds, segment);
    return encodeFrames(frames, delays);
  }
  if (definition.renderer === "movie-night") {
    if (!definition.movieTitle) return null;
    const { frames, delay } = movieFrames(definition.movieTitle, row.seconds);
    return encodeFrames(frames, delay);
  }
  if (definition.renderer === "subway") {
    // Keep long turns within the encoder's 65,535 ms per-frame limit.
    const half = row.seconds / (2 * Math.ceil(row.seconds / 130));
    return encodeFrames(
      subwayFrames(await subway(half)),
      Math.round(half * 1000),
    );
  }
  if (definition.renderer === "radar")
    return radar({
      zoom: row.settings.zoom,
      wetOnly: row.settings.wetOnly === "true",
      loop: String(Math.min(row.seconds, Number(row.settings.loop))),
    });
  if (
    definition.renderer === "nfl-week" ||
    definition.renderer === "nfl" ||
    definition.renderer === "nfl-probability"
  ) {
    const turn = await football(
      definition.renderer,
      row.seconds,
      undefined,
      undefined,
      definition.renderer === "nfl-probability"
        ? definition.nflGame
        : row.settings.game,
    );
    if (!turn) return null;
    return {
      image: await encodeFrames(turn.frames, turn.delay),
      dwell: turn.dwell,
    };
  }
  const seconds = segment?.dwell ?? row.seconds;
  return encodeFrames(
    renderFrames(
      {
        ...row,
        app: definition.renderer,
        seconds,
      },
      definition,
    ),
    frameDelay(definition, seconds),
  );
}
