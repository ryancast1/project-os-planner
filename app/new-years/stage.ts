export const W = 1920,
  H = 1080,
  X = 960,
  Y = 452,
  TAU = Math.PI * 2;
const { min, max } = Math;
export function randomSource() {
  let seed = 2027;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    rand = (a: number, b: number) => a + (b - a) * rnd();
  return { rnd, rand };
}
export const clamp = (x: number) => max(0, min(1, x)),
  mix = (a: number, b: number, p: number) => a + p * (b - a),
  smooth = (p: number) => ((p = clamp(p)), p * p * (3 - 2 * p)),
  ease = (a: number, b: number, t: number) => smooth((t - a) / (b - a));
export function canvas(w: number, h = w) {
  const a = document.createElement("canvas");
  a.width = w;
  a.height = h;
  return a;
}
export const colors = [
  "#ffb83e",
  "#ffefd4",
  "#4cbaff",
  "#ff4059",
  "#9673ff",
  "#59ffe2",
  "#ff8626",
  "#ff87cf",
];
function glowSprite(color: string) {
  const a = canvas(96),
    g = a.getContext("2d")!,
    v = g.createRadialGradient(48, 48, 0, 48, 48, 48);
  (
    [
      [0, "#fff"],
      [0.08, "#ffffffec"],
      [0.2, color + "d5"],
      [0.44, color + "45"],
      [1, color + "00"],
    ] as const
  ).forEach(([p, k]) => v.addColorStop(p, k));
  g.fillStyle = v;
  g.fillRect(0, 0, 96, 96);
  return a;
}
export type Stage = ReturnType<typeof lighting>;
export function lighting(ctx: CanvasRenderingContext2D) {
  const glows = colors.map(glowSprite);
  function dot(x: number, y: number, r: number, k: number, a = 1, b = r) {
    if (a < 0.009 || r < 0.1) return;
    ctx.globalAlpha = min(1, a);
    ctx.drawImage(glows[k], x - r, y - b, 2 * r, 2 * b);
  }
  function flare(x: number, y: number, r: number, k: number, a = 1) {
    dot(x, y, r * 0.6, k, a * 0.53);
    dot(x, y, r * 0.18, 1, a);
    dot(x, y, r, k, 0.9 * a, r * 0.022);
    dot(x, y, 0.026 * r, 1, 0.8 * a, 0.43 * r);
  }
  function shade(x: number, y: number, r: number, color: string, a: number) {
    ctx.globalAlpha = clamp(a);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color + "00");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return { ctx, glows, dot, flare, shade };
}
