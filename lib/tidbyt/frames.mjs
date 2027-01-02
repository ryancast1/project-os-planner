import { renderMarkets } from "./renderers/markets.mjs";
import sharp from "sharp";
import { sequence as elapsed } from "./renderers/elapsed-renderer.mjs";
import { sequence as trich } from "./renderers/trich-renderer.mjs";
import { treasuryFrames } from "./renderers/treasury-renderer.mjs";
import { renderWeather } from "./renderers/weather-renderer.mjs";
import { renderWeek } from "./renderers/forecast-renderer.mjs";

import { rainFrames } from "./renderers/rain-renderer.mjs";
import { renderBitcoin } from "./renderers/bitcoin-renderer.mjs";
import {
  renderMarket,
  unavailableMarket,
} from "./renderers/market-renderer.mjs";

import { renderIndoor } from "./renderers/indoor-renderer.mjs";
import { renderBarometer } from "./renderers/barometer-renderer.mjs";
import { renderInOut } from "./renderers/inout-renderer.mjs";
import { sequence as dashboard } from "./renderers/dashboard-renderer.mjs";

export function frameDelay(definition, seconds = 8) {
  if (["elapsed", "dashboard"].includes(definition.renderer)) return 1000;
  if (definition.renderer === "barometer") return 750;
  if (definition.renderer === "treasury") return Math.min(4000, seconds * 500);
  return definition.delayMs ?? 2500;
}
export function trichTurn(definition, seconds, segment, now = Date.now()) {
  if (definition.stats?.lastMs == null)
    return { frames: [unavailableMarket("NO TIMER")], delays: [1000] };
  // Editor previews have no segment. Keep their animation bounded like the screen.
  const dwell = segment?.dwell ?? Math.min(seconds, 15);
  const offset = segment ? seconds - segment.remaining - dwell : 0;
  const midpoint = (segment ? seconds : dwell) / 2 - offset;
  return trich(definition.stats, now, dwell, midpoint);
}

// Rendering never contacts providers. Live input comes only from the server.
export function renderFrames(
  { app, settings, seconds = 15 },
  definition,
  now = Date.now(),
) {
  const { data, stats } = definition ?? {};
  switch (app) {
    case "dashboard":
    case "inout": {
      if (!data || !Number.isFinite(data.outside))
        return [unavailableMarket("TEMPS")];
      const inside = data.celsius * 1.8 + 32;
      if (app === "dashboard")
        return dashboard(stats, { inside, outside: data.outside }, now, seconds);
      return [renderInOut(Math.round(inside), Math.round(data.outside))];
    }
    case "indoor":
      return [
        data
          ? renderIndoor({
              ...data,
              samples: new Map(
                data.temperature ?? [[data.time / 1000, data.celsius]],
              ),
            })
          : unavailableMarket("INDOOR"),
      ];
    case "barometer":
      return data?.pressure?.length
        ? renderBarometer({ samples: new Map(data.pressure), now: data.now })
            .frames
        : [unavailableMarket("PRESSURE")];
    case "elapsed":
      if (stats?.lastMs == null) return [unavailableMarket("NO TIMER")];
      return elapsed(stats, now, seconds);
    case "treasury":
      return data ? treasuryFrames(data) : [unavailableMarket("US 10Y")];
    case "weather":
      return [data ? renderWeather(data.chart) : unavailableMarket("WEATHER")];
    case "forecast":
      return [data ? renderWeek(data.days) : unavailableMarket("FORECAST")];
  }
  // Releases contain data only. Pixel rows are centered, with "." for black.
  if (app === "pixels") {
    const palette = new Map(
      Object.entries(definition.palette).map(([key, color]) => [
        key,
        Buffer.from(color.slice(1), "hex"),
      ]),
    );
    return definition.frames.map((rows) => {
      const rgb = new Uint8Array(6144);
      const left = Math.floor((64 - rows[0].length) / 2),
        top = Math.floor((32 - rows.length) / 2);
      rows.forEach((row, y) =>
        [...row].forEach((key, x) => {
          if (key !== ".")
            rgb.set(palette.get(key), 3 * ((top + y) * 64 + left + x));
        }),
      );
      return rgb;
    });
  }
  if (app === "rain") {
    const frames = rainFrames(
      settings.sample === "Live"
        ? (definition?.reading ?? null)
        : settings.sample === "Wet"
          ? { rate: 0.14, last24: 0.62, last7: 1.87 }
          : { rate: 0, last24: 0, last7: 0.34 },
    );
    const color = Buffer.from(settings.accent.slice(1), "hex");
    for (const frame of frames)
      for (let i = 0; i < frame.length; i += 3) {
        if (frame[i] === 30 && frame[i + 1] === 235 && frame[i + 2] === 184)
          frame.set(color, i);
      }
    return frames;
  }
  const quote = definition?.quote;
  if (app === "markets") return [renderMarkets(quote)];
  if (app === "bitcoin") {
    return [quote ? renderBitcoin(quote) : unavailableMarket("BITCOIN")];
  }
  if (app === "stocks") {
    if (!quote) return [unavailableMarket("STOCKS")];
    return [
      renderMarket({
        ...quote,
        points: quote.points.map(([t, r]) => ({ t, r })),
      }),
    ];
  }
  throw Error("No renderer.");
}

/** @param {number | number[]} [delayMs] Shared delay or one duration per frame. */
export async function encodeFrames(frames, delayMs = 2500) {
  if (!frames.length || frames.some((f) => f.length !== 6144))
    throw Error("Expected 64 × 32 RGB frames.");
  return sharp(Buffer.concat(frames), {
    raw: { width: 64, height: 32 * frames.length, pageHeight: 32, channels: 3 },
  })
    .webp({
      lossless: true,
      loop: 0,
      delay: Array.isArray(delayMs) ? delayMs : frames.map(() => delayMs),
    })
    .toBuffer();
}
