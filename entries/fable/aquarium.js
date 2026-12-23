// Aquarium: a reef tank at dusk-light. Four schooling species over rippled sand, kelp groves,
// rocks, bubble columns, caustics and soft shafts of light. Everything is procedural.

const STEP = 1000 / 60;
const TIER = { low: 0, medium: 1, high: 2 };

const COMMON = `
uniform float uTime;
uniform vec2 uRes;
float gh(vec2 p) { return 0.4 * sin(p.x * 0.21 + 1.3) * cos(p.y * 0.17 + 0.4) + 0.15 * sin(p.x * 0.53 + p.y * 0.31); }
float caus(vec2 p, float t) {
  vec2 q = p;
  q += 0.7 * vec2(sin(q.y * 0.9 + t * 0.5), cos(q.x * 0.8 - t * 0.4));
  q += 0.4 * vec2(sin(q.y * 2.1 - t * 0.6 + 1.3), cos(q.x * 1.9 + t * 0.5 + 2.1));
  float f = sin(q.x * 1.3 + t * 0.2) + sin(q.y * 1.5 - t * 0.25) + sin((q.x + q.y) * 0.9 + t * 0.15) + sin((q.x - q.y) * 1.1 - t * 0.1);
  float c = 1.0 - abs(sin(f * 1.4));
  float c2 = 1.0 - abs(sin(f * 0.9 + q.x * 0.8 + 1.0));
  return pow(c, 6.0) * 0.8 + pow(c2, 10.0) * 0.5;
}`;
const COMMONF = `${COMMON}
vec3 waterCol(float sy) {
  vec3 deep = vec3(0.010, 0.060, 0.130), mid = vec3(0.025, 0.215, 0.330), top = vec3(0.150, 0.520, 0.600);
  vec3 c = mix(deep, mid, smoothstep(0.0, 0.62, sy));
  return mix(c, top, smoothstep(0.55, 1.08, sy));
}
vec3 fogged(vec3 c, vec3 w) {
  float d = distance(w, cameraPosition);
  float f = 1.0 - exp(-max(d - 5.0, 0.0) * 0.05);
  c *= mix(vec3(0.50, 0.74, 0.90), vec3(1.0), smoothstep(0.0, 9.0, w.y));
  return mix(c, waterCol(gl_FragCoord.y / uRes.y), f);
}`;

const BG_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.999, 1.0); }';
const BG_FRAG = `${COMMONF}
varying vec2 vUv;
void main() {
  vec3 c = waterCol(vUv.y);
  float x = vUv.x * uRes.x / uRes.y;
  float sh = sin(x * 9.0 + uTime * 0.4 + sin(x * 3.0 - uTime * 0.23) * 2.0) * sin(x * 5.3 - uTime * 0.31);
  c += vec3(0.10, 0.20, 0.18) * smoothstep(0.80, 1.0, vUv.y) * (0.55 + 0.45 * sh);
  vec2 v = vUv - 0.5;
  c *= 1.0 - 0.35 * dot(v, v);
  gl_FragColor = vec4(c, 1.0);
}`;

const RAY_FRAG = `${COMMONF}
uniform float uSeed;
varying vec2 vUv;
void main() {
  vec2 p = vUv - vec2(0.5, 1.0);
  p.x *= uRes.x / uRes.y;
  vec2 o = vec2(0.22 + 0.08 * sin(uTime * 0.03 + uSeed), 0.45);
  vec2 d = p - o;
  float ang = atan(d.x, -d.y);
  float len = length(d);
  float r = (0.5 + 0.5 * sin(ang * 17.0 + uTime * 0.21 + uSeed)) * (0.5 + 0.5 * sin(ang * 29.0 - uTime * 0.16 + uSeed * 1.7));
  r += 0.55 * (0.5 + 0.5 * sin(ang * 6.0 + uTime * 0.09 + uSeed * 0.6));
  r += 0.25 * (0.5 + 0.5 * sin(ang * 47.0 + uTime * 0.27));
  r = r * r * 0.42;
  float fall = smoothstep(1.75, 0.35, len) * smoothstep(1.15, 0.15, abs(ang + 0.12));
  gl_FragColor = vec4(vec3(0.55, 0.92, 0.84) * r * fall * 0.34, 1.0);
}`;

