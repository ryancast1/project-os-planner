import { createHash } from "node:crypto";
import { createDelivery } from "@/lib/tidbyt/delivery";
import { tidbytDevice } from "@/lib/tidbyt/rotation";
import { database, headers, render } from "../server";

export const dynamic = "force-dynamic";

const retry = () =>
  new Response(null, {
    status: 503,
    headers: { ...headers, "Retry-After": "10" },
  });
const denied = () => new Response(null, { status: 401, headers });

const deliverFrame = createDelivery();

async function deliver(request: Request, simulation: boolean) {
  const auth = request.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return denied();
  const bearer = auth.slice(7);
  if (!simulation && !/^[a-zA-Z0-9_-]{32,64}$/.test(bearer)) return denied();
  const db = database(simulation ? auth : undefined);
  const proof = simulation
    ? null
    : createHash("sha256")
        .update("tidbyt-frame-v1/" + bearer)
        .digest("hex");
  const params = { target: tidbytDevice, proof };
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(7500)]);
  try {
    let forbidden = false;
    const result = await deliverFrame({
      signal,
      render,
      async select(known) {
        const rpc = db.rpc("tidbyt_frame", params).abortSignal(signal);
        if (known) rpc.setHeader("x-tidbyt-cached", known);
        const { data, error } = await rpc;
        if (error) {
          forbidden = error.code === "42501" || error.code === "PGRST301";
          return null;
        }
        return data;
      },
      async finish(ticket, image_bytes, nflSeconds) {
        const rpc = db
          .rpc("tidbyt_frame", { ...params, ticket, image_bytes })
          .abortSignal(signal);
        if (nflSeconds === 0) rpc.setHeader("x-tidbyt-idle", "true");
        else if (nflSeconds !== undefined)
          rpc.setHeader("x-tidbyt-nfl-seconds", String(nflSeconds));
        const { data, error } = await rpc;
        return error ? null : data;
      },
    });
    if (!result) return forbidden ? denied() : retry();
    const { image, plan } = result;
    const responseHeaders = new Headers({
      ...headers,
      "Content-Type": "image/webp",
      "Content-Length": String(image.length),
      "Tronbyt-Brightness": String(plan.brightness),
      "Tronbyt-Dwell-Secs": String(plan.dwell),
    });
    if (simulation) {
      if (plan.source === "clock")
        responseHeaders.set("X-Tidbyt-Night", "clock");
      if (plan.dataAt)
        responseHeaders.set("X-Tidbyt-Data-At", String(plan.dataAt));
      if (plan.marketAt)
        responseHeaders.set("X-Tidbyt-Market-At", String(plan.marketAt));
      if (plan.rainAt)
        responseHeaders.set("X-Tidbyt-Rain-At", String(plan.rainAt));
      responseHeaders.set("X-Tidbyt-Placement", plan.id ?? "");
      responseHeaders.set("X-Tidbyt-Revision", String(plan.revision));
    }
    return new Response(new Uint8Array(image), { headers: responseHeaders });
  } catch {
    return retry();
  }
}

// Next routes implicit HEAD through GET unless explicitly handled.
export function HEAD() {
  return new Response(null, { status: 405, headers });
}
export function GET(request: Request) {
  return deliver(request, false);
}
export function POST(request: Request) {
  return deliver(request, true);
}
