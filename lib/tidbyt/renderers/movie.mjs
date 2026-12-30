import { movieFonts } from "./movie-fonts.mjs";

// Font IDs from smallest to largest. 6 is the condensed seven-row face.
const styles = [
  [14],
  [9],
  [7],
  [6],
  [5],
  [5, 9],
  [9, 9],
  [7, 7],
  [6, 6],
  [5, 6],
  [5, 7],
  [7, 5],
  [9, 5],
  [5, 5],
  [5, 5, 5],
];
const gap = (size) => (size === 14 ? 2 : 1);
const width = (text, size) =>
  [...text].reduce(
    (n, ch) => n + movieFonts[size][ch].width + gap(size),
    -gap(size),
  );

function* partitions(words, count) {
  if (count === 1) {
    yield [words.join(" ")];
    return;
  }
  for (let i = 1; i <= words.length - count + 1; i++) {
    for (const rest of partitions(words.slice(i), count - 1))
      yield [words.slice(0, i).join(" "), ...rest];
  }
}

// Reward larger letters and balanced lines, with a small heading for articles.
function fit(title) {
  if (title.length > 50) return null;
  const words = title.split(" ");
  let best = null,
    high = -Infinity;
  for (const sizes of styles) {
    if (words.length > sizes.length * 8) continue;
    for (const lines of partitions(words, sizes.length)) {
      const widths = lines.map((s, i) => width(s, sizes[i]));
      const widest = Math.max(...widths);
      if (widest > 56) continue;
      let score =
        lines.reduce((sum, s, i) => sum + s.length * sizes[i], 0) /
          title.length -
        0.8 * (lines.length - 1) -
        0.027 * (widest - Math.min(...widths));
      if (
        /^(THE|A|AN)$/.test(lines[0]) &&
        sizes[0] === 5 &&
        Math.max(...sizes) > 5
      )
        score += 3;
      if (lines.length > 1 && / (THE|TO|OF|A|FOR|IN)$/.test(lines[0]))
        score -= 0.5;
      if (sizes[0] === 9 && sizes.at(-1) === 5) score--;
      if (sizes[0] === 9 && sizes[1] === 9) score -= 1.25;
      if (sizes[0] === 7 && sizes[1] === 5) score -= 1.2;
      if (score > high) {
        best = { lines, sizes };
        high = score;
      }
    }
  }
  return best;
}

export function movieLayout(name) {
  const title = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[^A-Z0-9 .,:!?'()&/+\-]/gu, "?");
  if (!title) throw Error("Missing movie title");
  const single = fit(title);
  if (single) return [single];
  // Prefer two balanced cards, especially at a subtitle boundary.
  if (title.length <= 101) {
    const cuts = [...title.matchAll(/ /g)].map((m) => m.index);
    const cost = (i) =>
      Math.abs(2 * i + 1 - title.length) - (/[:,]/.test(title[i - 1]) ? 36 : 0);
    for (const i of cuts.sort((a, b) => cost(a) - cost(b))) {
      const a = fit(title.slice(0, i)),
        b = fit(title.slice(i + 1));
      if (a && b) return [a, b];
    }
  }
  // Unusually long words or titles can still wrap at a character boundary.
  const pages = [];
  let rest = title;
  while (rest) {
    const lines = [];
    while (rest && lines.length < 3) {
      let n = 1;
      while (n < rest.length && width(rest.slice(0, n + 1), 5) <= 56) n++;
      if (n < rest.length) n = Math.max(0, rest.lastIndexOf(" ", n)) || n;
      lines.push(rest.slice(0, n));
      rest = rest.slice(n).trimStart();
    }
    pages.push({ lines, sizes: lines.map(() => 5) });
  }
  return pages;
}

// Movie Night uses 60% of the original RGB levels, independent of panel brightness.
function card({ lines, sizes }) {
  const pixels = Buffer.alloc(6144);
  const dot = (x, y, rgb) => pixels.writeUIntBE(rgb, 3 * (y * 64 + x), 3);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 64; x++)
      dot(
        x,
        y,
        y < 5 || y >= 27 ? 0x5e696b : x === 2 || x === 61 ? 0x404d4e : 0x0a0f11,
      );
  const height = sizes.reduce(
    (n, size) => n + movieFonts[size].A.bits.length,
    0,
  );
  const spacing = lines.length === 3 || height >= 17 ? 2 : 3;
  let y = Math.floor((32 - height - spacing * (lines.length - 1)) / 2);
  for (const [i, line] of lines.entries()) {
    const size = sizes[i],
      w = width(line, size),
      caption = size === 5 && Math.max(...sizes) > 5;
    let x = Math.floor((64 - w) / 2);
    if (caption && w <= 43)
      for (const edge of [x - 5, x + w + 2])
        for (let j = 0; j < 3; j++) dot(edge + j, y + 2, 0x4c5656);
    for (const ch of line) {
      const glyph = movieFonts[size][ch];
      for (const offset of size === 5 ? [0] : [1, 0]) {
        glyph.bits.forEach((row, j) => {
          for (let k = 0; k < glyph.width; k++)
            if (row & (1 << (glyph.width - 1 - k)))
              dot(
                x + k + offset,
                y + j + offset,
                offset ? 0x263235 : caption ? 0x737c7d : 0x999386,
              );
        });
      }
      x += glyph.width + gap(size);
    }
    y += movieFonts[size].A.bits.length + spacing;
  }
  return pixels;
}

export function movieFrames(title, seconds) {
  const pages = movieLayout(title);
  // Six positions loop seamlessly. Multiple cards divide the turn evenly.
  const cycles =
    pages.length === 1
      ? 1
      : Math.max(1, Math.round(Math.min(10, seconds) / pages.length / 0.78));
  const frames = [];
  for (const page of pages) {
    const base = card(page);
    for (let i = 0; i < cycles * 6; i++) {
      const frame = Buffer.from(base);
      for (const row of [1, 28])
        for (let y = row; y < row + 3; y++)
          for (let x = 0; x < 64; x++)
            if ((x + 6 - (i % 6)) % 6 < 4)
              frame.writeUIntBE(0x040a0f, 3 * (y * 64 + x), 3);
      frames.push(frame);
    }
  }
  return {
    frames,
    delay:
      pages.length === 1
        ? 130
        : Math.round((1000 * Math.min(seconds, 10)) / frames.length),
  };
}
