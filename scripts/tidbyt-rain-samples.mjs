// Regenerate the two offline Rain previews for chats without website access.
// Run with Node to print fixture-only SQL. Never include real provider data.
import { renderFrames } from "../lib/tidbyt/frames.mjs";

export function sampleArt(sample) {
  const accent = "#1eebb8";
  const frames = renderFrames({ app: "rain", settings: { sample, accent } });
  const palette = { a: accent };
  const codes = new Map([
    ["#000000", "."],
    [accent, "a"],
  ]);
  const art = frames.map((frame) =>
    Array.from({ length: 32 }, (_, y) => {
      let line = "";
      for (let x = 0; x < 64; x++) {
        const i = 3 * (64 * y + x);
        const color =
          "#" + Buffer.from(frame.subarray(i, i + 3)).toString("hex");
        if (!codes.has(color)) {
          const code = String(codes.size);
          codes.set(color, code);
          palette[code] = color;
        }
        line += codes.get(color);
      }
      return line;
    }),
  );
  return { palette, frames: art, delayMs: 2500 };
}

if (import.meta.main) {
  for (const sample of ["Wet", "Dry"]) {
    const art = sampleArt(sample);
    console.log(
      `insert into tidbyt_private.rain_samples(sample,art) values ('${sample}','${JSON.stringify(art)}') on conflict(sample) do update set art=excluded.art;`,
    );
  }
}
