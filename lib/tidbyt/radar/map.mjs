import sharp from "sharp";
import { coast } from "./coast.mjs";
import { echo } from "./palette.mjs";

// RainViewer's centered 512px retina tile covers one z7 tile in Web Mercator.
const tileMiles = (24901 * Math.cos((40.775 * Math.PI) / 180)) / 128;
const side = 232; // Includes the full 65 mi view with a small margin.
// Keep the basemap nearly monochrome so green always means precipitation.
// At LED scale, a single lighter land pixel separates each bank from water.
const water = 0x020610;
const land = 0x232d37;
const shore = 0x60788b;

function basemap(mask) {
  const base = Buffer.alloc(6144);
  const wet = (i) => i >= 0 && i < mask.length && "~-=".includes(mask[i]);
  function touches(i, check) {
    const x = i % 64;
    return (
      (x > 0 && check(i - 1)) ||
      (x < 63 && check(i + 1)) ||
      check(i - 64) ||
      check(i + 64)
    );
  }
  // Don't turn isolated one-pixel ponds into bright crosses.
  const channel = (i) => wet(i) && touches(i, wet);
  for (let i = 0; i < mask.length; i++) {
    const coastal = touches(i, channel);
    base.writeUIntBE(wet(i) ? water : coastal ? shore : land, i * 3, 3);
  }
  return base;
}

const maps = new Map();
for (const [width, mask] of Object.entries(coast)) {
  const base = basemap(mask);
  const step = (Number(width) * 512) / (64 * tileMiles);
  const edge = (p) => Math.round(side / 2 + p * step);
  const cells = [];
  for (let i = 0; i < 2048; i++) {
    const x = (i % 64) - 32,
      y = Math.floor(i / 64) - 16;
    const offsets = [];
    for (let v = edge(y); v < edge(y + 1); v++)
      for (let u = edge(x); u < edge(x + 1); u++)
        offsets.push(((v - side / 4) * side + u) * 4);
    cells.push(offsets);
  }
  maps.set(width, { base, cells });
}

export async function decode(png) {
  const image = sharp(png, { limitInputPixels: 512 * 512 });
  const meta = await image.metadata();
  if (
    meta.format !== "png" ||
    meta.width !== 512 ||
    meta.height !== 512 ||
    !meta.hasAlpha
  )
    throw Error("Invalid radar tile");
  return image
    .extract({
      left: 256 - side / 2,
      top: 256 - side / 4,
      width: side,
      height: side / 2,
    })
    .ensureAlpha()
    .raw()
    .toBuffer();
}

// Composite in pixel space. Preserve small intense cells when zoomed out,
// without spreading a single weak speck over an entire square mile.
export function paint(tile, width) {
  const { base, cells } = maps.get(width);
  const frame = Buffer.from(base);
  for (let i = 0; i < cells.length; i++) {
    const offsets = cells[i];
    let strongest,
      count = 0;
    for (const offset of offsets) {
      const sample = echo(tile.readUInt32BE(offset));
      if (!sample) continue;
      count++;
      if (!strongest || sample.dbz > strongest.dbz) strongest = sample;
    }
    if (!strongest) continue;
    const { rgba, dbz } = strongest;
    const coverage = Math.min(1, (1.6 * count) / offsets.length);
    const alpha =
      (rgba[3] / 255) *
      Math.max(dbz >= 35 ? 0.85 : 0, coverage) *
      Math.min(0.96, 0.4 + (dbz - 5) / 24);
    for (let c = 0; c < 3; c++) {
      const k = i * 3 + c;
      frame[k] = Math.round(base[k] * (1 - alpha) + rgba[c] * alpha);
    }
  }
  return frame;
}

// Compare only the precipitation layer at the selected zoom. The marker
// and timestamp are drawn later and can never trigger a wet frame.
export function hasPrecipitation(frame, width) {
  return !frame.equals(maps.get(width).base);
}

const time = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const glyphs = {
  0: "75557",
  1: "26227",
  2: "71747",
  3: "71717",
  4: "55711",
  5: "74717",
  6: "74757",
  7: "71122",
  8: "75757",
  9: "75717",
  A: "25755",
  P: "65744",
  ":": "02020",
};

export function annotate(map, at, latest) {
  const frame = Buffer.from(map);
  const dot = (x, y, color) => frame.writeUIntBE(color, (64 * y + x) * 3, 3);
  const label = time.format(at).replace(/\s|M/g, "");
  const width = label.length * 4 - 1;
  for (let y = 25; y < 32; y++)
    for (let x = 0; x < width; x++) dot(x, y, 0x030911);
  let left = 1;
  for (const char of label) {
    if (char === ":") left--;
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < 3; x++)
        if (Number(glyphs[char][y]) & (4 >> x))
          dot(left + x, 26 + y, latest ? 0x79f5ff : 0x9cb0c8);
    left += char === ":" ? 3 : 4;
  }
  // White center with a dark outline stays visible even on snow.
  for (let y = 14; y <= 17; y++)
    for (let x = 30; x <= 33; x++) {
      const radius = Math.abs(31.5 - x) + Math.abs(15.5 - y);
      if (radius <= 2) dot(x, y, radius === 1 ? 0xffffff : 0x080515);
    }
  return frame;
}
