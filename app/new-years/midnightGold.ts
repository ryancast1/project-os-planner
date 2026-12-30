import { type Stage, W, H, X, canvas, clamp, ease } from "./stage";
import { yearGeometry } from "./yearGeometry";

const vertexShader = `
attribute vec3 position;
attribute vec3 normal;
uniform vec2 scale;
uniform float time;
varying vec3 n, eye, local;
varying float face;

void main() {
  // Fixed camera and tilt. The whole year grows once, with no overshoot.
  float t = clamp(time / .85, 0., 1.);
  float zoom = 1. - .22 * (1. - t) * (1. - t) * (1. - t);
  float c = cos(.17), s = sin(.17);
  mat2 pitch = mat2(c, s, -s, c);
  local = position;
  vec3 p = position;
  p.yz = pitch * p.yz;
  face = normal.z;
  n = normal;
  n.yz = pitch * n.yz;
  eye = vec3(-p.xy, 4.6 - p.z);
  gl_Position = vec4(p.xy * scale * 4.6 * zoom, -p.z, eye.z);
  gl_Position.y += .16 * eye.z;
}`;

const fragmentShader = `
precision highp float;
varying vec3 n, eye, local;
varying float face;
uniform float time;

float stripe(float d, float width) {
  return 1. - smoothstep(0., width, abs(d));
}

// Warm studio softboxes reflected in the face and narrow strips of
// light along the sides. Work in display space for the gold colour ramp.
vec3 gold(float light) {
  vec3 base = mix(vec3(.145,.052,.014), vec3(.91,.529,.105), smoothstep(0.,.67,light));
  base = mix(base, vec3(1.,.84,.435), smoothstep(.58,.94,light));
  return mix(base, vec3(1.,.995,.922), smoothstep(.89,1.31,light));
}

void main() {
  vec3 N = normalize(n);
  vec3 V = normalize(eye);
  vec3 R = reflect(-V, N);
  float x = local.x, y = local.y;
  float arc = y + .062 * x * x;
  float sweep = x + .48 * y - (mod(time + .25, 5.8) * 1.88 - 4.);
  float glint = stripe(sweep,.5) + .38 * stripe(sweep,.115);
  float grain = fract(52.982 * fract(dot(local.xy * 600., vec2(.06711, .00584)))) - .5;
  float light;
  if (face > .999) {
    // A satin face with a darker reflected horizon and soft overhead panels.
    light = .855 + .32 * stripe(arc + .32,.36) - .27 * stripe(arc - .14,.23)
           + .22 * stripe(arc - .39,.2) + .097 * sin(7. * R.x + 3. * R.y)
           + .088 * cos(x * 5.) + .49 * glint + grain * .055
           + .085 * sin(12. * R.x + 9. * R.y);
  } else {
    float band = R.y + .36 * R.x + .15 * sin(4. * R.z);
    light = .18 + .34 * (.5 - R.y * .5)
        + .83 * stripe(band + .61,.26) + .74 * stripe(band - .53,.19)
        + .81 * stripe(R.x - .4 * R.z + .06,.135)
        + .52 * stripe(sin(10. * band + R.x),.49)
        + .36 * glint;
    if (face < .01) {
      float z = local.z;
      light = light * .71 + .29 * stripe(z + .046,.023)
           + .46 * stripe(z + .145,.012) - .22 * stripe(z + .119,.013);
    } else {
      light += .12 + .26 * sin(9. * x + 6. * y);
    }
    light += .32 * pow(1. - abs(dot(N,V)), 3.);
  }
  gl_FragColor = vec4(gold(light), 1.);
}`;

