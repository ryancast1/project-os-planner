import { type Stage, canvas, colors, randomSource, clamp, W, X, TAU } from "./stage";
type Spark = { x: number; y: number; k: number; life: number; p: number; w: number };
type Shell = {
  x: number;
  y: number;
  k: number;
  at: number;
  r: number;
  type: string;
  life: number;
  drift: number;
  stars: Spark[];
};
// Seed every burst once. Calculate trails from the absolute show time so
// skipped frames or returning from sleep never delay the midnight volley.
export function choreography({ ctx, dot, flare, glows }: Stage) {
  const { rnd, rand } = randomSource();
  const { cos, sin, exp, sqrt, pow, min, max } = Math;
  const shells: Shell[] = [];

  function shell(at: number, x: number, y: number, r: number, k: number, type = "peony", life = 2.6) {
    const stars = [];
    const N = type === "willow" ? 180 : type === "ring" ? 95 : type === "pop" ? 54 : 123;
    for (let j = 0; j < N; j++) {
      const a = j * 2.39996 + rand(-0.02, 0.02),
        z = rand(-1, 1),
        ring = type === "ring",
        core = j % 6 === 0,
        rad = r * (core ? 0.49 : 1) * (ring ? 1 : sqrt(1 - z * z) * rand(0.84, 1.08));
      stars.push({
        x: rad * cos(a),
        y: rad * sin(a) * (ring ? 0.84 : 1),
        k: core ? 1 : k,
        life: life * rand(0.56, 1),
        p: rnd() * TAU,
        w: rand(0.6, 1.27),
      });
    }
    shells.push({ at, x, y, r, k, type, life, stars, drift: rand(-99, 99) });
  }
  for (let i = 1; i <= 58; i++) {
    if (i > 10 && i % 4 !== 0) continue;
    const x = rand(190, 484);
    shell(-i, i % 3 === 1 ? x : W - x, rand(155, 390), i <= 5 ? 205 : 146, i % 2 ? 0 : 1, "pop", 1.3);
    if (i < 4) shell(-i, i % 3 === 1 ? W - x : x, rand(120, 410), 168, 0, "pop", 1.19);
  }
  for (const t of [0, 2.15, 48.9, 55.1, 58.1]) {
    for (const x of [207, 1713]) shell(t, x, 234, 342, 0, "willow", 3.75);
    shell(t + 0.16, X, 114, 348, 1, "peony", 2.6);
  }
  for (let t = 3.1, i = 0; t < 59; t += rand(0.35, 0.74), i++) {
    if (t > 21 && t < 47 && i % 3 === 0) continue;
    let x = rand(85, 410),
      y = rand(146, 454),
      r = rand(172, 330);
    const k = [0, 2, 1, 0, 4, 3, 0, 2, 5, 1, 7][i % 11];
    const type = i % 8 === 0 ? "ring" : k === 0 ? "willow" : "peony";
    if (t < 10) {
      x = rand(65, 264);
      y = rand(110, 465);
      r *= 0.88;
    }
    shell(t, i % 2 ? x : W - x, y, r, k, type, k ? 2.55 : 3.75);
    if (i % 5 === 0 || t > 53) shell(t + 0.12, i % 2 ? W - x : x, y, r, k, type, 3);
    if (t > 53 || (i % 7 === 1 && t < 20))
      shell(t + 0.27, rand(510, 1360), rand(75, 165), 275, t > 53 ? 0 : 1, "willow", 3.4);
  }
  const cloud = canvas(192),
    cg = cloud.getContext("2d")!;
  for (let i = 0; i < 84; i++) {
    const a = rnd() * TAU,
      r = sqrt(rnd()) * 61;
    cg.globalAlpha = rand(0.025, 0.105);
    cg.drawImage(glows[1], 66 + cos(a) * r, 66 + sin(a) * r, 62, 62);
  }
  return function fireworks(t: number) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (const h of shells) {
      const age = t - h.at;
      if (age < -0.9 || age > h.life + 1.2) continue;
      const { x, y, k, r, type } = h,
        willow = type === "willow",
        small = type === "pop";
      if (age < 0) {
        if (small || h.at < 1) continue;
        for (let j = 0; j < 33; j++) {
          const d = -age / 0.9 + j * 0.009;
          if (d > 1) break;
          dot(
            x + h.drift * d + sin(j * 4) * j * 0.07,
            y + (735 - y) * (0.35 * d + 0.65 * d * d),
            j ? 4.4 : 13,
            j ? 0 : 1,
            (1 - j / 33) ** 2,
          );
        }
        continue;
      }
      const power = pow(clamp(1 - age / h.life), 2),
        puff = r * (0.65 + 0.54 * age);
      if (!small) {
        ctx.globalAlpha = 0.17 * clamp(1 - age / (h.life + 1.2));
        ctx.drawImage(cloud, x - puff + 34 * age, y - puff * 0.8, puff * 2, puff * 1.6);
        dot(x, y, r * 1.6, k, power * 0.25);
        ctx.fillStyle = colors[k];
        for (let j = 0; j < 54; j++) {
          const wave = sin(j * 22 + 4 * t + x),
            w = (0.1 + 0.09 * wave) * r;
          ctx.globalAlpha = 0.48 * power * (1 - j / 69);
          ctx.fillRect(x - w / 2 + sin(j * 47.71 + x + t * 2) * (14 + j * 0.6), 978 + 1.91 * j, w, 1.3);
        }
      }
      if (age > h.life) continue;
      if (age < 0.24) flare(x, y, 224, k, pow(1 - age / 0.24, 2));
      const drag = small ? 3.8 : willow ? 1.48 : 2.3,
        grav = willow ? 39 : 32,
        steps = willow ? 16 : 9;
      for (let j = steps - 1; j >= 0; j--) {
        const now = age - j * min(age / steps, willow ? 0.044 : 0.027),
          f = 1 - exp(-drag * now),
          fall = grav * now * now;
        for (const s of h.stars) {
          if (s.life < age) continue;
          const px = x + s.x * f + 6 * now * now,
            py = y + s.y * f + fall;
          if (px < 0 || px > W || py < 0 || py > 740) continue;
          const a =
            clamp((1 - age / s.life) * 2.6) *
            (0.77 + 0.23 * cos(s.p + now * 17 + 5 * j)) *
            pow(1 - j / steps, 1.25);
          if (j === 0) dot(px, py, 11 * s.w, s.k, a);
          else if (a > 0.065) {
            const q = max(0, now - 0.045),
              back = 1 - exp(-drag * q);
            ctx.globalAlpha = 0.82 * a;
            ctx.strokeStyle = colors[s.k];
            ctx.lineWidth = s.w * (willow ? 1.47 : 1.14);
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(x + s.x * back + 6 * q * q, y + s.y * back + grav * q * q);
            ctx.stroke();
            if (willow && sin(j * 13 + s.p * 55 + now * 31) > 0.78) dot(px, py, 4.6, 1, a);
          }
        }
      }
    }
    ctx.restore();
  };
}
