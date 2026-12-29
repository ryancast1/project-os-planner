import { football } from "@/lib/tidbyt/nfl/playback.mjs";
import { createClient } from "@supabase/supabase-js";
import {
  encodeFrames,
  renderFrames,
  frameDelay,
} from "@/lib/tidbyt/frames.mjs";
import {
  validate,
  type Placement,
  type Definition,
} from "@/lib/tidbyt/rotation";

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
) {
  if (!row) return encodeFrames([new Uint8Array(6144)]);
  if (!definition) throw Error("Unknown app.");
  validate(row, definition);
  if (
    definition.renderer === "nfl" ||
    definition.renderer === "nfl-probability"
  ) {
    const { frames, delay } = await football(definition.renderer, row.seconds);
    return encodeFrames(frames, delay);
  }
  return encodeFrames(
    renderFrames({ ...row, app: definition.renderer }, definition),
    frameDelay(definition),
  );
}
