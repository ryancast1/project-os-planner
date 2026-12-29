import { deflateSync, inflateSync } from "node:zlib";
import { annotate, decode, hasPrecipitation, paint } from "./map.mjs";
import { encodeFrames } from "../frames.mjs";

const minute = 60_000;
const maxAge = 30 * minute;
const api = "https://api.rainviewer.com/public/weather-maps.json";
const tileBase = "https://tilecache.rainviewer.com";

export async function download(path) {
  const response = await fetch(
    tileBase + path + "/512/7/40.775/-73.956/2/0_1.png",
    {
      signal: AbortSignal.timeout(2400),
      redirect: "error",
      cache: "no-store",
    },
  );
  if (
    !response.ok ||
    !response.headers.get("content-type")?.startsWith("image/png")
  )
    throw Error("Radar tile unavailable");
  const png = Buffer.from(await response.arrayBuffer());
  if (png.length > 650000) throw Error("Oversized radar tile");
  return deflateSync(await decode(png), { level: 1 }).toString("base64");
}

async function timeline() {
  const res = await fetch(api, {
    signal: AbortSignal.timeout(1600),
    redirect: "error",
    cache: "no-store",
  });
  if (!res.ok) throw Error("Radar timeline unavailable");
  return (await res.json()).radar?.past;
}

// Keep only public, time-specific radar data. No device IDs or session info.
// A single refresh serves all zooms and simultaneous previews.
export function createRadar(
  readTile = download,
  readTimes = timeline,
  now = Date.now,
) {
  let history = [],
    nextCheck = 0,
    pending;
  const images = new Map();
  const tiles = new Map();

  async function refresh() {
    const instant = now();
    const list = await readTimes();
    if (!Array.isArray(list)) throw Error("Invalid timeline");
    const times = new Map();
    for (const { path, time } of list) {
      const at = time * 1000;
      if (
        Number.isSafeInteger(time) &&
        at <= instant + minute &&
        at >= instant - 150 * minute &&
        /^\/v2\/radar\/[a-zA-Z0-9_-]{1,64}$/.test(path)
      )
        times.set(at, path);
    }
    const newest = Math.max(...times.keys());
    if (newest < instant - maxAge) throw Error("Stale radar");
    const wanted = [...times]
      .filter(([at]) => newest - at <= 120 * minute)
      .sort(([a], [b]) => b - a)
      .slice(0, 13);
    const keys = new Set(wanted.map(([, path]) => path));
    for (const key of tiles.keys()) if (!keys.has(key)) tiles.delete(key);
    const missing = [...keys].filter((key) => !tiles.has(key));
    // Bound parallel requests during cold starts. Normal refreshes add one tile.
    const load = async () => {
      while (missing.length && now() - instant < 3800) {
        const key = missing.shift();
        try {
          const tile = inflateSync(Buffer.from(await readTile(key), "base64"), {
            maxOutputLength: 512 * 512,
          });
          tiles.set(key, tile);
        } catch {
          // A missing time must never be drawn as a clear sky.
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(5, missing.length) }, load),
    );
    const available = wanted.filter(([, key]) => tiles.has(key)).reverse();
    if (available.length < 10 || available.at(-1)[0] < instant - maxAge)
      throw Error("Incomplete radar");
    if (available.at(-1)[0] < (history.at(-1)?.at ?? 0)) return;
    const updated = available.map(([at, key]) => ({
      at,
      key,
      tile: tiles.get(key),
    }));
    if (
      updated.length !== history.length ||
      updated.some((f, i) => f.key !== history[i].key || f.at !== history[i].at)
    ) {
      history = updated;
      images.clear();
    }
    nextCheck = instant + (available.length === 13 ? 3 * minute : minute);
  }

  return async function radar({ zoom, loop, wetOnly = false }) {
    if (now() >= nextCheck && !pending) {
      nextCheck = now() + minute;
      pending = refresh()
        .catch(() => {
          // Retain the previous loop only while its most recent reading is fresh.
        })
        .finally(() => {
          pending = undefined;
        });
    }
    if (pending) await pending;
    const last = history.at(-1);
    if (!last || last.at < now() - maxAge) throw Error("Radar unavailable");
    const key = zoom + "/" + loop + "/" + wetOnly;
    if (!images.has(key)) {
      const maps = history.map((f) => paint(f.tile, zoom));
      if (wetOnly && !maps.some((map) => hasPrecipitation(map, zoom))) {
        images.set(key, null);
        return null;
      }
      const frames = maps.map((map, i) =>
        annotate(map, history[i].at, history[i] === last),
      );
      const cycle = Number(loop) * 1000;
      const step = Math.round((0.72 * cycle) / (frames.length - 1));
      const delays = frames.map((_, i) =>
        i === frames.length - 1 ? cycle - step * (frames.length - 1) : step,
      );
      const result = encodeFrames(frames, delays);
      images.set(key, result);
      result.catch(() => {
        if (images.get(key) === result) images.delete(key);
      });
    }
    return images.get(key);
  };
}
