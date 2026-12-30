// 3D vector helpers. A vector is just [x, y, z].
// A 3x3 matrix is a flat array of 9 numbers, row by row:
// [m00, m01, m02, m10, m11, m12, m20, m21, m22]

export const add   = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub   = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot   = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export const length = (a) => Math.hypot(a[0], a[1], a[2]);

export function normalize(a) {
  const len = length(a);
  return len === 0 ? [0, 0, 0] : [a[0] / len, a[1] / len, a[2] / len];
}

// Multiply a 3x3 matrix by a vector
export function mulMatVec(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

// Rotation matrices around the x and z axes (angle in radians)
export function rotX(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [1, 0, 0,  0, c, -s,  0, s, c];
}

export function rotZ(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, -s, 0,  s, c, 0,  0, 0, 1];
}

// Multiply two 3x3 matrices: result = a * b
export function mulMat(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      r[i * 3 + j] =
        a[i * 3]     * b[j] +
        a[i * 3 + 1] * b[3 + j] +
        a[i * 3 + 2] * b[6 + j];
    }
  }
  return r;
}

// ---- Camera ----

export function createCamera() {
  return {
    target: [0, 0, 0],
    yaw: 0,
    pitch: Math.PI / 2,
    distance: 5,
    fov: 1.0,
    ortho: false,
  };
}

export function viewMatrix(cam) {
  const spin = rotZ(-cam.yaw);
  const tilt = rotX(cam.pitch - Math.PI / 2);
  return mulMat(tilt, spin);
}

export function project(cam, point, width, height) {
  const m = viewMatrix(cam);
  const p = mulMatVec(m, sub(point, cam.target));
  const depth = p[2] + cam.distance;

  let scale;
  if (cam.ortho) {
    scale = (height / 2) / (cam.distance * Math.tan(cam.fov / 2));
  } else {
    if (depth <= 0.001) return null;
    const focal = (height / 2) / Math.tan(cam.fov / 2);
    scale = focal / depth;
  }

  return {
    x: width / 2 + p[0] * scale,
    y: height / 2 - p[1] * scale,
    depth,
    scale,
  };
}

// Inverse of project: screen pixel -> point where the ray hits the plane z = planeZ.
// Returns [x, y, z] or null if the ray misses (e.g. looking parallel to the plane).
export function unproject(cam, sx, sy, width, height, planeZ = 0) {
  const m = viewMatrix(cam);
  // The view matrix is a rotation, so its inverse is its transpose
  const mt = [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

  const focal = (height / 2) / Math.tan(cam.fov / 2);
  let origin, dir;

  if (cam.ortho) {
    const scale = (height / 2) / (cam.distance * Math.tan(cam.fov / 2));
    origin = [(sx - width / 2) / scale, -(sy - height / 2) / scale, -cam.distance];
    dir = [0, 0, 1];
  } else {
    origin = [0, 0, -cam.distance];
    dir = [(sx - width / 2) / focal, -(sy - height / 2) / focal, 1];
  }

  // Rotate the ray from camera space back into world space
  const o = add(mulMatVec(mt, origin), cam.target);
  const d = mulMatVec(mt, dir);

  if (Math.abs(d[2]) < 1e-9) return null;
  const t = (planeZ - o[2]) / d[2];
  if (t < 0) return null;
  return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
}