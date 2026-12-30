import { type Stage, canvas, W, H, X, TAU, randomSource, mix, ease } from "./stage";

// Paths in a 200-unit cap height. A separate flight line follows each
// contour, so the lamps follow diagonals and curves at even intervals.
const letters: Record<string, [number, ...string[]]> = {
  H: [156, "M0 0H29V84H127V0H156V200H127V112H29V200H0Z"],
  A: [178, "M0 200L73 0H105L178 200H146L129 152H49L32 200Z", "M59 125L89 39L119 125Z"],
  P: [146, "M0 0H78C169 0 169 124 78 124H30V200H0Z", "M30 27V97H76C128 97 128 27 76 27Z"],
  Y: [170, "M0 0H35L85 89L135 0H170L100 119V200H70V119Z"],
  N: [156, "M0 0H30L127 147V0H156V200H126L29 53V200H0Z"],
  E: [136, "M0 0H136V27H30V84H122V111H30V173H136V200H0Z"],
  W: [222, "M0 0H31L65 151L98 13H124L157 151L191 0H222L172 200H142L111 73L80 200H50Z"],
  R: [152, "M0 0H77C164 0 166 103 106 119L152 200H117L75 124H30V200H0Z", "M30 27V97H76C128 97 128 27 76 27Z"],
  "!": [30, "M0 0H30L26 136H4Z", "M0 170H30V200H0Z"],
  " ": [42],
};
type Point = { x: number; y: number; cool: boolean };
type Drone = {
  from: Point;
  to: Point;
  phase: number;
  tilt: number;
  delay: number;
  spread: number;
  height: number;
};
function formation() {
  const paths: {
    path: SVGPathElement;
    x: number;
    y: number;
    scale: number;
    length: number;
    cool: boolean;
  }[] = [];
  function add(d: string, x: number, y: number, scale: number, cool: boolean) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    paths.push({ path, x, y, scale, length: path.getTotalLength() * scale, cool });
  }
  function line(text: string, y: number, width: number, cool: boolean) {
    const gap = 40;
    const scale = width / ([...text].reduce((sum, c) => sum + letters[c][0], 0) + (text.length - 1) * gap);
    let x = X - width / 2;
    for (const c of text) {
      const [advance, ...strokes] = letters[c];
      for (const stroke of strokes) add(stroke, x, y, scale, cool);
      x += (advance + gap) * scale;
    }
  }
  function sample() {
    // Allocate the exact same fleet across both figures without dropping
    // arbitrary lights or duplicating the end of a closed loop.
    const total = paths.reduce((sum, p) => sum + p.length, 0);
    let distance = 0;
    const points: Point[] = [];
    for (const { path, x, y, scale, length, cool } of paths) {
      distance += length;
      const n = Math.round((880 * distance) / total) - points.length;
      const spacing = length / scale / (path.getAttribute("d")!.endsWith("Z") ? n : n - 1);
      for (let i = 0; i < n; i++) {
        const point = path.getPointAtLength(spacing * i);
        points.push({ x: x + point.x * scale, y: y + point.y * scale, cool });
      }
    }
    paths.length = 0;
    return points;
  }
  line("HAPPY", 100, 1084, true);
  line("NEW YEAR!", 406, 1516, false);
  const words = sample();
  // Four nested bands follow the polished face of each numeral.
  for (let band = 0; band < 4; band++) {
    const d = (band - 1.5) * 20;
    const cool = band === 0;
    for (const x of [471, 1131]) {
      add(
        `M${-102 - d} 373 C${-102 - d} ${236 - d} ${103 + d} ${236 - d} ${103 + d} 373 C${103 + d} ${455 + d} ${25 + d} ${510 + d} ${-74 + 2 * d} ${590 + 0.2 * d} V${627 - d} H120`,
        x,
        0,
        1,
        cool,
      );
    }
    add(
      "M0 -176 C90 -176 115 -118 115 0 S90 176 0 176 S-115 118 -115 0 S-90 -176 0 -176Z",
      796,
      456,
      1 + d / 145,
      cool,
    );
    add(`M-121 ${294 - d} H${88 + d * 1.45} L${-65 + d} 653`, 1451, 0, 1, cool);
  }
  return { words, year: sample() };
}

