import { marketFeed, tidbytDevice } from "@/lib/tidbyt/rotation";
import { database, headers, render } from "../server";

// Owner-only preview. No frame reservations or state changes.
export async function POST(request: Request) {
  const auth = request.headers.get("authorization");
  if (!auth?.startsWith("Bearer "))
    return new Response(null, { status: 401, headers });
  const body = await request.text();
  if (body.length > 4096) return new Response(null, { status: 413, headers });
  try {
    const { row, version } = JSON.parse(body);
    if (typeof row?.app !== "string") throw Error();
    const { data, error } = await database(auth)
      .rpc("tidbyt_definition", {
        target: tidbytDevice,
        app_key: row.app,
        release_version: version ?? null,
      })
      .abortSignal(request.signal);
    if (error || !data) return new Response(null, { status: 403, headers });
    if (data.renderer === "rain" && row?.settings?.sample === "Live") {
      const gauge = await database(auth)
        .rpc("tidbyt_rain", { target: tidbytDevice })
        .abortSignal(request.signal);
      if (gauge.error) return new Response(null, { status: 503, headers });
      data.reading = gauge.data;
    }
    const feed = marketFeed(data.renderer, row?.settings);
    if (feed) {
      const quote = await database(auth)
        .rpc("tidbyt_market", { target: tidbytDevice, feed })
        .abortSignal(request.signal);
      if (quote.error) return new Response(null, { status: 503, headers });
      data.quote = quote.data;
    }
    const result = await render(row, data);
    if (!result) return new Response(null, { status: 204, headers });
    const image = result instanceof Uint8Array ? result : result.image;
    return new Response(new Uint8Array(image), {
      headers: {
        ...headers,
        "Content-Type": "image/webp",
        ...(result instanceof Uint8Array
          ? {}
          : { "X-Tidbyt-Seconds": String(result.dwell) }),
        ...(data.data?.time
          ? { "X-Tidbyt-Data-At": String(data.data.time) }
          : {}),
        ...(data.stats
          ? { "X-Tidbyt-Timer": data.stats.lastMs == null ? "empty" : "ready" }
          : {}),
        ...(data.quote
          ? { "X-Tidbyt-Market-At": String(data.quote.time) }
          : {}),
        ...(data.reading
          ? { "X-Tidbyt-Rain-At": String(data.reading.time) }
          : {}),
      },
    });
  } catch {
    return new Response("Cannot preview this app.", { status: 400, headers });
  }
}