const SAND_VERT = `${COMMON}
varying vec3 vW;
void main() {
  vec3 p = position;
  p.y = gh(p.xz);
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const SAND_FRAG = `${COMMONF}
varying vec3 vW;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float n = vnoise(vW.xz * 0.6) * 0.6 + vnoise(vW.xz * 2.3) * 0.4;
  float rip = 0.5 + 0.5 * sin(vW.x * 2.6 + sin(vW.z * 0.6 + n * 3.0) * 2.2 + n * 4.0);
  vec3 c = mix(vec3(0.60, 0.52, 0.36), vec3(0.88, 0.80, 0.58), n);
  c *= 0.62 + 0.26 * rip + 0.5 * gh(vW.xz);
  c += vec3(0.70, 0.78, 0.60) * caus(vW.xz * 0.6, uTime) * 0.55;
  c *= vec3(0.72, 0.93, 0.92);
  vec2 lp = vW.xz - vec2(3.0, -1.0);
  c *= 0.82 + 0.55 * exp(-dot(lp, lp) / 70.0);
  gl_FragColor = vec4(fogged(c, vW), 1.0);
}`;

const ROCK_VERT = `${COMMON}
attribute vec4 iP;
attribute vec4 iS;
varying vec3 vW;
varying vec3 vN;
varying float vT;
void main() {
  float c = cos(iP.w), s = sin(iP.w);
  vec3 p = position * iS.xyz;
  p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
  vec3 n = normal / iS.xyz;
  vN = normalize(vec3(n.x * c + n.z * s, n.y, n.z * c - n.x * s));
  vW = p + iP.xyz;
  vT = iS.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const ROCK_FRAG = `${COMMONF}
varying vec3 vW;
varying vec3 vN;
varying float vT;
void main() {
  vec3 n = normalize(vN);
  float up = n.y * 0.5 + 0.5;
  vec3 c;
  if (vT > 1.5) {
    float h = vT - 2.0;
    c = mix(mix(vec3(0.95, 0.30, 0.50), vec3(1.0, 0.55, 0.18), smoothstep(0.0, 0.5, h)), vec3(0.56, 0.40, 0.96), smoothstep(0.5, 1.0, h));
    c *= 1.3 * (0.62 + 0.62 * up) * (0.86 + 0.22 * sin(vW.x * 13.0) * sin(vW.y * 13.0) * sin(vW.z * 13.0));
    c *= vec3(1.55, 1.08, 0.86);
  } else {
    c = mix(vec3(0.20, 0.19, 0.22), vec3(0.36, 0.30, 0.30), vT);
    c = mix(c, vec3(0.16, 0.36, 0.24), smoothstep(0.62, 0.95, up) * 0.75);
    c *= 0.30 + 0.85 * up;
  }
  c += vec3(0.6, 0.7, 0.55) * caus(vW.xz * 0.6, uTime) * max(n.y, 0.0) * 0.45;
  c *= vec3(0.70, 0.92, 0.95);
  gl_FragColor = vec4(fogged(c, vW), 1.0);
}`;

const KELP_VERT = `${COMMON}
attribute vec4 iP;
attribute vec4 iQ;
varying vec3 vW;
varying vec3 vN;
varying vec3 vK;
void main() {
  float h = position.y;
  float H = iP.w;
  float wd = iQ.z * (1.0 - 0.8 * h * h) * (0.78 + 0.22 * sin(h * 21.0 + iQ.y));
  float a = iQ.x + h * 1.6;
  float ca = cos(a), sa = sin(a);
  vec3 p = vec3(position.x * wd * ca, h * H, position.x * wd * sa);
  float sw = sin(uTime * 0.6 + iQ.y + h * 2.5) * 0.32 + sin(uTime * 0.37 + iQ.y * 1.7 + h * 4.2) * 0.14;
  p.x += sw * h * h * H * 0.17;
  p.z += cos(uTime * 0.45 + iQ.y * 1.3 + h * 2.0) * h * h * H * 0.07;
  vN = vec3(-sa, 0.25, ca);
  vW = p + iP.xyz;
  vK = vec3(position.x, h, iQ.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const KELP_FRAG = `${COMMONF}
varying vec3 vW;
varying vec3 vN;
varying vec3 vK;
void main() {
  vec3 lo = mix(vec3(0.05, 0.24, 0.13), vec3(0.24, 0.10, 0.13), vK.z);
  vec3 hi = mix(vec3(0.42, 0.74, 0.24), vec3(0.90, 0.40, 0.32), vK.z);
  vec3 c = mix(lo, hi, smoothstep(0.0, 1.0, vK.y));
  c *= 0.72 + 0.28 * smoothstep(0.0, 0.16, abs(vK.x));
  vec3 n = normalize(vN);
  c *= 0.62 + 0.38 * abs(dot(n, normalize(vec3(0.3, 0.5, 0.8))));
  c += vec3(0.30, 0.40, 0.20) * caus(vW.xz * 0.6 + vW.y * 0.15, uTime) * 0.22 * vK.y;
  gl_FragColor = vec4(fogged(c, vW), 1.0);
}`;

const PT_VERT = `${COMMON}
uniform float uScale;
attribute vec4 aB;
attribute vec3 aC;
varying float vA;
varying float vKind;
void main() {
  float H = 11.5;
  float y = mod(uTime * aC.x + aB.z * H, H);
  float k = y / H;
  vec3 w = vec3(aB.x + sin(uTime * 1.1 + aB.z * 40.0 + y * 0.9) * aC.y * (0.3 + k),
                y + gh(aB.xy) * (1.0 - aC.z), aB.y + cos(uTime * 0.9 + aB.z * 31.0 + y * 0.7) * aC.y * (0.3 + k));
  vec4 mv = viewMatrix * vec4(w, 1.0);
  float d = -mv.z;
  gl_PointSize = max(aB.w * (0.55 + 0.45 * k) * uScale / d, 1.0);
  vA = smoothstep(0.0, 0.05, k) * smoothstep(1.0, 0.88, k) * exp(-max(d - 5.0, 0.0) * 0.035);
  vKind = aC.z;
  gl_Position = projectionMatrix * mv;
}`;
const PT_FRAG = `
varying float vA;
varying float vKind;
void main() {
  vec2 q = (gl_PointCoord - 0.5) * 2.0;
  float d = length(q);
  if (d > 1.0) discard;
  float a;
  vec3 c;
  if (vKind > 0.5) {
    a = (1.0 - d) * 0.32;
    c = vec3(0.75, 0.92, 0.90);
  } else {
    float rim = smoothstep(0.45, 0.95, d) * smoothstep(1.0, 0.9, d);
    float hl = smoothstep(0.42, 0.0, length(q - vec2(-0.35, -0.38)));
    a = 0.10 + rim * 0.55 + hl * 0.75;
    c = mix(vec3(0.55, 0.85, 0.90), vec3(1.0), hl * 0.8 + rim * 0.3);
  }
  gl_FragColor = vec4(c, a * vA);
}`;

const FISH_VERT = `${COMMON}
attribute float aPart;
attribute vec3 iPos;
attribute vec3 iDir;
attribute vec4 iData;
varying vec3 vL;
varying vec3 vW;
varying vec3 vN;
varying float vPart;
varying float vVar;
void main() {
  vec3 p = position;
  float tw = clamp((0.28 - p.x), 0.0, 1.0);
  float wv = sin(iData.y - (0.5 - p.x) * 4.6);
  p.z += wv * (0.012 + 0.21 * tw * tw) * iData.w;
  vL = position;
  vec3 f = normalize(iDir);
  vec3 s = normalize(cross(f, vec3(0.0, 1.0, 0.0)));
  vec3 u = cross(s, f);
  vec3 nl = normal;
  vN = f * nl.x + u * nl.y + s * nl.z;
  p *= iData.x;
  vW = iPos + f * p.x + u * p.y + s * p.z;
  vPart = aPart;
  vVar = iData.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const FISH_FRAG = `${COMMONF}
uniform vec3 uEye;
uniform vec3 uFin;
varying vec3 vL;
varying vec3 vW;
varying vec3 vN;
varying float vPart;
varying float vVar;
vec3 marks(vec3 l, float var) {
#if SP == 0
  vec3 c = mix(vec3(0.80, 0.86, 0.88), vec3(0.05, 0.22, 0.36), smoothstep(-0.02, 0.06, l.y));
  float st = smoothstep(0.024, 0.008, abs(l.y - 0.022)) * smoothstep(-0.40, -0.22, l.x);
  c = mix(c, vec3(0.20, 0.96, 1.0), st);
  float rd = smoothstep(-0.04, -0.22, l.x) * smoothstep(0.008, -0.02, l.y);
  c = mix(c, mix(vec3(1.0, 0.26, 0.14), vec3(1.0, 0.50, 0.10), var), rd * 0.92);
#elif SP == 1
  vec3 c = mix(vec3(0.96, 0.78, 0.40), vec3(0.98, 0.94, 0.82), smoothstep(0.12, -0.2, l.y));
  c = mix(c, vec3(0.72, 0.86, 0.92), var * 0.5);
  float b = smoothstep(0.036, 0.016, abs(l.x - 0.24)) + smoothstep(0.052, 0.024, abs(l.x + 0.0)) + smoothstep(0.046, 0.02, abs(l.x + 0.27));
  c = mix(c, vec3(0.07, 0.06, 0.12), clamp(b, 0.0, 1.0) * 0.9);
#elif SP == 2
  vec3 c = mix(vec3(0.96, 0.34, 0.24), vec3(0.86, 0.16, 0.42), var);
  vec2 g = l.xy * 8.5;
  g.x += floor(g.y) * 0.5;
  float sp = smoothstep(0.30, 0.20, length(fract(g) - 0.5));
  c = mix(c, vec3(1.0, 0.92, 0.78), sp * 0.85);
  c = mix(c, vec3(0.30, 0.05, 0.18), smoothstep(0.30, 0.5, l.x) * 0.6);
#else
  vec3 c = mix(vec3(1.0, 0.80, 0.14), vec3(1.0, 0.95, 0.62), smoothstep(0.0, -0.06, l.y));
  float s1 = smoothstep(0.011, 0.004, abs(l.y - 0.026)) + smoothstep(0.011, 0.004, abs(l.y + 0.006));
  c = mix(c, vec3(0.10, 0.32, 0.85), clamp(s1, 0.0, 1.0));
  c = mix(c, vec3(0.08, 0.22, 0.48), smoothstep(0.044, 0.064, l.y));
#endif
  return c;
}
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 c;
  if (vPart > 0.5) {
    c = mix(marks(vL, vVar), uFin, 0.78) * (0.96 + 0.04 * sin(vL.x * 70.0 - abs(vL.y) * 50.0));
  } else {
    c = marks(vL, vVar);
    float e = length(vL.xy - uEye.xy);
    c = mix(c, vec3(0.95, 0.9, 0.7), smoothstep(uEye.z * 1.5, uEye.z * 1.25, e));
    c = mix(c, vec3(0.02, 0.02, 0.04), smoothstep(uEye.z * 1.05, uEye.z * 0.85, e));
  }
  float up = n.y * 0.5 + 0.5;
  vec3 v = normalize(cameraPosition - vW);
  float light = 0.42 + 0.62 * up + 0.14 * max(dot(n, v), 0.0);
  vec3 hv = normalize(v + vec3(0.2, 0.9, 0.3));
  float spec = pow(max(dot(n, hv), 0.0), 22.0) * 0.28 * (1.0 - vPart);
  c = c * light + spec;
  c += vec3(0.55, 0.65, 0.5) * caus(vW.xz * 0.6 + vW.y * 0.2, uTime) * max(n.y, 0.0) * 0.4;
  gl_FragColor = vec4(fogged(c, vW), 1.0);
}`;

const SPECIES = [
  { n: [48, 84, 130], groups: 2, len: 0.95, H: 0.115, W: 0.056, e: 0.62, g: 0.75, ped: 0.026, tailL: 0.2, tailS: 0.13, fork: 0.55,
    dor: [0.36, 0.6, 0.075, 0.06], ven: [0.56, 0.76, 0.05, 0.04], eye: [0.36, 0.022, 0.02], fin: [0.72, 0.9, 0.95],
    vmin: 1.1, vmax: 2.1, R: 2.6, sep: 1.05, amax: 3.2, flex: 1.0, kc: 0.4, ka: 1.5 },
  { n: [5, 8, 11], groups: 1, len: 1.5, H: 0.3, W: 0.048, e: 0.75, g: 0.6, ped: 0.05, tailL: 0.2, tailS: 0.16, fork: 0.15,
    dor: [0.3, 0.86, 0.2, 0.22], ven: [0.4, 0.86, 0.22, 0.26], eye: [0.33, 0.05, 0.026], fin: [0.95, 0.84, 0.55],
    vmin: 0.35, vmax: 0.75, R: 5.5, sep: 2.6, amax: 0.8, flex: 0.45, kc: 0.22, ka: 0.8 },
  { n: [10, 16, 24], groups: 1, len: 1.25, H: 0.19, W: 0.1, e: 0.6, g: 0.65, ped: 0.06, tailL: 0.2, tailS: 0.17, fork: 0.05,
    dor: [0.25, 0.8, 0.09, 0.05], ven: [0.6, 0.85, 0.07, 0.04], eye: [0.33, 0.05, 0.028], fin: [1.0, 0.62, 0.3],
    vmin: 0.55, vmax: 1.2, R: 3.6, sep: 1.7, amax: 1.7, flex: 0.8, kc: 0.3, ka: 1.1 },
  { n: [12, 20, 28], groups: 1, len: 1.65, H: 0.075, W: 0.05, e: 0.55, g: 0.6, ped: 0.02, tailL: 0.22, tailS: 0.16, fork: 0.7,
    dor: [0.6, 0.8, 0.06, 0.08], ven: [0.65, 0.82, 0.05, 0.06], eye: [0.39, 0.012, 0.016], fin: [0.98, 0.82, 0.2],
    vmin: 0.9, vmax: 1.9, R: 3.6, sep: 1.5, amax: 2.2, flex: 0.7, kc: 0.3, ka: 1.4 },
];

function mulberry(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const groundH = (x, z) => 0.4 * Math.sin(x * 0.21 + 1.3) * Math.cos(z * 0.17 + 0.4) + 0.15 * Math.sin(x * 0.53 + z * 0.31);

function fishGeometry(THREE, o) {
  const pos = [], part = [], idx = [];
  const NS = 13, NR = 8;
  const shape = (s) => Math.pow(Math.max(Math.sin(Math.PI * Math.pow(s, o.e)), 0), o.g);
  const top = (s) => o.H * shape(s) + o.ped * s;
  for (let i = 0; i <= NS; i++) {
    const s = i / NS, x = 0.5 - s * 0.9;
    const ry = top(s), rz = o.W * Math.pow(shape(s), 0.8) + 0.008 * s;
    const cy = ry * 0.08 * Math.sin(Math.PI * s);
    for (let j = 0; j < NR; j++) {
      const a = (j / NR) * Math.PI * 2;
      pos.push(x, cy + Math.cos(a) * ry, Math.sin(a) * rz);
      part.push(0);
    }
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) {
    const a = i * NR + j, b = i * NR + ((j + 1) % NR), c = a + NR, d = b + NR;
    idx.push(a, c, b, b, c, d);
  }
  const tri = (p) => {
    const k = pos.length / 3;
    for (let i = 0; i < 9; i++) pos.push(p[i]);
    part.push(1, 1, 1);
    idx.push(k, k + 1, k + 2);
  };
  const xb = -0.39, L = o.tailL, S = o.tailS, mx = xb - L * (1 - o.fork);
  tri([xb, o.ped, 0, xb - L, S, 0, mx, 0, 0]);
  tri([xb, o.ped, 0, mx, 0, 0, xb, -o.ped, 0]);
  tri([xb, -o.ped, 0, mx, 0, 0, xb - L, -S, 0]);
  const fin = (f, sgn) => {
    const K = 6;
    for (let k = 0; k < K; k++) {
      const u0 = k / K, u1 = (k + 1) / K;
      const s0 = f[0] + (f[1] - f[0]) * u0, s1 = f[0] + (f[1] - f[0]) * u1;
      const x0 = 0.5 - s0 * 0.9, x1 = 0.5 - s1 * 0.9;
      const b0 = top(s0) * 0.85, b1 = top(s1) * 0.85;
      const h0 = f[2] * Math.pow(Math.sin(Math.PI * Math.pow(u0, 0.55)), 0.7);
      const h1 = f[2] * Math.pow(Math.max(Math.sin(Math.PI * Math.pow(u1, 0.55)), 0), 0.7);
      const t0x = x0 - f[3] * (0.4 + u0), t1x = x1 - f[3] * (0.4 + u1);
      tri([x0, sgn * b0, 0, x1, sgn * b1, 0, t0x, sgn * (b0 + h0), 0]);
      tri([x1, sgn * b1, 0, t1x, sgn * (b1 + h1), 0, t0x, sgn * (b0 + h0), 0]);
    }
  };
  fin(o.dor, 1);
  fin(o.ven, -1);
  const pw = o.W * 0.95;
  for (const sg of [1, -1]) tri([0.17, -o.H * 0.25, sg * pw, -0.02, -o.H * 0.25 - 0.07, sg * (pw + 0.09), 0.02, -o.H * 0.25 + 0.03, sg * (pw + 0.02)]);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(part), 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export default {
  id: 'aquarium',
  async create(canvas, ctx) {
    const { THREE, clock } = ctx;
    const tier = TIER[ctx.quality] ?? 1;
    const motion = ctx.reducedMotion ? 0.07 : 1;
    const seed = ctx.seed >>> 0;
    const stream = (k) => mulberry((seed ^ Math.imul(k, 0x9e3779b1)) >>> 0);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(ctx.pixelRatio);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 140);
    const U = { uTime: { value: 0 }, uRes: { value: new THREE.Vector2(960, 540) } };
    const garbage = [];
    const keep = (x) => { garbage.push(x); return x; };
    const mat = (vertexShader, fragmentShader, extra = {}, uniforms = {}) => keep(new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: { uTime: U.uTime, uRes: U.uRes, ...uniforms }, ...extra,
    }));
    const add = (obj, order = 0) => { obj.frustumCulled = false; obj.renderOrder = order; scene.add(obj); return obj; };
    const inst = (base, count) => {
      const g = new THREE.InstancedBufferGeometry().copy(base);
      base.dispose();
      g.instanceCount = count;
      return keep(g);
    };
    const iattr = (g, name, arr, size, dynamic) => {
      const a = new THREE.InstancedBufferAttribute(arr, size);
      if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };

    // Backdrop and light shafts.
    const quad = keep(new THREE.PlaneGeometry(2, 2));
    add(new THREE.Mesh(quad, mat(BG_VERT, BG_FRAG, { depthTest: false, depthWrite: false })), -10);
    const rr = stream(7);
    add(new THREE.Mesh(quad, mat(BG_VERT, RAY_FRAG, { depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending },
      { uSeed: { value: rr() * 6.283 } })), 20);

    // Sand.
    const sandGeo = keep(new THREE.PlaneGeometry(110, 80, tier ? 72 : 40, tier ? 52 : 30));
    sandGeo.rotateX(-Math.PI / 2);
    sandGeo.translate(0, 0, -16);
    add(new THREE.Mesh(sandGeo, mat(SAND_VERT, SAND_FRAG)));

    // Rocks (also the obstacles fish steer around).
    const obstacles = [];
    const r1 = stream(11);
    const rockN = 6 + Math.floor(r1() * 3);
    const rockBase = new THREE.IcosahedronGeometry(1, tier ? 3 : 2);
    {
      const p = rockBase.attributes.position, a = r1() * 6, b = r1() * 6, c = r1() * 6;
      const keys = [], sums = new Map();
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        keys.push(Math.round(x * 2e3) + ',' + Math.round(y * 2e3) + ',' + Math.round(z * 2e3));
        const d = 1 + 0.2 * Math.sin(x * 3.1 + a) * Math.sin(y * 2.7 + b) * Math.sin(z * 3.3 + c) + 0.09 * Math.sin(x * 7.3 + b) * Math.sin(z * 6.1 + a) + 0.05 * Math.sin(y * 11 + c + x * 5);
        p.setXYZ(i, x * d, y * d, z * d);
      }
      rockBase.computeVertexNormals();
      const nr = rockBase.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        const m = sums.get(keys[i]) || [0, 0, 0];
        m[0] += nr.getX(i); m[1] += nr.getY(i); m[2] += nr.getZ(i);
        sums.set(keys[i], m);
      }
      for (let i = 0; i < p.count; i++) {
        const m = sums.get(keys[i]), l = Math.hypot(m[0], m[1], m[2]) || 1;
        nr.setXYZ(i, m[0] / l, m[1] / l, m[2] / l);
      }
    }
    const coralN = [10, 16, 22][tier], blobN = rockN + coralN;
    const rockGeo = inst(rockBase, blobN);
    const rP = new Float32Array(blobN * 4), rS = new Float32Array(blobN * 4);
    for (let i = 0; i < rockN; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (3.5 + r1() * 11) + (r1() - 0.5) * 2, z = -8 + r1() * 10, r = 1.0 + r1() * 1.5;
      const y = groundH(x, z) + r * 0.18;
      rP.set([x, y, z, r1() * 6.283], i * 4);
      rS.set([r * (0.9 + r1() * 0.4), r * (0.6 + r1() * 0.25), r * (0.85 + r1() * 0.3), r1()], i * 4);
      obstacles.push({ x, y, z, r: r * 1.22, cyl: false, h: 0 });
    }
    for (let i = rockN; i < blobN; i++) {
      const k = Math.floor(r1() * rockN), a = r1() * 6.283, rr0 = rS[k * 4] * (0.85 + r1() * 0.5);
      const x = rP[k * 4] + Math.cos(a) * rr0, z = rP[k * 4 + 2] + Math.abs(Math.sin(a)) * rr0, s = 0.28 + r1() * 0.42;
      rP.set([x, groundH(x, z) + s * 0.5, z, r1() * 6.283], i * 4);
      rS.set([s, s * (1.0 + r1() * 1.1), s, 2 + r1()], i * 4);
    }
    iattr(rockGeo, 'iP', rP, 4);
    iattr(rockGeo, 'iS', rS, 4);
    add(new THREE.Mesh(rockGeo, mat(ROCK_VERT, ROCK_FRAG)));

    // Kelp groves.
    const r2 = stream(23);
    const clumps = 9 + Math.floor(r2() * 4);
    const per = [6, 10, 14][tier];
    const kelpN = clumps * per;
    const kelpGeo = inst(new THREE.PlaneGeometry(1, 1, 1, tier ? 14 : 9).translate(0, 0.5, 0), kelpN);
    const kP = new Float32Array(kelpN * 4), kQ = new Float32Array(kelpN * 4);
    for (let c = 0, k = 0; c < clumps; c++) {
      const side = c % 2 ? 1 : -1;
      const far = c > 1 && r2() < 0.5;
      const cx = c === 0 ? side * (1.5 + r2() * 2.2) : c === 1 ? side * (2 + r2() * 2.5) : far ? (r2() - 0.5) * 34 : side * (6 + r2() * 11);
      const cz = c === 0 ? -6.5 - r2() * 2 : c === 1 ? -11 - r2() * 3 : far ? -11 - r2() * 5 : -8 + r2() * 9;
      const tall = 3.2 + r2() * 4.6, hue = r2() < 0.28 ? 0.7 + r2() * 0.3 : r2() * 0.25;
      if (!far) obstacles.push({ x: cx, y: 0, z: cz, r: 1.0, cyl: true, h: tall * 0.85 });
      for (let j = 0; j < per; j++, k++) {
        const a = r2() * 6.283, d = Math.sqrt(r2()) * 1.1;
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        kP.set([x, groundH(x, z) - 0.05, z, tall * (0.45 + r2() * 0.6)], k * 4);
        kQ.set([r2() * 6.283, r2() * 6.283, 0.36 + r2() * 0.3, Math.min(1, Math.max(0, hue + (r2() - 0.5) * 0.15))], k * 4);
      }
    }
    iattr(kelpGeo, 'iP', kP, 4);
    iattr(kelpGeo, 'iQ', kQ, 4);
    add(new THREE.Mesh(kelpGeo, mat(KELP_VERT, KELP_FRAG, { side: THREE.DoubleSide })));

    // Bubbles and drifting motes.
    const r3 = stream(31);
    const colN = 3 + Math.floor(r3() * 2), perCol = [14, 22, 30][tier], moteN = [60, 140, 240][tier];
    const ptN = colN * perCol + moteN;
    const pB = new Float32Array(ptN * 4), pC = new Float32Array(ptN * 3);
    let pi = 0;
    for (let c = 0; c < colN; c++) {
      const sx = c === 0 ? (r3() - 0.5) * 5 : (r3() - 0.5) * 24, sz = -6 + r3() * 8;
      for (let j = 0; j < perCol; j++, pi++) {
        pB.set([sx + (r3() - 0.5) * 0.3, sz + (r3() - 0.5) * 0.3, r3(), 0.07 + r3() * 0.13], pi * 4);
        pC.set([0.75 + r3() * 0.5, 0.12 + r3() * 0.2, 0], pi * 3);
      }
    }
    for (let j = 0; j < moteN; j++, pi++) {
      pB.set([(r3() - 0.5) * 40, -14 + r3() * 24, r3(), 0.03 + r3() * 0.05], pi * 4);
      pC.set([0.02 + r3() * 0.04, 0.3 + r3() * 0.5, 1], pi * 3);
    }
    const ptGeo = keep(new THREE.BufferGeometry());
    ptGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ptN * 3), 3));
    ptGeo.setAttribute('aB', new THREE.BufferAttribute(pB, 4));
    ptGeo.setAttribute('aC', new THREE.BufferAttribute(pC, 3));
    const uScale = { value: 600 };
    add(new THREE.Points(ptGeo, mat(PT_VERT, PT_FRAG, { transparent: true, depthWrite: false }, { uScale })), 10);

    // Fish.
    const B = { x: 15, y0: 1.5, y1: 9.3, z0: -8, z1: 5.5 };
    const r4 = stream(41);
    const schools = SPECIES.map((sp, si) => {
      const n = sp.n[tier];
      const g = keep(fishGeometry(THREE, sp));
      g.instanceCount = n;
      const p = new Float32Array(n * 3), v = new Float32Array(n * 3), acc = new Float32Array(n * 3);
      const dir = new Float32Array(n * 3), data = new Float32Array(n * 4);
      const wp = [], wf = [];
      for (let k = 0; k < sp.groups * 3; k++) { wp.push(r4() * 6.283); wf.push(0.05 + r4() * 0.07); }
      for (let i = 0; i < n; i++) {
        const grp = i % sp.groups;
        const cx = Math.sin(wp[grp * 3]) * 8, cy = 3 + si * 1.3 + grp, cz = 0.5 + Math.sin(wp[grp * 3 + 2]) * 3;
        p.set([cx + (r4() - 0.5) * 9, cy + (r4() - 0.5) * 3, cz + (r4() - 0.5) * 6], i * 3);
        const a = wp[grp * 3 + 1];
        v.set([Math.cos(a) * sp.vmin, 0, Math.sin(a) * sp.vmin * 0.4], i * 3);
        data.set([sp.len * (0.82 + r4() * 0.36), r4() * 6.283, r4(), sp.flex], i * 4);
      }
      const aPos = iattr(g, 'iPos', p.slice(), 3, true);
      const aDir = iattr(g, 'iDir', dir, 3, true);
      const aData = iattr(g, 'iData', data, 4, true);
      const m = mat(FISH_VERT, FISH_FRAG, { side: THREE.DoubleSide, defines: { SP: si } },
        { uEye: { value: new THREE.Vector3(...sp.eye) }, uFin: { value: new THREE.Vector3(...sp.fin) } });
      add(new THREE.Mesh(g, m));
      return { sp, n, p, v, acc, data, aPos, aDir, aData, wp, wf, mid: 3.2 + si * 1.25, zc: [1.5, -4.5, -1.5, -3][si] };
    });

    let simT = 0;
    const simStep = (dt) => {
      simT += dt;
      for (const S of schools) {
        let x = 0, y = 0, z = 0;
        for (let i = 0; i < S.n; i++) { x += S.p[i * 3]; y += S.p[i * 3 + 1]; z += S.p[i * 3 + 2]; }
        S.cx = x / S.n; S.cy = y / S.n; S.cz = z / S.n;
      }
      for (const S of schools) {
        const { sp, n, p, v, acc } = S;
        const R2 = sp.R * sp.R, s2 = sp.sep * sp.sep;
        for (let i = 0; i < n; i++) {
          const i3 = i * 3, px = p[i3], py = p[i3 + 1], pz = p[i3 + 2];
          let cx = 0, cy = 0, cz = 0, ax = 0, ay = 0, az = 0, sx = 0, sy = 0, sz = 0, cnt = 0;
          for (let j = 0; j < n; j++) {
            if (j === i) continue;
            const j3 = j * 3, dx = p[j3] - px, dy = p[j3 + 1] - py, dz = p[j3 + 2] - pz;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > R2) continue;
            cnt++;
            cx += dx; cy += dy; cz += dz;
            ax += v[j3]; ay += v[j3 + 1]; az += v[j3 + 2];
            if (d2 < s2) {
              const w = (1 - d2 / s2) / (Math.sqrt(d2) + 0.02);
              sx -= dx * w; sy -= dy * w; sz -= dz * w;
            }
          }
          let fx = sx * 3.2, fy = sy * 3.2, fz = sz * 3.2;
          if (cnt) {
            const k = 1 / cnt;
            fx += cx * k * sp.kc + (ax * k - v[i3]) * sp.ka;
            fy += cy * k * sp.kc + (ay * k - v[i3 + 1]) * sp.ka;
            fz += cz * k * sp.kc + (az * k - v[i3 + 2]) * sp.ka;
          }
          // Each group follows a slow wandering point, which keeps schools touring the tank.
          const g = (i % sp.groups) * 3;
          const tx = Math.sin(simT * S.wf[g] + S.wp[g]) * B.x * 0.5;
          const ty = S.mid + Math.sin(simT * S.wf[g + 1] * 0.8 + S.wp[g + 1]) * 1.6;
          const tz = S.zc + Math.sin(simT * S.wf[g + 2] * 1.3 + S.wp[g + 2]) * 2.6;
          let dx = tx - px, dy = ty - py, dz = tz - pz;
          const dl = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
          const pull = Math.min(dl / 4, 1) * 0.55 * sp.amax / dl;
          fx += dx * pull; fy += dy * pull; fz += dz * pull;
          // Look a little ahead for walls and obstacles.
          const look = 0.9;
          const qx = px + v[i3] * look, qy = py + v[i3 + 1] * look, qz = pz + v[i3 + 2] * look;
          const wk = sp.amax * 2.2, m = 2.2;
          if (qx > B.x - m) fx -= wk * (qx - B.x + m) / m; else if (qx < -B.x + m) fx += wk * (-B.x + m - qx) / m;
          const flo = B.y0 + groundH(px, pz);
          if (qy > B.y1 - m) fy -= wk * (qy - B.y1 + m) / m; else if (qy < flo + 1) fy += wk * (flo + 1 - qy);
          if (qz > B.z1 - m) fz -= wk * (qz - B.z1 + m) / m; else if (qz < B.z0 + m) fz += wk * (B.z0 + m - qz) / m;
          for (let o = 0; o < obstacles.length; o++) {
            const ob = obstacles[o];
            if (ob.cyl && qy > ob.h) continue;
            dx = qx - ob.x; dz = qz - ob.z; dy = ob.cyl ? 0 : qy - ob.y;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4, range = ob.r + 1.6;
            if (d < range) {
              const k = ((range - d) / 1.6) * (ob.cyl ? 0.8 : 2.6) * sp.amax / d;
              fx += dx * k; fy += dy * k + (ob.cyl ? 0 : k * 0.4 * d); fz += dz * k;
            }
          }
          for (let o = 0; o < schools.length; o++) {
            const T = schools[o];
            if (T === S) continue;
            dx = px - T.cx; dy = py - T.cy; dz = pz - T.cz;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
            if (d < 5.5) { const k = ((5.5 - d) / 5.5) * 0.45 * sp.amax / d; fx += dx * k; fy += dy * k * 0.6; fz += dz * k; }
          }
          const ph = S.data[i * 4 + 2] * 6.283, wa = sp.amax * 0.3;
          fx += wa * Math.sin(simT * 0.8 + ph * 3.0); fz += wa * Math.cos(simT * 0.6 + ph * 5.0); fy += wa * 0.4 * Math.sin(simT * 0.9 + ph * 7.0);
          fy -= v[i3 + 1] * 1.2;
          const fl = Math.sqrt(fx * fx + fy * fy + fz * fz);
          const lim = sp.amax * 2.6;
          if (fl > lim) { const k = lim / fl; fx *= k; fy *= k; fz *= k; }
          acc[i3] = fx; acc[i3 + 1] = fy; acc[i3 + 2] = fz;
        }
        for (let i = 0; i < n; i++) {
          const i3 = i * 3;
          let vx = v[i3] + acc[i3] * dt, vy = v[i3 + 1] + acc[i3 + 1] * dt, vz = v[i3 + 2] + acc[i3 + 2] * dt;
          const hs = Math.sqrt(vx * vx + vz * vz) + 1e-5;
          if (Math.abs(vy) > hs * 0.45) vy = Math.sign(vy) * hs * 0.45;
          const s = Math.sqrt(vx * vx + vy * vy + vz * vz) + 1e-5;
          const want = s < sp.vmin ? sp.vmin : s > sp.vmax ? sp.vmax : s;
          const k = 1 + (want / s - 1) * Math.min(1, dt * 4);
          vx *= k; vy *= k; vz *= k;
          v[i3] = vx; v[i3 + 1] = vy; v[i3 + 2] = vz;
          p[i3] += vx * dt; p[i3 + 1] += vy * dt; p[i3 + 2] += vz * dt;
          for (let o = 0; o < obstacles.length; o++) {
            const ob = obstacles[o];
            if (ob.cyl) continue;
            const dx = p[i3] - ob.x, dy = p[i3 + 1] - ob.y, dz = p[i3 + 2] - ob.z;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz), rr2 = ob.r * 0.95;
            if (d < rr2 && d > 1e-4) { const q = rr2 / d; p[i3] = ob.x + dx * q; p[i3 + 1] = ob.y + dy * q; p[i3 + 2] = ob.z + dz * q; }
          }
          const flo = groundH(p[i3], p[i3 + 2]) + 0.6;
          if (p[i3 + 1] < flo) p[i3 + 1] = flo;
          S.data[i * 4 + 1] += dt * (3.0 + 5.5 * s / S.data[i * 4]);
        }
      }
    };
    for (let i = 0; i < 360; i++) simStep(1 / 60);
    const simBase = simT;

    const upload = (ext) => {
      for (const S of schools) {
        const { n, p, v } = S, P = S.aPos.array, D = S.aDir.array;
        for (let i = 0; i < n * 3; i++) { P[i] = p[i] + v[i] * ext; D[i] = v[i]; }
        S.aPos.needsUpdate = true;
        S.aDir.needsUpdate = true;
        S.aData.needsUpdate = true;
      }
    };

    const look = new THREE.Vector3();
    let camZ = 17, lift = 0;
    const draw = (t, ext) => {
      U.uTime.value = t;
      camera.position.set(Math.sin(t * 0.045) * 1.7, 4.6 - lift * 0.5 + Math.sin(t * 0.033 + 1.0) * 0.55, camZ + Math.cos(t * 0.039) * 0.9);
      look.set(Math.sin(t * 0.028 + 2.0) * 0.9, 4.3 + lift + Math.sin(t * 0.024) * 0.3, -2);
      camera.lookAt(look);
      upload(ext);
      renderer.render(scene, camera);
    };

    await renderer.compileAsync(scene, camera);

    let handle = 0, t0 = -1, steps = 0, lastT = simBase, lastExt = 0;
    const dt = motion / 60;
    const frame = (now) => {
      if (t0 < 0) t0 = now;
      let q = (now - t0) / STEP;
      let target = Math.round(q);
      if (target - steps > 5) { t0 += (target - steps - 5) * STEP; q = (now - t0) / STEP; target = steps + 5; }
      for (; steps < target; steps++) simStep(dt);
      const frac = Math.round((q - target) * 8) / 8;
      lastExt = frac * dt;
      lastT = simBase + (steps + frac) * dt;
      draw(lastT, lastExt);
      handle = clock.requestFrame(frame);
    };

    return {
      start() { if (!handle) handle = clock.requestFrame(frame); },
      stop() { clock.cancelFrame(handle); handle = 0; },
      resize(w, h) {
        renderer.setSize(w, h, false);
        const aspect = w / Math.max(h, 1);
        camera.aspect = aspect;
        camera.fov = aspect < 1 ? 58 : 45;
        camZ = aspect < 1 ? 15 : 17;
        lift = aspect < 1 ? 1.5 : 0;
        camera.updateProjectionMatrix();
        const th = Math.tan((camera.fov * Math.PI) / 360);
        B.x = Math.min(19, Math.max(4.6, th * (camZ + 2) * aspect * 1.3));
        renderer.getDrawingBufferSize(U.uRes.value);
        uScale.value = (U.uRes.value.y * 0.5) / th;
        draw(lastT, lastExt);
      },
      stats() {
        return { tier: ctx.quality, fish: schools.map((s) => s.n), kelp: kelpN, rocks: rockN, corals: coralN, points: ptN };
      },
      dispose() {
        for (const x of garbage) x.dispose();
        garbage.length = 0;
        scene.clear();
        renderer.dispose();
      },
    };
  },
};
