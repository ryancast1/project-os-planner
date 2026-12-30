// Times are seconds into the 30-second bulletin.
export const headlineAt = 6.25;
export const standingsAt = 15.4;
const agesAt = 18.5;
const leadAt = 23.1;
export const portraitFrame = { x: 170, y: 307, width: 428, height: 534 };

// Shared drawing commands from the silent CDD clip, in its original 1920 × 1080 coordinates.
export function bulletinRenderer(g: CanvasRenderingContext2D) {
  const W = 1920,
    H = 1080,
    PI = Math.PI,
    ink = "#051739",
    ice = "#b4e5ff",
    white = "#fff";
  const font = '"Helvetica Neue",Arial,sans-serif';
  const sat = (n: number) => Math.min(1, Math.max(0, n)),
    ease = (n: number) => 1 - (1 - sat(n)) ** 4;
  function box(x: number, y: number, w: number, h: number, color: string | CanvasGradient) {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  }
  function gradient(x: number, y: number, w: number, h: number, ...colors: string[]) {
    const f = g.createLinearGradient(x, y, x + w, y + h);
    colors.forEach((s, i) => f.addColorStop(i / (colors.length - 1), s));
    return f;
  }
  function glow(x: number, y: number, r: number, color: string) {
    const m = g.createRadialGradient(x, y, 0, x, y, r);
    m.addColorStop(0, color);
    m.addColorStop(1, "transparent");
    box(x - r, y - r, r * 2, r * 2, m);
  }
  function stroke(x: number, y: number, X: number, Y: number, a: number, color: string | CanvasGradient) {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(X, Y);
    g.strokeStyle = color;
    g.lineWidth = a;
    g.stroke();
  }
  function txt(
    s: string,
    x: number,
    y: number,
    size: number,
    color = white,
    weight = 700,
    align: CanvasTextAlign = "left",
    max = 1920,
    face = font,
  ) {
    g.font = Math.min(900, Math.round(weight / 100) * 100) + " " + size + "px " + face;
    g.textBaseline = "middle";
    g.textAlign = align;
    g.fillStyle = color;
    g.fillText(s, x, y, max);
  }
  function center(
    s: string,
    x: number,
    y: number,
    size: number,
    color = white,
    max = 1750,
    w = 800,
    face = font,
  ) {
    txt(s, x, y, size, color, w, "center", max, face);
  }
  function cut(x: number, y: number, w: number, h: number) {
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
  }
  function sheen(x: number, y: number, w: number, h: number, t: number) {
    g.save();
    cut(x, y, w, h);
    const d = x + (w + 530) * t - 260;
    g.transform(1, 0, -0.45, 1, 0.45 * y, 0);
    box(d - 180, y, 360, h, gradient(d - 180, y, 360, 0, "#fff0", "#ffffff4a", "#fff0"));
    g.restore();
  }
  function logo(x: number, y: number, w: number, h: number) {
    box(x, y, w, h, gradient(x, y, 0, h, "#fa1639", "#b90021"));
    g.save();
    g.translate(x + w / 2, y + h / 2);
    g.transform(1, 0, -0.13, 1, 0, 0);
    center("CDD", 0, 1, h * 0.84, white, w * 0.85, 950);
    g.restore();
  }
  function glass(t: number) {
    box(0, 0, W, H, gradient(180, 0, 1410, 1080, "#320014", "#bb0020", "#580019"));

    glow(1420 + 100 * Math.sin(t * 0.55), 480, 750, "#ff254591");
    g.save();
    g.transform(1, 0, -0.52, 1, 0, 0);
    for (let i = -1; i < 15; i++) {
      const x = ((t * 170 + i * 222) % 3108) - 230;
      box(x, 0, 168, H, gradient(x, 0, 168, 0, "#ffffff00", "#b0caff0f"));
      stroke(x + 168, 0, x + 168, H, 1.5, "#c5e4ff26");
    }
    g.restore();
    for (let j = 0; j < 10; j++) {
      const x = 110 + ((j * 339 + t * 44) % 1950);
      stroke(x - 64, 94, x, 94, 2, "#ffffff44");
    }
  }
  function sphere(t: number, x: number, y: number, r: number) {
    g.save();
    g.translate(x, y);
    g.rotate(-0.24);
    g.beginPath();
    g.arc(0, 0, r, 0, PI * 2);
    g.clip();
    const f = g.createRadialGradient(-r * 0.4, -r * 0.6, 0, 0, 0, r);
    f.addColorStop(0, "#ff666963");
    f.addColorStop(0.75, "#3e000e75");
    f.addColorStop(1, "#ff73774d");
    box(-r, -r, r * 2, r * 2, f);
    g.strokeStyle = "#ffe0e249";
    g.lineWidth = 2;
    for (let i = 0; i < 24; i++) {
      const a = PI * (i / 24 + t * 0.072);
      g.beginPath();
      g.ellipse(0, 0, Math.abs(r * Math.cos(a)), r, 0, -PI / 2, PI / 2, Math.sin(a) < 0);
      g.stroke();
    }
    for (let i = -11; i <= 11; i++) {
      const a = (PI * i) / 24;
      stroke(-r * Math.cos(a), r * Math.sin(a), r * Math.cos(a), r * Math.sin(a), 1.6, "#ffffff40");
    }
    g.restore();
    for (let i = 0; i < 6; i++) {
      g.save();
      g.translate(x, y);
      g.rotate(-0.24);
      g.scale(1, 0.44 + i * 0.07);
      g.beginPath();
      g.arc(0, 0, r + 47 + i * 22, t * 1.15 + i * 1.14, t * 1.15 + i * 1.14 + 1.24);
      g.lineWidth = i % 2 ? 3 : 12;
      g.strokeStyle = i % 2 ? "#ffc796ca" : "#ffffff88";
      g.stroke();
      g.restore();
    }
  }
  function coldOpen(t: number) {
    glass(t);
    sphere(t, 960, 490, 570 + 140 * (1 - ease(t / 0.98)));
    const p = ease((t - 0.09) / 0.5),
      q = ease((t - 0.3) / 0.54),
      z = ease(t / 0.38);
    g.save();
    g.translate(960, 505);
    const scale = 0.96 + z * 0.04 + t * 0.007;
    g.scale(scale, scale);
    g.save();
    g.globalAlpha = z;
    logo(-244, -268, 224, 82);
    box(-20, -268, 264, 82, white);
    center("NEWS", 112, -224, 65, ink, 221, 900);
    g.restore();
    g.save();
    g.translate(-1770 * (1 - p), 0);
    g.shadowColor = "#3c0017";
    g.shadowBlur = 45;
    box(-780, -154, 1560, 202, gradient(0, -154, 0, 202, white, "#e7f0fc", "#bccddd"));
    g.shadowBlur = 0;
    center("BREAKING", 0, -49, 203, ink, 1450, 950);
    g.restore();
    g.save();
    g.translate(1750 * (1 - q), 0);
    box(-780, 50, 1560, 210, gradient(0, 50, 0, 210, "#fd1f3f", "#bd001b"));
    center("N E W S", 0, 164, 192, white, 1370, 900);
    box(-780, 260, 1560, 5, white);
    sheen(-780, -154, 1560, 420, ((t - 0.58) % 3.6) / 1.26);
    g.restore();
    center("2 0 2 6    /    C E L E B R I T Y   D E A T H   D R A F T", 0, 336, 33, white, 1340, 750);
    g.restore();
  }

  function topBar(t: number) {
    const l = 170,
      r = 1750,
      y = 191;
    g.save();
    g.shadowColor = "#000714a0";
    g.shadowBlur = 46;
    g.shadowOffsetY = 17;
    box(l, y, r - l, 652, "#051738");
    g.restore();
    box(l, y, r - l, 110, gradient(0, y, 0, 110, white, "#e9f0fc", "#c7d6ea"));
    box(l, y, 369, 110, gradient(l, y, 0, 110, "#f51732", "#c6001b", "#b7011f"));
    g.save();
    g.translate(354, y + 58);
    g.transform(1, 0, -0.12, 1, 0, 0);
    center("CDD NEWS", 0, 0, 62, white, 323, 900);
    g.restore();
    center("2026 CELEBRITY DEATH DRAFT", 1144, 250, 65, ink, 1120, 800);
    box(l, y + 110, r - l, 6, "#d40b2b");
    box(l, y + 116, r - l, 536, gradient(190, 295, 1230, 548, "#083b86", "#042459", "#041636"));
    g.save();
    cut(l, y + 116, r - l, 536);
    glow(840 + 600 * Math.cos(0.27 * t), 378, 784, "#1671eb6e");
    g.transform(1, 0, -0.5, 1, 0, 0);
    for (let i = 0; i < 6; i++) {
      const x = 1520 + i * 122 - 17 * (t - 6);
      box(x, y + 116, 117, 536, gradient(x, 0, 117, 0, "#ffffff00", "#b9dbff0a"));
    }
    g.restore();
    box(l, y + 650, r - l, 3, "#87caf6");
    sheen(l, y, r - l, 110, (t - 6.3) / 1.6);
  }
  function headline(t: number, hasPortrait: boolean) {
    const { x, y, width, height } = portraitFrame;
    if (hasPortrait) {
      // The still photo sits behind the canvas, independent of the animated type.
      g.clearRect(x, y, width, height);
      box(x + width, y, 3, height, "#a3c5ed");
    }
    const mid = hasPortrait ? 960 + width / 2 : 960;
    const v = ease((t - headlineAt + 0.04) / 0.58);
    g.save();
    g.globalAlpha = v;
    g.translate(0, 35 * (1 - v));
    center(
      "FORMER FEDERAL RESERVE CHAIRMAN",
      mid,
      431,
      hasPortrait ? 42 : 46,
      "#c4e3ff",
      hasPortrait ? 1040 : 1320,
      600,
    );
    center("BEN BERNANKE", mid, 578, hasPortrait ? 132 : 166, white, hasPortrait ? 1050 : 1420, 900);
    const p = ease((t - headlineAt - 0.4) / 0.35);
    g.save();
    cut(mid - p * 470, 668, p * 940, 132);
    box(mid - 360, 679, 720, 109, gradient(0, 679, 0, 109, "#ec1739", "#b5011d"));
    center("DIES AT 73", mid, 738, 78, white, 666, 800);
    g.restore();
    g.restore();
  }
  function board(t: number) {
    const p = ease((t - agesAt) / 0.57),
      q = ease((t - leadAt) / 0.62);
    const hits = 1330 - 163 * p;
    g.save();
    g.globalAlpha = ease((t - standingsAt - 0.01) / 0.32);
    txt("STANDINGS", 252, 379, 36, "#c1ddff", 750);
    center("HITS", hits, 379, 36, "#c1ddff", 274, 750);
    g.save();
    g.globalAlpha = p;
    center("TOTAL AGE", 1532, 379, 36, "#c1ddff", 330, 750);
    g.restore();
    for (let i = 0; i < 2; i++) {
      const y = 424 + i * 149,
        move = ease((t - standingsAt - 0.05 - i * 0.105) / 0.58);
      g.save();
      g.globalAlpha = move;
      g.translate(110 * (1 - move), 0);
      box(236, y, 1448, 132, gradient(236, y, 1448, 0, "#1e5095", "#103670"));
      stroke(236, y, 1684, y, 2, "#5d88b6");
      if (!i) {
        g.save();
        cut(236, y, 1448 * q, 132);
        box(236, y, 1448, 132, gradient(0, y, 0, 132, "#ffffff", "#d8e6f7"));
        box(236, y, 13, 132, "#ffca4d");
        g.restore();
      }
      const color = !i && q > 0.32 ? ink : white;
      txt(i ? "STEPHAN" : "RYAN", 295, y + 71, 79, color, 850);
      center("4", hits, y + 71, 82, !i && q > 0.68 ? ink : white, 186, 800);
      g.save();
      g.globalAlpha = p;
      center(i ? "346" : "335", 1532, y + 71, 82, !i && q > 0.86 ? ink : white, 275, 800);
      g.restore();
      g.restore();
    }
    g.restore();
    if (t >= agesAt && t < leadAt) {
      g.save();
      g.globalAlpha = p * (1 - ease((t - leadAt + 0.3) / 0.3));
      center("Lower combined age wins the tiebreaker", 960, 775, 43, ice, 1350, 550);
      g.restore();
    }
    if (q > 0) {
      g.save();
      g.globalAlpha = q;
      box(236, 728, 1448, 88, gradient(236, 728, 1340, 0, "#af001e", "#e10b29", "#af001e"));
      center("RYAN TAKES THE LEAD", 960, 776, 56, white, 1348, 850);
      sheen(236, 728, 1448, 88, (t - leadAt - 0.16) / 1.18);
      g.restore();
    }
  }
  function wipe(t: number, at: number) {
    const u = (t - at + 0.27) / 0.54;
    if (u <= 0 || u >= 1) return;
    g.save();
    g.transform(1, 0, -0.38, 1, 0, 0);
    const x = u * 5320 - 2700;
    box(x, 0, 2390, H, gradient(x, 0, 2300, 0, "#031738", "#174caa", "#031738"));
    box(x + 58, 0, 2130, H, gradient(x, 0, 2300, 0, "#af001a", "#ff173a", "#93021e"));
    box(x + 2188, 0, 13, H, "#fff");
    box(x + 2250, 0, 15, H, "#5aafff");
    g.restore();
  }

  function chyron(t: number) {
    const reveal = ease((t - standingsAt - 0.3) / 0.56);
    if (!reveal) return;
    g.save();
    cut(170, 844, 1580 * reveal, 106);
    box(170, 844, 1580, 106, gradient(0, 844, 0, 106, "#fff", "#e0ebfa"));
    box(170, 844, 15, 106, "#da0b2f");
    center("Ben Bernanke delivers last minute bailout", 964, 900, 66, ink, 1490, 750);
    g.restore();
  }

  function standingsWipe(t: number) {
    if (Math.abs(t - standingsAt) < 0.29) {
      g.save();
      cut(170, 307, 1580, 536);
      g.transform(1, 0, -0.45, 1, 0, 0);
      const x = ((t - standingsAt) / 0.58) * 4280 + 220;
      box(x, 307, 1990, 536, gradient(x, 0, 1990, 0, "#00234e", "#0252a5", "#083c80"));
      box(x + 1934, 307, 56, 536, "#d90f2a");
      box(x + 1927, 307, 7, 536, white);
      g.restore();
    }
  }

  return function draw(t: number, reduceMotion: boolean, hasPortrait = false) {
    g.clearRect(0, 0, W, H);
    if (t < 0) return;
    g.save();
    if (t < headlineAt) {
      // Reveal the opener over the running countdown, then wipe back to the live skyline.
      if (!reduceMotion && t < 0.54) {
        const edge = (W + 420) * ease(t / 0.54);
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(edge, 0);
        g.lineTo(edge - 420, H);
        g.lineTo(0, H);
        g.clip();
      }
      coldOpen(reduceMotion ? 1.5 : t);
    } else {
      // Leave the year and clock visible above the news desk.
      box(0, 0, W, H, gradient(0, 0, 0, H, "#020e2b00", "#04245b6b", "#031d4770", "#00153311"));
      topBar(t);
      if (t < standingsAt) headline(t, hasPortrait);
      else {
        board(t);
        chyron(t);
      }
      if (!reduceMotion) standingsWipe(t);
    }
    if (!reduceMotion) wipe(t, headlineAt);
    g.restore();
    g.save();
    const badgeY = t < headlineAt ? 48 : 971;
    g.globalAlpha = reduceMotion ? 1 : ease(t / 0.32);
    box(1682, badgeY, 160, 46, "#031028ed");
    center("PARODY", 1762, badgeY + 24, 26, white, 140, 700);
    g.restore();
  };
}