function shadow(points: Point[]) {
  const mask = canvas(W, H),
    ctx = mask.getContext("2d")!;
  ctx.fillStyle = "#010616";
  for (const p of points) ctx.fillRect(p.x - 18, p.y - 18, 36, 36);
  const halo = canvas(W, H),
    b = halo.getContext("2d")!;
  b.filter = "blur(18px)";
  b.drawImage(mask, 0, 0);
  return halo;
}

export function launchDrones({ ctx, dot }: Stage) {
  const { words, year } = formation();
  const wordShadow = shadow(words),
    yearShadow = shadow(year);
  const { rnd, rand } = randomSource();
  const fleet: Drone[] = [];
  // Recursively pair close groups to keep crossing paths short.
  function assign(a: Point[], b: Point[], depth: number) {
    if (a.length === 1) {
      fleet.push({
        from: a[0],
        to: b[0],
        phase: rnd() * TAU,
        tilt: rand(-1, 1),
        delay: rnd(),
        spread: rand(0.64, 1.27),
        height: rand(-1, 1),
      });
      return;
    }
    const axis = depth % 2 ? "y" : "x",
      other = axis === "y" ? "x" : "y";
    const sort = (p: Point, q: Point) => p[axis] - q[axis] || p[other] - q[other];
    a.sort(sort);
    b.sort(sort);
    const k = Math.floor(a.length / 2);
    assign(a.slice(0, k), b.slice(0, k), depth + 1);
    assign(a.slice(k), b.slice(k), depth + 1);
  }
  assign(words, year, 0);
  const { sin, cos, exp, PI, max, pow } = Math;
  return function drones(t: number) {
    if (t >= 16) return;
    ctx.save();
    ctx.globalAlpha = ease(0.6, 1.6, t) * ease(6.5, 5.7, t) * 0.96;
    ctx.drawImage(wordShadow, 0, 0);
    ctx.globalAlpha = ease(8.1, 9.3, t) * ease(16, 15, t) * 0.96;
    ctx.drawImage(yearShadow, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    const opacity = ease(0, 0.19, t) * ease(16, 14.8, t);
    const launch = 1 - exp(-5.4 * t);
    for (const { from, to, phase, tilt, delay, spread, height } of fleet) {
      const into = ease(0.14 + 0.17 * delay, 1.26 + 0.55 * delay, t);
      const morph = ease(6 + 0.46 * delay, 8.95 + 0.55 * delay, t);
      const bow = sin(PI * morph);
      const x0 = X + launch * ((from.x - X) * spread + tilt * 285);
      const y0 = 686 + launch * (from.y - 686 + height * 338);
      const x =
        mix(mix(x0, from.x, into), to.x, morph) +
        bow * (tilt * 94 + 42 * sin(phase + 3 * morph)) +
        1.3 * sin(phase + t * 1.57);
      const y =
        mix(mix(y0, from.y, into), to.y, morph) + bow * (height * 97 - 56) + 1.45 * cos(phase * 3 + t * 1.41);
      // A travelling highlight sweeps the individual LEDs. Keep the white
      // cores separated even as the surrounding coloured bloom brightens.
      const wave = pow(max(0, cos(0.006 * x + 0.0016 * y - 2 * t)), 14);
      const lum = opacity * (0.93 + 0.07 * sin(phase + 2 * t));
      const cool = morph < 0.48 ? from.cool : to.cool;
      const k = cool ? 2 : 0;
      dot(x, y, 24 + wave * 8, k, (0.46 + 0.17 * wave) * lum);
      dot(x, y, 12 + wave * 2, k, lum);
      dot(x, y, 6, 1, lum);
      if (wave > 0.4) dot(x, y, 26, 1, 0.62 * wave * lum, 1.7);
    }
    ctx.restore();
  };
}
