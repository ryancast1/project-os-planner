// Draw just the bottom 88 rows of Queensboro at source resolution, even on a 4K TV.
const vertex = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(p, 0., 1.);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D photo;
uniform sampler2D noiseMap;
uniform float time;
out vec4 color;

vec3 reflection(vec2 p) {
  // Fold the last few pixels back into the river instead of stretching the edge.
  p.y = 940.5 - abs(p.y - 940.5);
  return texture(photo, p / vec2(1672., 941.)).rgb;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, 941. - gl_FragCoord.y);
  // Leave the stone pier and distant waterline completely still.
  float pier = smoothstep(90., 111., abs(p.x - 1501.));
  float depth = p.y - mix(873., 853., pier);
  float strength = smoothstep(0., 10., depth) * (0.56 + 0.44 * smoothstep(0., 78., depth));

  // A broad rolling current carries the reflected columns. Shorter waves
  // split them into horizontal streaks that travel across the surface.
  vec2 current = texture(noiseMap, (p / vec2(87., 15.) + time * vec2(-0.43, 0.73)) / 128.).rg - 0.5;
  vec2 wave = p + current * vec2(6., 1.);
  vec2 swell = texture(noiseMap, (wave / vec2(35., 5.) + time * vec2(-0.73, 1.2)) / 128.).rg - 0.5;
  vec2 chop = texture(noiseMap, (wave / vec2(14., 2.) + time * vec2(1.5, -2.1)) / 128.).rg - 0.5;
  vec2 offset = current * vec2(7., 1.2) + swell * vec2(20., 5.3) + chop * vec2(9., 2.3);
  vec2 source = p + strength * offset;
  vec3 light = reflection(source);

  // Crests catch adjacent ribbons of gold or blue light, then fall into shadow.
  float slope = swell.y + 0.75 * chop.x;
  float crest = smoothstep(0.2, 0.58, slope);
  vec3 highlight = reflection(source + vec2(32. * chop.y, 4.));
  light *= 1. + strength * (0.42 * slope + 0.17 * chop.y - 0.035);
  light += strength * crest * (highlight * 0.42 + vec3(0.015, 0.024, 0.035));
  color = vec4(light, 1.);
}`;

export function animateRiver(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  const gl = canvas.getContext("webgl2", {
    antialias: false, depth: false, failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return;
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind);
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
    gl.deleteProgram(program);
    return;
  }
  gl.useProgram(program);

  const photo = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, photo);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);

  const noise = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, noise);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const samples = new Uint8Array(128 * 128 * 2);
  crypto.getRandomValues(samples);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 128, 128, 0, gl.RG, gl.UNSIGNED_BYTE, samples);
  gl.uniform1i(gl.getUniformLocation(program, "noiseMap"), 1);
  const time = gl.getUniformLocation(program, "time");
  const start = performance.now();
  const timer = window.setInterval(() => {
    gl.uniform1f(time, (performance.now() - start) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }, 1000 / 24);

  return () => {
    window.clearInterval(timer);
    gl.deleteTexture(noise);
    gl.deleteTexture(photo);
    gl.useProgram(null);
    gl.deleteProgram(program);
  };
}
