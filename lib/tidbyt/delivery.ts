import { setTimeout as wait } from "node:timers/promises";
import type { Definition, Placement } from "./rotation";

type Selection = {
  ticket: string;
  id: string | null;
  revision: number;
  dwell: number;
  remaining?: number;
  brightness: number;
  rainAt?: number | null;
  dataAt?: number | null;
  source?: string;
  nightAt?: number;
  marketAt?: number | null;
  cacheKey?: string;
  cached?: boolean;
  row?: Placement | null;
  definition?: Definition | null;
};

export type Rendered = Uint8Array | { image: Uint8Array; dwell: number } | null;

type Delivery = {
  signal: AbortSignal;
  select: (known: string) => Promise<Selection | null>;
  finish: (
    ticket: string,
    bytes: number,
    nflSeconds?: number,
  ) => Promise<{ accepted: boolean; skipped?: boolean } | null>;
  render: (
    row: Placement | null,
    definition: Definition | null,
    clock?: { at: number; seconds: number },
    segment?: { dwell: number; remaining: number },
  ) => Promise<Rendered>;
};

// A delayed native encoder must not tie up the HTTP request. Its eventual
// result cannot update the cache or acknowledge a frame after this deadline.
async function timedRender(
  render: Delivery["render"],
  plan: Selection,
  signal: AbortSignal,
  timeoutMs: number,
) {
  signal.throwIfAborted();
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  return new Promise<Rendered>((resolve, reject) => {
    const stop = () => reject(deadline.reason);
    deadline.addEventListener("abort", stop, { once: true });
    const clock =
      plan.source === "clock" && plan.nightAt != null
        ? { at: plan.nightAt, seconds: plan.dwell }
        : undefined;
    render(plan.row ?? null, plan.definition ?? null, clock, {
      dwell: plan.dwell,
      remaining: plan.remaining ?? 0,
    })
      .then(resolve, reject)
      .finally(() => deadline.removeEventListener("abort", stop));
  });
}

// Only Supabase can name a reusable image. Never share headers or leases.
export function createDelivery(
  timeoutMs = 2000,
  coldWaitMs = 2400,
  stationWaitMs = 5000,
) {
  const cache = new Map<string, Uint8Array>();
  return async function deliver({ signal, select, finish, render }: Delivery) {
    // Idle apps are normal. Allow radar and probability to skip consecutively
    // without consuming the fallback for a failed render or an edit in flight.
    let idleSkips = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      signal.throwIfAborted();
      const available = new Map(cache);
      const plan = await select([...available.keys()].join(","));
      if (!plan?.ticket) return null;
      signal.throwIfAborted();
      const key = plan.cacheKey;
      let nflSeconds: number | undefined;
      let image = key ? available.get(key) : undefined;
      if (!image) {
        if (
          plan.cached ||
          plan.row === undefined ||
          plan.definition === undefined
        )
          return null;
        try {
          // The initial two-hour radar history can require 13 public tiles.
          // Leave room for confirmation within the existing device lease.
          const budget =
            plan.definition?.renderer === "radar" ||
            plan.definition?.renderer?.startsWith("nfl")
              ? 4800
              : timeoutMs;
          const result = await timedRender(render, plan, signal, budget);
          if (result === null) {
            signal.throwIfAborted();
            const idle = await finish(plan.ticket, 0, 0);
            if (!idle?.skipped || ++idleSkips > 4) return null;
            attempt--;
            continue;
          }
          if (result instanceof Uint8Array) image = result;
          else {
            image = result.image;
            nflSeconds = result.dwell;
          }
          if (!image.byteLength || image.byteLength > 450000)
            throw Error("Invalid image size");
        } catch {
          signal.throwIfAborted();
          if (!plan.id) return null;
          const failure = await finish(plan.ticket, 0);
          if (!failure?.skipped) return null;
          continue;
        }
      }
      signal.throwIfAborted();
      // A null timestamp means a requested feed has no usable snapshot.
      // Confirmation already rechecks its version. Give a first refresh time
      // to land so we can retry with real data without polling the database.
      const cold =
        plan.marketAt === null || plan.rainAt === null || plan.dataAt === null;
      if (attempt === 0 && cold) {
        // On first use the station also loads 24/48-hour histories. Even a
        // cached NO DATA frame can be superseded while this refresh runs.
        const station =
          plan.dataAt === null &&
          ["indoor", "barometer", "inout", "dashboard"].includes(
            plan.source ?? "",
          );
        const delay = station
          ? stationWaitMs
          : plan.marketAt === null
            ? Math.min(1200, coldWaitMs)
            : coldWaitMs;
        if (station || !plan.cached) await wait(delay, undefined, { signal });
      }
      const receipt = await finish(plan.ticket, image.byteLength, nflSeconds);
      signal.throwIfAborted();
      if (!receipt) return null;
      if (!receipt.accepted) continue;
      if (key) {
        cache.delete(key);
        cache.set(key, image);
        if (cache.size > 16) cache.delete(cache.keys().next().value!);
      }
      return {
        image,
        plan: nflSeconds === undefined ? plan : { ...plan, dwell: nflSeconds },
      };
    }
    return null;
  };
}
