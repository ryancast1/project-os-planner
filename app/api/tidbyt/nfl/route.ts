import { weeklyGames } from "@/lib/tidbyt/nfl/playback.mjs";
import { tidbytDevice } from "@/lib/tidbyt/rotation";
import { database, headers } from "../server";

export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  if (!auth?.startsWith("Bearer "))
    return new Response(null, { status: 401, headers });
  const { data, error } = await database(auth)
    .rpc("tidbyt_definition", {
      target: tidbytDevice,
      app_key: "nfl",
      release_version: null,
    })
    .abortSignal(request.signal);
  if (error || !data) return new Response(null, { status: 403, headers });
  try {
    return Response.json(await weeklyGames(), { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
