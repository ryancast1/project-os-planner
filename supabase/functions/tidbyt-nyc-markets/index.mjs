import { readMarket } from "./provider.mjs";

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
      env("SUPABASE_URL") + "/rest/v1/rpc/tidbyt_market_refresh",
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
    const source = await update("claim");
    if (source !== "bitcoin" && source !== "sp500") return denied();
    let reading = null;
    try {
      reading = await readMarket(source);
    } catch {
      /* Provider errors can contain credentials. */
    }
    const saved = await update("finish", reading);
    return new Response(null, {
      status: saved === source && reading ? 204 : 503,
    });
  } catch {
    return new Response(null, { status: 503 });
  }
});
