import { choreography } from "./fireworks";
import { goldTitle } from "./midnightGold";
import { crystal } from "./crystal";
import { launchDrones } from "./drones";
import { lighting, canvas, randomSource, W, H, X, Y, TAU, mix, clamp, ease, type Stage } from "./stage";

// The normal city and river keep running under the canvas. We cover them
// with a close-up only while the camera follows the crystal ball.
function closeUp({ ctx, dot }: Stage) {
  const { rnd, rand } = randomSource();
  const stars = Array.from({ length: 246 }, () => [rnd() * W, rnd() * 730, rand(1, 5), rnd() * TAU]);
  const city = canvas(W, H),
    blur = canvas(W, H);
  const sky = new Image();
  sky.onload = () => {
    const photo = city.getContext("2d")!;
    photo.drawImage(sky, 0, 0, W, H);
    const b = blur.getContext("2d")!;
    b.filter = "blur(5px)";
    b.drawImage(city, -6, -6, W + 12, H + 12);
    b.filter = "none";
    b.globalCompositeOperation = "lighter";
    const pixels = photo.getImageData(0, 0, W, H).data;
    for (let i = 0; i < 30000; i++) {
      const x = Math.floor(rnd() * W),
        y = Math.floor(rand(460, H)),
        j = (y * W + x) * 4;
      if (pixels[j] + pixels[j + 1] + pixels[j + 2] < 480) continue;
      b.fillStyle = "rgba(" + pixels[j] + "," + pixels[j + 1] + "," + pixels[j + 2] + ",.2)";
      b.beginPath();
      b.arc(x, y, rand(2, 7), 0, TAU);
      b.fill();
    }
    b.globalCompositeOperation = "source-over";
    b.fillStyle = "rgba(0,7,31,.33)";
    b.fillRect(0, 0, W, H);
  };
  sky.src = "/new-years/queensboro.webp";
  return (t: number) => {
    const zoom = ease(-60, -58.72, t) * ease(0.75, 0, t);
    if (!zoom) return;
    ctx.save();
    const z = 1 + zoom * 0.8;
    ctx.translate(X, 680 + zoom * 12);
    ctx.scale(z, z);
    ctx.translate(-X, -680);
    if (zoom < 1) ctx.drawImage(city, 0, 0);
    ctx.globalAlpha = zoom;
    ctx.drawImage(blur, 0, 0);
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const [x, y, r, p] of stars) dot(x, y, r, 1, zoom * (0.38 + 0.26 * Math.sin(p + t * 1.7)));
    ctx.restore();
  };
}

export function playMidnight(surface: HTMLCanvasElement, midnightAt: number) {
  const ctx = surface.getContext("2d")!;
  const stage = lighting(ctx);
  const { flare, shade } = stage;
  const backdrop = closeUp(stage),
    count = crystal(stage),
    fireworks = choreography(stage);
  const title = goldTitle(stage),
    drones = launchDrones(stage);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let raf = 0;
  let timer = 0;
  function draw() {
    const t = (Date.now() - midnightAt) / 1000;
    if (t < -60) {
      timer = window.setTimeout(draw, (-60 - t) * 1000);
      return;
    }
    ctx.clearRect(0, 0, W, H);
    if (!reduce.matches) {
      backdrop(t);
      if (t >= -59) fireworks(t);
    }
    ctx.save();
    // Preserve round objects and lettering when the browser isn't 16:9.
    const ratio = ((surface.clientWidth / Math.max(1, surface.clientHeight)) * H) / W;
    const anchor = t < 0 ? H / 2 : 390;
    ctx.translate(X, anchor);
    ctx.scale(Math.min(1, 1 / ratio), Math.min(1, ratio));
    ctx.translate(-X, -anchor);
    if (reduce.matches) {
      if (t < 0) count(t, 1, 440, 284, true);
      else title(18);
      ctx.restore();
      timer = window.setTimeout(draw, (1 - (t - Math.floor(t))) * 1000);
      return;
    }
    if (t < 0) {
      const u = ease(-60, -59, t),
        y = mix(690, 335 + 356 * clamp((60 + t) / 60), u),
        r = mix(74, 289 + 16 * ease(-10, -1, t), u);
      count(t, u, y, r);
      if (t > -0.38) {
        ctx.globalCompositeOperation = "lighter";
        flare(X, y, 1240, 0, ease(-0.38, 0.03, t));
      }
    } else {
      ctx.save();
      shade(X, Y, 870, "#000414", 0.72);
      ctx.restore();
      title(t);
      drones(t);
      if (t < 0.68) {
        ctx.globalCompositeOperation = "lighter";
        shade(X, 670, 1490, "#ffce6e", (1 - t / 0.68) ** 2);
        flare(X, 680, 1400, 1, (1 - t / 0.68) ** 3);
      }
    }
    ctx.restore();
    if (t < 61) raf = requestAnimationFrame(draw);
  }
  function stop() {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
  }
  function restart() {
    stop();
    if (!document.hidden) draw();
  }
  restart();
  document.addEventListener("visibilitychange", restart);
  reduce.addEventListener("change", restart);
  return () => {
    stop();
    document.removeEventListener("visibilitychange", restart);
    reduce.removeEventListener("change", restart);
  };
}
