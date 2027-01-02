import { test } from "node:test";
import assert from "node:assert/strict";
import { movieFrames, movieLayout } from "./renderers/movie.mjs";
import { movieFonts } from "./renderers/movie-fonts.mjs";
import { encodeFrames } from "./frames.mjs";
import sharp from "sharp";

test("film perforations move without moving the letters", async () => {
  const { frames, delay } = movieFrames("A Test Film", 10);
  assert.equal(frames.length, 6);
  for (const frame of frames) assert.equal(Math.max(...frame), 153);
  assert.notDeepEqual(frames[0], frames[1]);
  for (const frame of frames)
    assert.deepEqual(frame.subarray(960, 5184), frames[0].subarray(960, 5184));
  const image = await encodeFrames(frames, delay);
  assert.equal((await sharp(image, { animated: true }).metadata()).pages, 6);
});
test("long titles stay intact, including unusually long words", () => {
  for (const seconds of [5, 7, 10]) {
    const { frames, delay } = movieFrames("Z".repeat(70), seconds);
    assert.ok(frames.length * delay <= seconds * 1000);
  }
  for (const title of [
    "A short film",
    "A Tale of Two Cities and Their Many Unexpected Visitors",
    "Z".repeat(70),
  ]) {
    const cards = movieLayout(title);
    assert.equal(
      cards
        .flatMap((page) => page.lines)
        .join("")
        .replaceAll(" ", ""),
      title.toUpperCase().replaceAll(" ", ""),
    );
    for (const { lines } of cards) assert.ok(lines.length <= 3);
  }
  assert.throws(() => movieLayout("  "));
  for (const font of Object.values(movieFonts))
    for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
      assert.ok(font[c].bits.every(Boolean));
});