// Rasterize the bevels once, then animate the reflected light on the plate.
function renderYear(canvas: HTMLCanvasElement, plate: CanvasRenderingContext2D) {
  const gl = canvas.getContext("webgl", { antialias: true, alpha: true });
  if (!gl) return;
  const program = gl.createProgram();
  if (!program) return;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertexShader],
    [gl.FRAGMENT_SHADER, fragmentShader],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) {
      gl.deleteProgram(program);
      return;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("Using fallback midnight title", gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return;
  }

  const mesh = yearGeometry();
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
  gl.useProgram(program);
  for (const [name, offset] of [
    ["position", 0],
    ["normal", 3],
  ] as const) {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, offset * 4);
  }
  gl.enable(gl.DEPTH_TEST);

  gl.viewport(0, 0, W, H);
  gl.uniform2f(gl.getUniformLocation(program, "scale"), 820 / W, -820 / H);
  gl.uniform1f(gl.getUniformLocation(program, "time"), 4);
  gl.drawArrays(gl.TRIANGLES, 0, mesh.length / 6);
  plate.drawImage(canvas, 0, 0);
  gl.deleteBuffer(buffer);
  gl.deleteProgram(program);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
}
export function goldTitle({ ctx, flare }: Stage) {
  const { pow, sin, PI } = Math;
  const plate = canvas(W, H),
    veil = canvas(W, H),
    b = plate.getContext("2d")!;
  renderYear(canvas(W, H), b);
  if (!b.getImageData(390, 275, 200, 320).data.some((n) => n)) {
    b.font = "bold 560px Arial";
    b.textAlign = "center";
    const grad = b.createLinearGradient(0, 230, 0, 680);
    ["#be7816", "#fff5cc", "#ffda70", "#ba641a", "#ffdf95"].forEach((k, i) => grad.addColorStop(i * 0.25, k));
    b.fillStyle = grad;
    b.fillText("2027", X, 650);
  }
  function title(text: string, y: number, size: number, spacing: number, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha);
    ctx.font = "600 " + size + "px -apple-system,BlinkMacSystemFont,Arial,sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff5d9";
    const widths = [...text].map((x) => ctx.measureText(x).width),
      w = widths.reduce((a, b) => a + b, 0) + spacing * (text.length - 1);
    let x = X - w / 2;
    ctx.shadowColor = "#000416";
    ctx.shadowBlur = 14;
    for (let i = 0; i < text.length; i++) {
      ctx.fillText(text[i], x + widths[i] / 2, y);
      x += widths[i] + spacing;
    }
    ctx.shadowBlur = 0;
    for (const s of [-1, 1]) {
      const a = X + s * (w / 2 + 42),
        g = ctx.createLinearGradient(a, y, a + s * 186, y);
      g.addColorStop(0, "#fff2b6");
      g.addColorStop(1, "#f2b94e00");
      ctx.fillStyle = g;
      ctx.fillRect(a, y - 1, s * 186, 2);
      ctx.beginPath();
      ctx.moveTo(a - 18, y);
      ctx.quadraticCurveTo(a, y - 2, a, y - 19);
      ctx.quadraticCurveTo(a + 2, y, a + 18, y);
      ctx.quadraticCurveTo(a, y + 2, a, y + 19);
      ctx.quadraticCurveTo(a - 2, y, a - 18, y);
      ctx.fill();
    }
    ctx.restore();
  }
  function solid(t: number, a: number) {
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.drawImage(plate, 0, 0);
    const s = ((t - 3.5) % 6.4) * 970 - 310;
    if (s > -200 && s < 2150) {
      const v = veil.getContext("2d")!;
      v.clearRect(0, 0, W, H);
      v.drawImage(plate, 0, 0);
      v.globalCompositeOperation = "source-in";
      const g = v.createLinearGradient(s - 280, 250, s + 140, 400);
      g.addColorStop(0, "#fffdd200");
      g.addColorStop(0.5, "#fffdd2c9");
      g.addColorStop(1, "#fffdd200");
      v.fillStyle = g;
      v.fillRect(0, 0, W, H);
      v.globalCompositeOperation = "source-over";
      ctx.drawImage(veil, 0, 0);
    }
    ctx.globalCompositeOperation = "lighter";
    [
      [468, 286],
      [797, 246],
      [1270, 626],
      [1583, 259],
      [337, 646],
    ].forEach(([x, y], i) => {
      const k = (t - 3.65 - i * 1.1) % 6.5;
      if (k >= 0 && k < 0.77) flare(x, y, 170, 1, a * pow(sin((k * PI) / 0.77), 2));
    });
    ctx.restore();
  }
  return (t: number) => {
    solid(t, ease(14.8, 16, t));
    if (t > 15) title("HAPPY NEW YEAR!", 147, 71, 17, ease(15, 16.35, t));
  };
}
