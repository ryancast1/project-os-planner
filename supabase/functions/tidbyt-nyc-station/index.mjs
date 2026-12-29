import postgres from "npm:postgres@3.4.7";

import { stationSession } from "./session.mjs";
import { readStation, StationUnauthorized } from "./provider.mjs";

const db = postgres(Deno.env.get("SUPABASE_DB_URL"), {
  max: 1,
  prepare: false,
  idle_timeout: 10,
  connect_timeout: 4,
});
// A single-use request ID authorizes one refresh. The caller never receives
// readings. Service access is used only for this fixed claim/finish RPC.
Deno.serve(async (request) => {
  const denied = () => new Response(null, { status: 403 });
  const id = request.headers.get("x-tidbyt-request");
  if (
    request.method !== "POST" ||
    !id ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)
  )
    return denied();
  const env = (name) => Deno.env.get(name);
  async function update(action, reading = null) {
    const key = env("SUPABASE_SERVICE_ROLE_KEY");
    const res = await fetch(
      env("SUPABASE_URL") + "/rest/v1/rpc/tidbyt_feed_refresh",
      {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(3500),
        body: JSON.stringify({ request_id: id, action, reading }),
      },
    );
    if (!res.ok) throw Error("Database unavailable");
    return res.json();
  }
  try {
    const job = await update("claim");
    if (job?.source !== "station") return denied();
    let reading = null;
    try {
      const token = await stationSession(db);
      try {
        reading = await readStation(token);
      } catch (error) {
        if (!(error instanceof StationUnauthorized)) throw error;
        reading = await readStation(await stationSession(db, token));
      }
    } catch {
      /* Provider errors can contain credentials. */
    }
    const saved = await update("finish", reading);
    return new Response(null, {
      status: saved === true && reading ? 204 : 503,
    });
  } catch {
    return new Response(null, { status: 503 });
  }
});
