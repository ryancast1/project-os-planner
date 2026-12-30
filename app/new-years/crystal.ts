import { type Stage, randomSource, TAU, X, mix, ease, clamp } from "./stage";
// Subdivide an icosahedron on the unit sphere. Each glass panel has a
// triangular table, three polished edges and three cuts below the surface.
type Vector = number[];
type Facet = [Vector, Vector, Vector, number, number];
const { sqrt, sin, cos, max, min, pow, floor } = Math;
const unit = (v: Vector) => {
    const m = Math.hypot(...v);
    return v.map((x) => x / m);
  },
  mid = (a: Vector, b: Vector) => unit(a.map((v, i) => v + b[i]));
function geodesic() {
  const { rnd } = randomSource();
  const f = (1 + sqrt(5)) / 2;
  let v: Vector[] = [];
  for (const i of [1, -1]) for (const j of [1, -1]) v.push([0, i, j * f], [i, j * f, 0], [i * f, 0, j]);
  v = v.map(unit);
  const tris: Facet[] = [];
  function split(a: Vector, b: Vector, c: Vector, n: number) {
    if (!n) {
      tris.push([a, b, c, rnd(), rnd()]);
      return;
    }
    const d = mid(a, b),
      e = mid(b, c),
      h = mid(a, c);
    split(a, d, h, n - 1);
    split(d, b, e, n - 1);
    split(h, e, c, n - 1);
    split(d, e, h, n - 1);
  }
  const near = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > 0.4;
  for (let i = 0; i < 12; i++)
    for (let j = i + 1; j < 12; j++)
      for (let k = j + 1; k < 12; k++)
        if (near(v[i], v[j]) && near(v[j], v[k]) && near(v[k], v[i])) split(v[i], v[j], v[k], 3);
  return tris;
}
const tris = geodesic();
const goldPalette = [
  "#3e2014",
  "#643718",
  "#945021",
  "#cc7925",
  "#f5a73b",
  "#ffce68",
  "#ffe4a7",
  "#fff1cd",
  "#fffbe6",
  "#ffffff",
];
const ice = [
  "#0c193a",
  "#24365d",
  "#334e91",
  "#416bb5",
  "#72a6dd",
  "#85cbff",
  "#b0d8ff",
  "#dcf1ff",
  "#f1faff",
  "#ffffff",
];
export function crystal({ ctx, dot, flare }: Stage) {
  function triangle(a: Vector, b: Vector, c: Vector, color: string) {
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  function orb(t: number, y: number, r: number, u: number, beat: number) {
    // Slow reflections at the top. Both the speed and the amplitude of the
    // facet lights reach the rehearsal's full intensity for the last ten beats.
    const ramp = clamp((t + 60) / 50);
    const intensity = 0.12 + 0.88 * ramp * ramp;
    const time = t < -10 ? -10 + 50 * (0.24 * (ramp - 1) + (0.76 * (ramp ** 3 - 1)) / 3) : t;
    beat *= intensity;
    const angle = 0.45 + 0.041 * time,
      ca = cos(angle),
      sa = sin(angle),
      stars = [];
    const project = ([a, b, d]: Vector) => {
      const x = a * ca + d * sa,
        z = d * ca - a * sa,
        dy = 0.984 * b - 0.178 * z,
        dz = 0.178 * b + 0.984 * z;
      return [x * r, dy * r, dz];
    };
    ctx.save();
    ctx.translate(X, y);
    ctx.globalCompositeOperation = "lighter";
    dot(0, 0, 2.45 * r, 0, 0.32 + 0.23 * beat);
    dot(0, 0, 1.68 * r, 1, 0.3);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fillStyle = "#fcd689";
    ctx.fill();
    ctx.save();
    ctx.clip();
    for (const [A, B, C, id, noise] of tris) {
      const pts = [project(A), project(B), project(C)],
        z = (pts[0][2] + pts[1][2] + pts[2][2]) / 3;
      if (z < 0) continue;
      const x = (pts[0][0] + pts[1][0] + pts[2][0]) / 3,
        b = (pts[0][1] + pts[1][1] + pts[2][1]) / 3,
        cy = [x, b],
        wave = sin((9 * b) / r + 1.8 * time + (3 * x) / r),
        tw = sin(time * 2.3 + id * TAU + 4 * z),
        pulse = pow(max(0, cos((8 * b) / r + time * 2.5)), 5),
        lamp = pow(max(0, sin(id * 134 + 4 * time)), 14),
        blue = (noise < (0.14 + 0.28 * intensity * max(0, wave)) * ease(-3, -5, t) || id < 0.07) && u > 0.6,
        pal = blue ? ice : goldPalette,
        val =
          0.35 +
          0.24 * noise +
          0.055 * (1 - intensity) +
          intensity * (0.17 * tw + 0.12 * wave + 0.28 * pulse + 0.18 * lamp) +
          0.12 * beat;
      const col = (k: number) => pal[max(0, min(9, floor(10 * (val + k))))];
      triangle(pts[0], pts[1], pts[2], col(-0.31));
      const inset = pts.map(([a, h]) => [mix(x, a, 0.89), mix(b, h, 0.89)]);
      for (let j = 0; j < 3; j++) {
        const a = inset[j],
          h = inset[(j + 1) % 3],
          p = [(a[0] + h[0]) * 0.5, (a[1] + h[1]) * 0.5];
        const s = 0.25 * sin(2.094 * j + id * 16 + angle * 2 + (3 * x) / r);
        triangle(a, p, cy, col(s + 0.14));
        triangle(p, h, cy, col(-s - 0.08));
        const e = [mix(x, a[0], 0.69), mix(b, a[1], 0.69)],
          f = [mix(x, h[0], 0.69), mix(b, h[1], 0.69)];
        triangle(p, e, f, col(s * 0.62 + 0.16));
      }
      ctx.strokeStyle = col(0.21);
      ctx.lineWidth = max(0.35, r * 0.0035);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.closePath();
      ctx.stroke();
      if (z < 0.83 && (lamp > 0.2 || noise > 0.94)) stars.push([x, b, blue ? 2 : 0, lamp, noise]);
    }
    ctx.restore();
    ctx.globalCompositeOperation = "lighter";
    for (const [x, b, k, l, n] of stars) {
      dot(x, b, r * (0.06 + 0.074 * l), k, intensity * (0.42 + 0.56 * l));
      if (n > 0.9 && l > 0.58) flare(x, b, 0.43 * r, k, intensity * (l - 0.58) * 2.2);
    }
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = "#fff1b6";
    ctx.lineWidth = r * 0.007;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
    flare(-r * 0.58, -r * 0.81, 0.67 * r, 1, intensity * (0.55 + 0.35 * sin(3 * time)));
    flare(r * 0.866, r * 0.5, 0.48 * r, 0, intensity * (0.58 + 0.3 * sin(time * 4)));
    ctx.restore();
  }
  return function count(t: number, u: number, y: number, r: number, still = false) {
    const n = Math.ceil(-t),
      beat = pow(1 - (t - floor(t)), 5);
    ctx.save();
    const poleW = 8 + u * 13,
      gradient = ctx.createLinearGradient(X - poleW / 2, 0, X + poleW / 2, 0);
    ["#361e15", "#ba772d", "#fffed9", "#f7ce74", "#754416", "#341a19"].forEach((v, i) =>
      gradient.addColorStop(i / 5, v),
    );
    const top = mix(690, -45, u);
    ctx.fillStyle = gradient;
    ctx.fillRect(X - poleW / 2, top, poleW, 951 + 132 * u - top);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 25; i++) dot(X, top + i * 42, 8, 0, 0.38);
    flare(X, top, 67, 0, 1);
    ctx.restore();
    orb(still ? -60 : t, y, r, u, still ? 0 : beat);
    ctx.save();
    ctx.globalAlpha = ease(0.28, 1, u);
    ctx.translate(X, y);
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    const size = (n > 9 ? 1.02 : 1.27) * r * (1 + 0.033 * beat);
    ctx.font = "600 " + size + 'px "Helvetica Neue",Arial,sans-serif';
    const digits = String(min(60, n)),
      baseline = 0.044 * size;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#141528";
    ctx.lineWidth = size * 0.052;
    ctx.shadowColor = "#060c24b0";
    ctx.shadowBlur = size * 0.027;
    ctx.shadowOffsetY = size * 0.018;
    ctx.strokeText(digits, 0, baseline);
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = "#b6843c";
    ctx.lineWidth = size * 0.013;
    ctx.strokeText(digits, 0, baseline);
    const fill = ctx.createLinearGradient(0, -size * 0.35, 0, size * 0.4);
    fill.addColorStop(0, "#fff");
    fill.addColorStop(0.56, "#fffcef");
    fill.addColorStop(1, "#ffd384");
    ctx.fillStyle = fill;
    ctx.fillText(digits, 0, baseline);
    ctx.restore();
  };
}
