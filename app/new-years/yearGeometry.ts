// Coordinates are in digit heights, with the origin at the top left.
// Each numeral is a ribbon. Matching samples on its two rails give us
// a continuous face, including the hole in the zero.
type Point = [number, number];
type Rails = [Point[], Point[]];

function curve(start: Point, a: Point, b: Point, end: Point): Point[] {
  return Array.from({ length: 24 }, (_, i) => {
    const t = i / 24, s = 1 - t;
    const axis = (k: number) => s ** 3 * start[k] + 3 * s * s * t * a[k] +
      3 * s * t * t * b[k] + t ** 3 * end[k];
    return [axis(0), axis(1)];
  });
}

const corner: Point = [.711, 1];
const elbow: Point = [.441, .206];
const two: Rails = [
  [
    ...curve([0, .297], [.018, .106], [.156, 0], [.36, 0]),
    ...curve([.36, 0], [.58, 0], [.707, .116], [.707, .29]),
    ...curve([.707, .29], [.707, .413], [.645, .5], [.529, .597]),
    [.277, .804], [.711, .804], corner,
  ],
  [
    ...curve([.214, .329], [.221, .245], [.271, .192], [.355, .192]),
    ...curve([.355, .192], [.434, .192], [.479, .236], [.479, .307]),
    ...curve([.479, .307], [.479, .373], [.439, .421], [.367, .484]),
    [.008, .799], [.008, 1], corner,
  ],
];

const seven: Rails = [
  [[0, 0], [.7, 0], [.7, .172], [.309, 1]],
  [[0, .206], elbow, elbow, [.066, 1]],
];

function oval(rx: number, ry: number): Point[] {
  const round = (v: number) => Math.sign(v) * Math.abs(v) ** .83;
  return Array.from({ length: 120 }, (_, i) => {
    const angle = i * Math.PI / 60;
    return [.392 + rx * round(Math.cos(angle)), .5 + ry * round(Math.sin(angle))];
  });
}

const zero: Rails = [oval(.392, .512), oval(.161, .315)];

// Cross-section from the back of the extrusion to the polished face.
// The narrow V cut just inside the bevel catches a second highlight.
const profile = [
  [.021, -.18], [0, -.159], [0, -.025], [.004, -.015],
  [.031, .011], [.036, .013], [.041, .007], [.046, .012],
] as const;

export function yearGeometry() {
  const vertices: number[] = [];
  function digit([left, right]: Rails, center: number, width: number, closed = false) {
    const face: Point[][] = [];
    const vertex = (p: Point, z: number, normal: number[]) => {
      vertices.push(center + p[0] - width / 2, p[1] - .5, z, ...normal);
    };
    function wall(contour: Point[]) {
      const n = contour.length;
      const normals = contour.map(([x, y], i) => {
        const [x1, y1] = contour[(i + 1) % n];
        const length = Math.hypot(x1 - x, y1 - y);
        return [(y1 - y) / length, (x - x1) / length];
      });
      // Intersect the two offset edges so square corners stay watertight.
      const corners = normals.map(([x, y], i) => {
        const [u, v] = normals[(i + n - 1) % n];
        const k = 1 + x * u + y * v;
        return [(x + u) / k, (y + v) / k];
      });
      const rings = profile.map(([inset]) => contour.map(([x, y], i): Point =>
        [x - inset * corners[i][0], y - inset * corners[i][1]]));
      for (let j = 1; j < profile.length; j++) {
        const dz = profile[j][1] - profile[j - 1][1];
        const dr = profile[j][0] - profile[j - 1][0];
        const length = Math.hypot(dz, dr);
        for (let i = 0; i < n; i++) {
          const next = (i + 1) % n;
          const emit = (k: number, ring: number) => {
            const [x, y] = Math.hypot(...corners[k]) < 1.02 ? corners[k] : normals[i];
            vertex(rings[ring][k], profile[ring][1], [x * dz / length, y * dz / length, dr / length]);
          };
          emit(i, j - 1); emit(next, j - 1); emit(i, j);
          emit(i, j); emit(next, j - 1); emit(next, j);
        }
      }
      return rings[rings.length - 1];
    }
    if (closed) {
      face.push(wall(left), wall([...right].reverse()).reverse());
    } else {
      // The two rails can share a corner or repeat one at a sharp bend.
      const path = [...new Set([...left, ...right.slice().reverse()])];
      const front = wall(path);
      for (const rail of [left, right]) face.push(rail.map(p => front[path.indexOf(p)]));
    }
    const cap = (side: number, i: number) => vertex(face[side][i], .012, [0, 0, 1]);
    for (let i = 0; i < left.length - (closed ? 0 : 1); i++) {
      const next = (i + 1) % left.length;
      cap(0, i); cap(0, next); cap(1, next);
      cap(0, i); cap(1, next); cap(1, i);
    }
  }
  digit(two, -1.186, .711);
  digit(zero, -.386, .784, true);
  digit(two, .417, .711);
  digit(seven, 1.192, .7);
  return new Float32Array(vertices);
}
