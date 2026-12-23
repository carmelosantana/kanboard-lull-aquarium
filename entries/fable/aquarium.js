// Aquarium: a basalt-column reef tank for Lull.
// Six procedural fish species school with boids steering around hexagonal basalt columns and boulders,
// under animated caustics, slanted light shafts, bubbles, kelp and seagrass on a rippled sand floor.
// Everything derives from ctx.seed and ctx.clock; the simulation runs on a fixed 60 Hz step.

const TAU = Math.PI * 2;
const TANK = { X: 11, Z0: -7, Z1: 3.2, YS: 7.6, TOP: 6.7 };
const MAX_OBS = 28;

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashSeed(seed, name) {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13;
  return h >>> 0;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------------------------------------- GLSL

const COMMON = /* glsl */ `
uniform float uTime;
uniform vec2 uRes;
uniform sampler2D uCaus;
const vec3 LDIR = vec3(0.3162, 0.9035, 0.2890);
const float YS = 7.6;
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 bgCol(vec2 s) {
  vec3 c = mix(vec3(0.012, 0.085, 0.175), vec3(0.03, 0.28, 0.43), smoothstep(0.0, 0.55, s.y));
  c = mix(c, vec3(0.20, 0.62, 0.70), smoothstep(0.42, 1.08, s.y));
  vec2 d = (s - vec2(0.64, 1.10)) * vec2(uRes.x / uRes.y * 0.75, 1.0);
  return c + vec3(0.40, 0.38, 0.26) * exp(-3.2 * dot(d, d));
}
vec2 causUv(vec3 wp) { return (wp.xz - LDIR.xz * ((wp.y - YS) / LDIR.y)) * 0.092; }
float caustic(vec3 wp) { return texture2D(uCaus, causUv(wp)).r; }
float depthLight(float y) { return 0.62 + 0.38 * smoothstep(-0.5, YS, y); }
float fogAmt(vec3 wp) { return 1.0 - exp(-max(distance(wp, cameraPosition) - 3.0, 0.0) * 0.040); }
vec3 finish(vec3 c) {
  vec2 q = gl_FragCoord.xy / uRes - 0.5;
  c *= 1.0 - 0.42 * dot(q, q);
  return c + (hash21(gl_FragCoord.xy) - 0.5) / 160.0;
}
vec3 fogged(vec3 c, vec3 wp) { return finish(mix(c, bgCol(gl_FragCoord.xy / uRes), fogAmt(wp))); }
`;

const CAUS_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
// Tileable caustic net: two drifting cellular layers whose ridges brighten where cells meet.
const CAUS_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
vec2 h2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
vec2 cells(vec2 uv, float n, float t) {
  vec2 p = uv * n, ip = floor(p), fp = fract(p);
  float d = 8.0, d2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 o = h2(mod(ip + g, n));
    o = 0.5 + 0.40 * sin(t * (0.6 + o.y * 0.6) + 6.2831 * o);
    vec2 r = g + o - fp;
    float q = dot(r, r);
    if (q < d) { d2 = d; d = q; } else if (q < d2) { d2 = q; }
  }
  return sqrt(vec2(d, d2));
}
float net(vec2 f, float w) { float e = 1.0 - smoothstep(0.0, w, f.y - f.x); return e * e * e; }
void main() {
  float t = uTime;
  vec2 uv = vUv;
  uv += 0.030 * vec2(sin(6.2831 * (uv.y * 2.0 + t * 0.031)), cos(6.2831 * (uv.x * 2.0 - t * 0.027)));
  uv += 0.012 * vec2(cos(6.2831 * (uv.y * 5.0 - t * 0.05)), sin(6.2831 * (uv.x * 4.0 + t * 0.043)));
  vec2 a = cells(uv, 7.0, t * 0.50);
  vec2 b = cells(uv + vec2(0.37, 0.11), 11.0, t * 0.62 + 2.0);
  float c = net(a, 0.42) * 0.62 + net(b, 0.46) * 0.34 + pow(clamp(a.x * 1.2, 0.0, 1.0), 3.0) * 0.30;
  c *= 0.70 + 0.9 * a.x * b.x * 2.0;
  gl_FragColor = vec4(vec3(clamp(c, 0.0, 1.0)), 1.0);
}
`;

const BG_VERT = /* glsl */ `void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }`;
const BG_FRAG = COMMON + /* glsl */ `
void main() {
  vec2 s = gl_FragCoord.xy / uRes;
  vec3 c = bgCol(s);
  // faint far shafts painted into the backdrop
  float x = s.x * 9.0 + (1.0 - s.y) * 2.6;
  float sh = pow(0.5 + 0.5 * sin(x + sin(x * 0.37 + uTime * 0.05) * 1.7), 3.0) * (0.6 + 0.4 * sin(x * 2.3 - uTime * 0.04));
  c += vec3(0.13, 0.20, 0.16) * sh * smoothstep(0.2, 1.0, s.y);
  gl_FragColor = vec4(finish(c), 1.0);
}
`;

const WORLD_VERT = /* glsl */ `
varying vec3 vWp;
void main() { vWp = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }
`;

const SAND_VERT = /* glsl */ `
varying vec3 vWp; varying vec3 vN;
void main() { vWp = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }
`;
const SAND_FRAG = COMMON + /* glsl */ `
varying vec3 vWp; varying vec3 vN;
uniform vec3 uObs[${MAX_OBS}];
void main() {
  vec3 N = normalize(vN);
  float dist = distance(vWp, cameraPosition);
  float near = 1.0 - smoothstep(10.0, 26.0, dist);
  float n1 = vnoise(vWp.xz * 0.35);
  float n2 = vnoise(vWp.xz * 2.3 + 7.0);
  vec3 base = mix(vec3(0.70, 0.62, 0.47), vec3(0.90, 0.83, 0.66), n1 * 0.65 + n2 * 0.35);
  float rp = sin((vWp.x * 0.7 + vWp.z * 2.1 + n1 * 5.0) * 2.1);
  base *= 1.0 + 0.075 * rp * near;
  base *= 0.94 + 0.12 * vnoise(vWp.xz * 11.0) * near;
  vec2 cu = causUv(vWp);
  vec3 c = vec3(texture2D(uCaus, cu + 0.004).r, texture2D(uCaus, cu).r, texture2D(uCaus, cu - 0.004).r);
  float ao = 1.0;
  for (int i = 0; i < ${MAX_OBS}; i++) {
    vec3 o = uObs[i];
    float d = distance(vWp.xz + LDIR.xz * 0.25, o.xy);
    ao *= mix(0.42, 1.0, smoothstep(o.z * 0.85, o.z * 1.9 + 0.35, d));
  }
  float diff = 0.55 + 0.45 * max(dot(N, LDIR), 0.0);
  vec3 light = vec3(0.50, 0.60, 0.66) * (0.6 + 0.4 * ao) + vec3(1.0, 0.95, 0.80) * diff * ao * (0.34 + 1.05 * c);
  gl_FragColor = vec4(fogged(base * light * depthLight(vWp.y) * vec3(0.80, 0.97, 1.0), vWp), 1.0);
}
`;

const SURF_FRAG = COMMON + /* glsl */ `
varying vec3 vWp;
void main() {
  float c = texture2D(uCaus, vWp.xz * 0.045 + vec2(uTime * 0.004, 0.0)).r;
  float c2 = texture2D(uCaus, vWp.xz * 0.11 - vec2(0.0, uTime * 0.006)).r;
  vec3 col = mix(vec3(0.16, 0.52, 0.62), vec3(0.80, 0.98, 0.93), clamp(c * 0.9 + c2 * 0.4, 0.0, 1.0));
  float f = 1.0 - exp(-max(distance(vWp, cameraPosition) - 3.0, 0.0) * 0.055);
  gl_FragColor = vec4(finish(mix(col, bgCol(gl_FragCoord.xy / uRes), f)), 1.0);
}
`;

const ROCK_VERT = /* glsl */ `
attribute vec4 iA; attribute vec4 iB;
varying vec3 vWp; varying vec3 vLp; varying float vSeed; varying float vBase; varying vec3 vN;
void main() {
  vN = vec3(0.0, 1.0, 0.0);
#ifdef BOULDER
  vec3 p = position * iB.xyz;
  float c = cos(iA.w), s = sin(iA.w);
  p = vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  vec3 n = normal / iB.xyz;
  vN = vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z);
  vec3 wp = p + iA.xyz;
  vBase = iA.y - iB.y * 0.35;
#else
  vec3 wp = vec3(position.x * iA.w, position.y * iB.x, position.z * iA.w) + iA.xyz;
  vBase = iA.y + 0.5;
#endif
  vWp = wp; vLp = position; vSeed = iB.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;
const ROCK_FRAG = COMMON + /* glsl */ `
varying vec3 vWp; varying vec3 vLp; varying float vSeed; varying float vBase; varying vec3 vN;
void main() {
#ifdef BOULDER
  vec3 N = normalize(normalize(vN) + 0.45 * (vec3(vnoise(vWp.yz * 4.0), vnoise(vWp.xz * 4.0 + 3.0), vnoise(vWp.xy * 4.0 + 7.0)) - 0.5));
#else
  vec3 N = normalize(cross(dFdx(vWp), dFdy(vWp)));
#endif
  float up = N.y;
#ifdef BOULDER
  float n = vnoise(vWp.xz * 2.2 + vWp.y * 1.7) * 0.6 + vnoise(vWp.xy * 6.0) * 0.4;
#else
  float ang = atan(vLp.z, vLp.x);
  float n = vnoise(vec2(ang * 5.0 + vSeed * 40.0, vWp.y * 0.55)) * 0.7 + vnoise(vWp.xy * 5.0 + vWp.z * 3.0) * 0.3;
#endif
  vec3 base = mix(vec3(0.21, 0.24, 0.285), vec3(0.44, 0.46, 0.47), n) * (0.84 + 0.32 * vSeed);
#ifndef BOULDER
  float edge = 1.0 - abs(fract(ang / 1.0472) - 0.5) * 2.0;
  base += 0.07 * smoothstep(0.86, 1.0, edge) * step(up, 0.5);
  float jy = fract((vWp.y - vBase) * 0.62 + vSeed * 7.0);
  base *= 1.0 - 0.40 * smoothstep(0.035, 0.0, abs(jy - 0.5)) * step(up, 0.5);
#endif
  float moss = smoothstep(0.25, 0.9, up) * (0.45 + 0.55 * vnoise(vWp.xz * 3.1 + 3.0));
  moss += smoothstep(0.4, 0.75, vnoise(vWp.xy * 0.9 + vWp.z * 0.7 + vSeed * 9.0)) * 0.35;
  base = mix(base, vec3(0.16, 0.34, 0.22) + 0.10 * n, clamp(moss, 0.0, 0.7));
#ifdef BOULDER
  base = mix(base * 1.5 + 0.06, vec3(0.30, 0.47, 0.30), clamp(moss, 0.0, 0.45));
#endif
  float sed = 1.0 - smoothstep(0.0, 0.55, vWp.y - vBase + (n - 0.5) * 0.3);
  base = mix(base, vec3(0.62, 0.56, 0.44), sed * 0.75);
  float diff = max(dot(N, LDIR), 0.0);
  float c = caustic(vWp);
  vec3 light = vec3(0.36, 0.50, 0.58) * (0.72 + 0.28 * up) + vec3(1.0, 0.95, 0.82) * diff * (0.55 + 1.1 * c);
  light += 0.20 * max(dot(N, normalize(cameraPosition - vWp)), 0.0);
  light *= 0.62 + 0.38 * smoothstep(0.0, 1.4, vWp.y - vBase);
  gl_FragColor = vec4(fogged(base * light * depthLight(vWp.y) * vec3(0.80, 0.97, 1.0), vWp), 1.0);
}
`;

const PLANT_VERT = /* glsl */ `
attribute vec3 iRoot; attribute vec4 iDim; attribute vec3 iLook;
uniform float uTime;
varying vec3 vWp; varying vec3 vN; varying vec3 vP;
void main() {
  float t = position.y, side = position.x, h = iDim.x;
  float ph = iDim.z;
  float sway = sin(uTime * 0.62 + ph + t * 2.4) * 0.55 + sin(uTime * 0.37 + ph * 1.7 + t * 4.3) * 0.30;
  float sway2 = cos(uTime * 0.48 + ph * 2.3 + t * 2.1);
  float bend = t * t * (0.10 + 0.07 * h) * h * iLook.z;
  vec3 c = iRoot + vec3(sway * bend + iLook.y * t * t * h * 0.25, t * h - 0.06 * abs(sway) * bend, sway2 * bend * 0.5);
  float ang = iDim.w + t * (1.2 + h * 0.35) + sway * 0.35;
  vec3 across = vec3(cos(ang), 0.0, sin(ang));
  float prof = (0.30 + 0.70 * sin(3.14159 * pow(t, 0.75))) * (1.0 - pow(t, 5.0));
  float ruffle = 1.0 + 0.18 * sin(t * h * 5.0 + ph * 3.0) * side;
  vec3 wp = c + across * side * iDim.y * prof * ruffle;
  vWp = wp; vN = vec3(-across.z, 0.25, across.x); vP = vec3(side, t, iLook.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;
const PLANT_FRAG = COMMON + /* glsl */ `
varying vec3 vWp; varying vec3 vN; varying vec3 vP;
void main() {
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  float t = vP.y, hue = vP.z;
  vec3 lo = mix(vec3(0.07, 0.22, 0.13), vec3(0.17, 0.18, 0.07), hue);
  vec3 hi = mix(vec3(0.26, 0.64, 0.27), vec3(0.72, 0.62, 0.18), hue);
  vec3 col = mix(lo, hi, smoothstep(0.0, 1.0, t));
  col *= 0.78 + 0.22 * smoothstep(0.0, 0.35, abs(vP.x));
  float nl = dot(N, LDIR);
  float c = caustic(vWp);
  vec3 light = vec3(0.34, 0.48, 0.50) + vec3(1.0, 0.96, 0.80) * (0.30 + 0.50 * abs(nl)) * (0.6 + 0.8 * c);
  light += vec3(0.55, 0.60, 0.25) * pow(t, 2.0) * 0.35;
  gl_FragColor = vec4(fogged(col * light * depthLight(vWp.y), vWp), 1.0);
}
`;

const FISH_VERT = /* glsl */ `
attribute vec2 aUv; attribute float aPart;
attribute vec3 iPos; attribute vec3 iDir; attribute vec4 iMisc;
uniform vec3 uFlex;
varying vec2 vUv; varying float vPart; varying vec3 vN; varying vec3 vWp; varying float vTint;
void main() {
  vec3 p = position;
  float q = max(0.18 - p.x, 0.0);
  float w = uFlex.x * (0.10 + q * 0.9 + q * q * 1.3);
  float wave = sin(iMisc.x + p.x * uFlex.y) * w;
  if (aPart > 2.5) wave += sin(iMisc.x * 0.6 + p.x * 9.0) * 0.03 * sign(p.z);
  float dz = wave + iMisc.z * q * q;
  p.z += dz;
  vec3 n = normal;
  n.x += cos(iMisc.x + p.x * uFlex.y) * w * uFlex.y * 0.6 * n.z;
  vec3 f = iDir;
  vec3 r = normalize(vec3(-f.z, 0.0, f.x));
  vec3 u = cross(r, f);
  float bank = clamp(iMisc.z * 0.9, -0.35, 0.35);
  u = normalize(u + r * bank);
  r = cross(f, u);
  float sc = iMisc.y;
  vec3 wp = iPos + (f * p.x + u * p.y + r * p.z) * sc;
  vN = f * n.x + u * n.y + r * n.z;
  vWp = wp; vUv = aUv; vPart = aPart; vTint = iMisc.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;
const FISH_FRAG = COMMON + /* glsl */ `
varying vec2 vUv; varying float vPart; varying vec3 vN; varying vec3 vWp; varying float vTint;
uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform vec3 uD; uniform vec4 uEye;
void main() {
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  float u = vUv.x, v = vUv.y;
  vec3 col; float glow = 0.0; float sheen = 1.0;
  if (vPart < 0.5) {
    col = mix(uB, uA, smoothstep(-0.45, 0.75, v));
#if PAT == 0
    float line = smoothstep(0.30, 0.04, abs(v - 0.12)) * smoothstep(0.08, 0.25, u) * smoothstep(0.97, 0.8, u);
    col = mix(col, mix(uD, uC, smoothstep(0.38, 0.58, u)), line);
    glow = line * 0.45;
    col = mix(col, uD, smoothstep(0.34, 0.06, u) * 0.85);
#elif PAT == 1
    float bars = smoothstep(0.03, 0.0, abs(u - 0.80) - 0.025) + smoothstep(0.035, 0.0, abs(u - 0.52) - 0.05) + smoothstep(0.03, 0.0, abs(u - 0.22) - 0.04);
    col = mix(col, uC, clamp(bars, 0.0, 1.0) * 0.88);
    col = mix(col, vec3(1.0, 0.55, 0.20), smoothstep(0.55, 1.0, v) * smoothstep(0.5, 0.75, u) * 0.6);
#elif PAT == 2
    col = mix(col, uC, smoothstep(0.13, 0.02, abs(v - 0.15)) * 0.75 * smoothstep(0.05, 0.2, u));
    col = mix(col, uD, smoothstep(0.22, 0.0, u) * 0.8);
    sheen = 2.2;
#elif PAT == 3
    vec2 g = vec2(u * 8.0, v * 2.6);
    g.x += floor(g.y) * 0.5;
    float sp = smoothstep(0.34, 0.22, length(fract(g) - 0.5)) * smoothstep(-0.35, 0.05, v);
    col = mix(col, uC, sp * 0.82);
#elif PAT == 4
    float sd = smoothstep(0.30, 0.12, abs(fract(u * 5.5 + v * 0.12) - 0.5)) * smoothstep(-0.25, 0.25, v);
    col = mix(col, uC, sd * 0.75);
#else
    col = mix(uA, uC, smoothstep(0.40, 0.56, u + v * 0.04));
    col = mix(col, uB, smoothstep(-0.5, -1.0, v) * 0.5);
    glow = 0.12;
#endif
    vec2 e = vec2((u - uEye.x), (v - uEye.y) * uEye.z);
    float ed = length(e) / uEye.w;
    col = mix(col, vec3(0.95, 0.92, 0.80), smoothstep(1.35, 1.1, ed) * 0.85);
    col = mix(col, vec3(0.03, 0.03, 0.05), smoothstep(0.85, 0.65, ed));
  } else {
    float rays = 0.82 + 0.18 * sin(u * 34.0 + v * 9.0);
    col = uD * rays;
#if PAT == 1
    col = mix(col, uC, smoothstep(0.05, 0.0, abs(u - 0.5) - 0.12) * step(1.5, vPart) * 0.7);
#endif
    col = mix(col, col * 1.25 + 0.05, smoothstep(0.3, 1.0, v) * 0.5);
    sheen = 0.2;
  }
  col *= 0.88 + 0.24 * vTint;
  float nl = dot(N, LDIR);
  float diff = clamp(nl * 0.5 + 0.5, 0.0, 1.0); diff *= diff;
  vec3 V = normalize(cameraPosition - vWp);
  float spec = pow(max(dot(normalize(LDIR + V), N), 0.0), 26.0);
  float c = caustic(vWp);
  vec3 light = vec3(0.32, 0.45, 0.52) + vec3(1.0, 0.96, 0.84) * diff * (0.72 + 0.75 * c * max(nl, 0.0));
  vec3 lit = col * light + glow * col;
  lit += spec * 0.22 * sheen * vec3(0.9, 1.0, 1.0);
  lit += pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.10 * vec3(0.45, 0.80, 0.90) * step(vPart, 0.5);
  gl_FragColor = vec4(fogged(lit * depthLight(vWp.y), vWp), 1.0);
}
`;

const SHADOW_VERT = /* glsl */ `
attribute vec4 iSh; attribute vec3 iSd;
varying vec2 vUv; varying float vSt; varying vec3 vWp;
void main() {
  vec2 d = iSd.xy, n = vec2(-d.y, d.x);
  vec2 off = d * position.x * iSd.z * 1.3 + n * position.y * iSd.z * 0.62;
  vec3 wp = vec3(iSh.x + off.x, iSh.y, iSh.z + off.y);
  vUv = uv; vSt = iSh.w; vWp = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;
const SHADOW_FRAG = /* glsl */ `
varying vec2 vUv; varying float vSt; varying vec3 vWp;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float fog = 1.0 - exp(-max(distance(vWp, cameraPosition) - 3.0, 0.0) * 0.040);
  gl_FragColor = vec4(0.03, 0.10, 0.15, smoothstep(1.0, 0.15, r) * vSt * 0.58 * (1.0 - fog));
}
`;

const RAY_VERT = /* glsl */ `
attribute vec4 iRay;
varying vec2 vUv; varying vec3 vWp; varying float vPh;
const vec3 LDIR = vec3(0.3162, 0.9035, 0.2890);
void main() {
  float y = mix(-0.4, 8.2, uv.y);
  vec3 wp = vec3(iRay.x + position.x * iRay.z + (y - 7.6) * LDIR.x / LDIR.y, y, iRay.y);
  vUv = uv; vWp = wp; vPh = iRay.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;
const RAY_FRAG = /* glsl */ `
uniform float uTime; uniform sampler2D uCaus;
varying vec2 vUv; varying vec3 vWp; varying float vPh;
void main() {
  float s = vUv.x, a = vPh;
  float edge = smoothstep(0.0, 0.32, s) * smoothstep(1.0, 0.68, s);
  float beams = smoothstep(0.50, 0.98, 0.5 + 0.5 * sin(s * 7.0 + a * 6.0 + sin(uTime * 0.11 + a * 3.0) * 1.3));
  beams *= 0.60 + 0.40 * sin(s * 19.0 + a * 11.0 - uTime * 0.08);
  beams += 0.25 * smoothstep(0.75, 1.0, 0.5 + 0.5 * sin(s * 31.0 - a * 4.0 + uTime * 0.06));
  float vfade = smoothstep(7.7, 5.4, vWp.y) * smoothstep(-0.4, 2.6, vWp.y) * (0.35 + 0.65 * vWp.y / 7.6);
  float att = exp(-max(distance(vWp, cameraPosition) - 4.0, 0.0) * 0.045);
  float al = edge * beams * vfade * att * 0.50 * (0.82 + 0.18 * sin(uTime * 0.19 + a * 5.0));
  gl_FragColor = vec4(vec3(0.74, 0.96, 0.86) * al, 1.0);
}
`;

const BUB_VERT = /* glsl */ `
attribute vec4 aR; attribute vec2 aDir;
uniform float uTime; uniform float uPx;
varying float vAl; varying float vSz;
void main() {
  float H = 7.5 - position.y;
  float life = fract(aR.x + uTime * aR.y / H);
  vec3 p = position;
  p.y += life * H;
  float wob = 0.05 + 0.10 * life;
  p.x += sin(uTime * 1.6 + aR.x * 50.0 + p.y * 1.3) * wob + aDir.x * life;
  p.z += cos(uTime * 1.3 + aR.x * 31.0 + p.y * 1.1) * wob + aDir.y * life;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float sz = aR.z * (0.7 + 0.6 * life) * 2.0 * uPx / max(-mv.z, 0.5);
  vSz = sz;
  gl_PointSize = max(sz, 2.0);
  vAl = smoothstep(0.0, 0.04, life) * smoothstep(1.0, 0.93, life) * min(1.0, sz / 2.0) * exp(-max(-mv.z - 4.0, 0.0) * 0.035);
  gl_Position = projectionMatrix * mv;
}
`;
const BUB_FRAG = /* glsl */ `
varying float vAl; varying float vSz;
void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float r = length(pc) * 2.0;
  float disc = smoothstep(1.0, 0.86, r);
  float rim = 0.22 + 0.78 * smoothstep(0.45, 0.95, r);
  float hl = smoothstep(0.30, 0.0, length(pc - vec2(-0.17, -0.19)) * 2.0);
  float a = disc * (rim * 0.55 + hl * 0.7) * vAl;
  gl_FragColor = vec4(mix(vec3(0.62, 0.90, 0.95), vec3(1.0), hl), a);
}
`;
const MOTE_VERT = /* glsl */ `
attribute vec3 aR;
uniform float uTime; uniform float uPx;
varying float vAl;
void main() {
  vec3 p = position;
  p.x += sin(uTime * 0.11 + aR.x * 40.0) * 0.5;
  p.y += sin(uTime * 0.09 + aR.y * 40.0) * 0.35;
  p.z += cos(uTime * 0.07 + aR.x * 23.0) * 0.4;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float sz = aR.z * 2.0 * uPx / max(-mv.z, 0.5);
  gl_PointSize = max(sz, 1.5);
  vAl = min(1.0, sz / 1.5) * (0.5 + 0.5 * sin(uTime * 0.23 + aR.y * 60.0)) * exp(-max(-mv.z - 3.0, 0.0) * 0.05);
  gl_Position = projectionMatrix * mv;
}
`;
const MOTE_FRAG = /* glsl */ `
varying float vAl;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vec3(0.70, 0.92, 0.86) * smoothstep(1.0, 0.1, r) * vAl * 0.30, 1.0);
}
`;

// ------------------------------------------------------------------------------------------ species

// Body profile along u (0 = tail base, 1 = nose).
function prof(u, pk, tail, np) {
  if (u < pk) { const s = u / pk; return tail + (1 - tail) * Math.pow(s * s * (3 - 2 * s), 0.85); }
  const s = (u - pk) / (1 - pk);
  return Math.pow(Math.max(0, 1 - s * s), np);
}

const SPECIES = [
  { // ember darts: small torpedo with a lit lateral line and ember tail
    key: 'dart', n: 78, scale: 0.58, speed: 1.45, turn: 2.6, nr: 1.5, sr: 0.44, wS: 5.0, wA: 1.5, wC: 0.38, wL: 1.0, wW: 0.25,
    yLo: 1.8, yHi: 5.9, beat: 13, flex: [0.085, 6.5], pat: 0,
    H: 0.135, W: 0.075, pk: 0.62, tail: 0.26, np: 0.62, yc: -0.05,
    tailFin: { len: 0.26, spread: 0.17, fork: 0.55 }, dorsal: { u0: 0.38, u1: 0.60, h: 0.09, sweep: 0.5 }, anal: { u0: 0.22, u1: 0.42, h: 0.06, sweep: 0.5 }, pect: 0.10,
    eye: [0.86, 0.22, 0.016], cols: [[0.22, 0.40, 0.48], [0.86, 0.92, 0.90], [0.30, 0.96, 1.0], [1.0, 0.36, 0.14]],
  },
  { // moon discs: tall, flat, barred, with trailing fins
    key: 'disc', n: 8, scale: 0.96, speed: 0.50, turn: 1.1, nr: 3.6, sr: 1.9, wS: 3.0, wA: 0.7, wC: 0.10, wL: 0.4, wW: 0.18,
    yLo: 2.2, yHi: 5.6, beat: 5.5, flex: [0.06, 4.0], pat: 1,
    H: 0.34, W: 0.060, pk: 0.52, tail: 0.20, np: 0.55, yc: 0.0,
    tailFin: { len: 0.24, spread: 0.20, fork: 0.12 }, dorsal: { u0: 0.14, u1: 0.62, h: 0.23, sweep: 0.95, back: 1 }, anal: { u0: 0.14, u1: 0.55, h: 0.24, sweep: 0.95, back: 1 }, pect: 0.13,
    eye: [0.84, 0.22, 0.020], cols: [[0.96, 0.78, 0.40], [0.99, 0.94, 0.78], [0.15, 0.13, 0.20], [0.98, 0.80, 0.42]],
  },
  { // silver runners: long, countershaded, deep forked yellow tail
    key: 'runner', n: 24, scale: 1.05, speed: 1.85, turn: 1.9, nr: 2.6, sr: 0.95, wS: 3.6, wA: 1.5, wC: 0.42, wL: 0.9, wW: 0.2,
    yLo: 3.0, yHi: 6.2, beat: 10, flex: [0.065, 5.0], pat: 2,
    H: 0.088, W: 0.062, pk: 0.66, tail: 0.20, np: 0.72, yc: -0.03,
    tailFin: { len: 0.24, spread: 0.19, fork: 0.72 }, dorsal: { u0: 0.42, u1: 0.56, h: 0.085, sweep: 0.7 }, anal: { u0: 0.20, u1: 0.34, h: 0.05, sweep: 0.7 }, pect: 0.09,
    eye: [0.90, 0.25, 0.012], cols: [[0.18, 0.36, 0.62], [0.88, 0.94, 0.98], [0.08, 0.14, 0.26], [1.0, 0.82, 0.24]],
  },
  { // lantern puffs: round, spotted, slow
    key: 'puff', n: 6, scale: 0.78, speed: 0.42, turn: 1.2, nr: 3.0, sr: 1.0, wS: 2.2, wA: 0.4, wC: 0.12, wL: 0.4, wW: 0.3,
    yLo: 1.2, yHi: 4.6, beat: 7, flex: [0.045, 5.0], pat: 3,
    H: 0.255, W: 0.205, pk: 0.60, tail: 0.20, np: 0.50, yc: -0.04,
    tailFin: { len: 0.20, spread: 0.13, fork: 0.0 }, dorsal: { u0: 0.14, u1: 0.30, h: 0.10, sweep: 0.6 }, anal: { u0: 0.14, u1: 0.28, h: 0.09, sweep: 0.6 }, pect: 0.14,
    eye: [0.80, 0.28, 0.030], cols: [[1.0, 0.76, 0.20], [0.99, 0.95, 0.84], [0.10, 0.24, 0.34], [0.96, 0.62, 0.22]],
  },
  { // sand loaches: low, wide, saddled; they work the floor
    key: 'loach', n: 7, scale: 0.88, speed: 0.46, turn: 1.5, nr: 2.6, sr: 1.4, wS: 2.6, wA: 0.4, wC: 0.06, wL: 0.4, wW: 0.4,
    yLo: 0.0, yHi: 0.0, floor: 1, beat: 9, flex: [0.10, 7.0], pat: 4,
    H: 0.085, W: 0.105, pk: 0.70, tail: 0.38, np: 0.55, yc: 0.10,
    tailFin: { len: 0.20, spread: 0.11, fork: 0.0 }, dorsal: { u0: 0.30, u1: 0.62, h: 0.07, sweep: 0.4 }, anal: { u0: 0.16, u1: 0.30, h: 0.04, sweep: 0.4 }, pect: 0.14,
    eye: [0.88, 0.45, 0.014], cols: [[0.66, 0.48, 0.30], [0.92, 0.82, 0.62], [0.22, 0.14, 0.10], [0.80, 0.60, 0.40]],
  },
  { // duo ovals: violet front, gold rear
    key: 'duo', n: 26, scale: 0.60, speed: 0.95, turn: 2.0, nr: 1.9, sr: 0.52, wS: 4.0, wA: 1.0, wC: 0.42, wL: 0.75, wW: 0.3,
    yLo: 1.0, yHi: 4.2, beat: 10, flex: [0.07, 5.5], pat: 5,
    H: 0.185, W: 0.085, pk: 0.60, tail: 0.24, np: 0.55, yc: -0.03,
    tailFin: { len: 0.22, spread: 0.17, fork: 0.30 }, dorsal: { u0: 0.22, u1: 0.66, h: 0.08, sweep: 0.5 }, anal: { u0: 0.20, u1: 0.44, h: 0.07, sweep: 0.5 }, pect: 0.11,
    eye: [0.85, 0.24, 0.020], cols: [[1.0, 0.80, 0.20], [1.0, 0.92, 0.62], [0.50, 0.22, 0.86], [1.0, 0.84, 0.34]],
  },
];

function buildFishGeometry(THREE, d) {
  const pos = [], nor = [], uv = [], part = [], idx = [];
  const NS = 12, NR = 10;
  const hf = (u) => d.H * prof(u, d.pk, d.tail, d.np);
  const wf = (u) => d.W * prof(u, d.pk, 0.10, d.np);
  const yc = (u) => d.yc * hf(u);
  for (let i = 0; i <= NS; i++) {
    const u = 1 - Math.pow(1 - i / NS, 1.3);
    const h = hf(u), w = wf(u), e = 0.01;
    for (let k = 0; k <= NR; k++) {
      const a = (k / NR) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      pos.push(u - 0.5, yc(u) + ca * h, sa * w);
      let ny = ca * w, nz = sa * h;
      const l = Math.hypot(ny, nz) || 1; ny /= l; nz /= l;
      const rho = (uu) => hf(uu) * Math.abs(ca) + wf(uu) * Math.abs(sa);
      const nx = clamp(-(rho(Math.min(1, u + e)) - rho(Math.max(0, u - e))) / (2 * e), -3, 3);
      const l2 = Math.hypot(nx, 1);
      nor.push(nx / l2, ny / l2, nz / l2);
      uv.push(u, ca); part.push(0);
    }
  }
  for (let i = 0; i < NS; i++) for (let k = 0; k < NR; k++) {
    const a = i * (NR + 1) + k, b = a + NR + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const flat = (pts, p, uvs) => { // triangle list of [x, y, z] points
    for (let i = 0; i < pts.length; i += 3) {
      const base = pos.length / 3;
      const A = pts[i], B = pts[i + 1], C = pts[i + 2];
      let nx = (B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]);
      let ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
      let nz = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      for (let j = 0; j < 3; j++) {
        const P = pts[i + j], U = uvs[i + j];
        pos.push(P[0], P[1], P[2]); nor.push(nx, ny, nz); uv.push(U[0], U[1]); part.push(p);
      }
      idx.push(base, base + 1, base + 2);
    }
  };
  { // tail fin
    const t = d.tailFin, y0 = yc(0), ph = hf(0), x0 = -0.5;
    const o = [
      [x0 + 0.02, y0 + ph, 0], [x0 - t.len * 0.55, y0 + t.spread * 0.80, 0], [x0 - t.len, y0 + t.spread, 0],
      [x0 - t.len * (1 - t.fork * 0.55), y0 + t.spread * 0.42, 0], [x0 - t.len * (1 - t.fork), y0, 0], [x0 - t.len * (1 - t.fork * 0.55), y0 - t.spread * 0.42, 0],
      [x0 - t.len, y0 - t.spread, 0], [x0 - t.len * 0.55, y0 - t.spread * 0.80, 0], [x0 + 0.02, y0 - ph, 0],
    ];
    const c = [x0 - t.len * 0.25, y0, 0];
    const pts = [], uvs = [];
    const fu = (P) => [P[1] * 3 + 0.5, clamp((x0 - P[0]) / t.len, 0, 1)];
    for (let i = 0; i < o.length - 1; i++) { pts.push(c, o[i], o[i + 1]); uvs.push(fu(c), fu(o[i]), fu(o[i + 1])); }
    pts.push(c, o[o.length - 1], o[0]); uvs.push(fu(c), fu(o[o.length - 1]), fu(o[0]));
    flat(pts, 1, uvs);
  }
  const ridge = (f, sign) => { // dorsal (+1) or anal (-1) fin along the body edge
    const n = 6, pts = [], uvs = [];
    const at = (s) => {
      const u = f.u1 + (f.u0 - f.u1) * s;
      const by = yc(u) + sign * hf(u) * 0.90;
      const fh = f.h * (f.back ? Math.pow(Math.sin(Math.PI * Math.pow(s, 1.5)), 0.8) * (0.6 + 0.8 * s) : Math.pow(Math.sin(Math.PI * Math.pow(s, 0.7)), 0.7));
      return [[u - 0.5, by, 0], [u - 0.5 - f.sweep * fh, by + sign * fh, 0], u];
    };
    for (let i = 0; i < n; i++) {
      const a = at(i / n), b = at((i + 1) / n);
      pts.push(a[0], a[1], b[0], b[0], a[1], b[1]);
      uvs.push([a[2], 0], [a[2], 1], [b[2], 0], [b[2], 0], [a[2], 1], [b[2], 1]);
    }
    flat(pts, 2, uvs);
  };
  ridge(d.dorsal, 1);
  ridge(d.anal, -1);
  for (const s of [-1, 1]) { // pectoral fins
    const u = 0.66, L = d.pect, x0 = u - 0.5, y0 = yc(u) - hf(u) * 0.35, z0 = s * wf(u) * 0.85;
    const A = [x0, y0, z0], B = [x0 - 0.05, y0 - 0.03, z0];
    const C = [x0 - L, y0 - 0.35 * L, z0 + s * 0.55 * L], D = [x0 - 0.75 * L, y0 + 0.2 * L, z0 + s * 0.7 * L];
    flat([A, D, C, A, C, B], 3, [[0.2, 0], [0.5, 1], [0.8, 1], [0.2, 0], [0.8, 1], [0.6, 0]]);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  return g;
}

// ------------------------------------------------------------------------------------------- module

export default {
  id: 'aquarium',
  async create(canvas, ctx) {
    const { THREE } = ctx;
    const seed = ctx.seed >>> 0;
    const stream = (name) => mulberry32(hashSeed(seed, name));
    const quality = ctx.quality === 'low' || ctx.quality === 'high' ? ctx.quality : 'medium';
    const Q = { low: 0.5, medium: 1, high: 1.35 }[quality];
    const timeScale = ctx.reducedMotion ? 0.04 : 1;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(ctx.pixelRatio || 1);
    const disposables = [];
    const keep = (o) => { disposables.push(o); return o; };

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.4, 140);

    // -------------------------------------------------------------------------------- layout (seeded)
    const lr = stream('layout');
    const fl = [lr() * TAU, lr() * TAU, lr() * TAU];
    const floorH = (x, z) => 0.26 * Math.sin(x * 0.31 + fl[0]) * Math.cos(z * 0.37 + fl[1]) + 0.12 * Math.sin(x * 0.83 + z * 0.52 + fl[2]);
    const flip = lr() < 0.5 ? -1 : 1;

    const columns = []; // {x, z, r, h, base, seed, solid}
    const hexCluster = (cx, cz, r, count, hMax, hMin, solid) => {
      const cells = [];
      for (let q = -3; q <= 3; q++) for (let s = -3; s <= 3; s++) {
        const x = Math.sqrt(3) * r * (q + s / 2), z = 1.5 * r * s;
        cells.push({ x, z, d: Math.hypot(x, z * 1.25) + lr() * r * 0.9 });
      }
      cells.sort((a, b) => a.d - b.d);
      const maxD = cells[count - 1].d || 1;
      for (let i = 0; i < count; i++) {
        const c = cells[i];
        const k = 1 - c.d / (maxD * 1.15);
        const h = hMin + (hMax - hMin) * Math.pow(clamp(k, 0, 1), 1.3) * (0.72 + 0.28 * lr()) + lr() * 0.25;
        const x = cx + c.x, z = cz + c.z;
        columns.push({ x, z, r, h, base: floorH(x, z) - 0.5, seed: lr(), solid });
      }
    };
    const cA = { x: flip * (-6.4 + (lr() - 0.5) * 1.4), z: -2.6 + (lr() - 0.5) * 1.2 };
    const cB = { x: flip * (6.6 + (lr() - 0.5) * 1.6), z: -4.2 + (lr() - 0.5) * 1.0 };
    const cC = { x: flip * (1.2 + (lr() - 0.5) * 3.0), z: -4.6 + (lr() - 0.5) * 1.0 };
    hexCluster(cA.x, cA.z, 0.62 + lr() * 0.1, 8, 5.4, 0.9, true);
    hexCluster(cB.x, cB.z, 0.70 + lr() * 0.1, 7, 3.9, 0.7, true);
    hexCluster(cC.x, cC.z, 0.55 + lr() * 0.08, 4, 1.7, 0.5, true);
    const solidCount = columns.length;
    for (let i = 0; i < 9; i++) { // far columns, fading into the fog
      const x = (lr() - 0.5) * 52, z = -11 - lr() * 16;
      hexCluster(x, z, 0.85 + lr() * 0.5, 2 + Math.floor(lr() * 4), 4 + lr() * 6.5, 1.5, false);
    }

    const boulders = []; // {x, y, z, r, sx, sy, sz, rot, seed}
    {
      let tries = 0;
      const want = 5;
      while (boulders.length < want && tries++ < 200) {
        const x = (lr() - 0.5) * 19, z = -5.5 + lr() * 8.0, r = 0.45 + lr() * 0.75;
        let ok = Math.abs(x) > 0.2;
        for (let i = 0; i < solidCount && ok; i++) if (Math.hypot(x - columns[i].x, z - columns[i].z) < columns[i].r + r + 0.5) ok = false;
        for (const b of boulders) if (Math.hypot(x - b.x, z - b.z) < b.r + r + 1.2) ok = false;
        if (!ok) continue;
        const sy = 0.62 + lr() * 0.25;
        boulders.push({ x, z, r, y: floorH(x, z) + r * sy * 0.30, sx: r * (0.9 + lr() * 0.3), sy: r * sy, sz: r * (0.9 + lr() * 0.3), rot: lr() * TAU, seed: lr(), rh: r * 1.32, rv: r * sy * 1.2 });
      }
    }

    // --------------------------------------------------------------------------------- shared uniforms
    const causSize = quality === 'high' ? 512 : 256;
    const causRT = keep(new THREE.WebGLRenderTarget(causSize, causSize, { depthBuffer: false, stencilBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }));
    const U = {
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2(960, 540) },
      uCaus: { value: causRT.texture },
      uPx: { value: 800 },
      uCausTime: { value: 0 },
    };
    const obsU = [];
    for (let i = 0; i < MAX_OBS; i++) obsU.push(new THREE.Vector3(999, 999, 0.1));
    {
      let k = 0;
      for (let i = 0; i < solidCount && k < MAX_OBS; i++) obsU[k++].set(columns[i].x, columns[i].z, columns[i].r);
      for (const b of boulders) if (k < MAX_OBS) obsU[k++].set(b.x, b.z, b.r * 0.8);
    }
    const mat = (o) => keep(new THREE.ShaderMaterial(o));
    const add = (obj, order = 0) => { obj.frustumCulled = false; obj.matrixAutoUpdate = false; obj.renderOrder = order; scene.add(obj); return obj; };

    // caustic pass
    const triGeo = keep(new THREE.BufferGeometry());
    triGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const causMat = mat({ vertexShader: CAUS_VERT, fragmentShader: CAUS_FRAG, uniforms: { uTime: U.uCausTime }, depthTest: false, depthWrite: false });
    const causMesh = new THREE.Mesh(triGeo, causMat);
    causMesh.frustumCulled = false;
    const causCam = new THREE.Camera();

    // backdrop
    add(new THREE.Mesh(triGeo, mat({ vertexShader: BG_VERT, fragmentShader: BG_FRAG, uniforms: { uTime: U.uTime, uRes: U.uRes, uCaus: U.uCaus }, depthTest: false, depthWrite: false })), -10);

    // sand floor
    {
      const nx = 96, nz = 72, x0 = -44, x1 = 44, z0 = -44, z1 = 22;
      const p = new Float32Array((nx + 1) * (nz + 1) * 3), idx = [];
      for (let j = 0, o = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz;
        p[o++] = x; p[o++] = floorH(x, z); p[o++] = z;
      }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + nx + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
      const g = keep(new THREE.BufferGeometry());
      g.setIndex(idx);
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.computeVertexNormals();
      add(new THREE.Mesh(g, mat({ vertexShader: SAND_VERT, fragmentShader: SAND_FRAG, uniforms: { uTime: U.uTime, uRes: U.uRes, uCaus: U.uCaus, uObs: { value: obsU } } })));
    }

    // water surface from below
    {
      const g = keep(new THREE.BufferGeometry());
      const y = TANK.YS;
      g.setAttribute('position', new THREE.Float32BufferAttribute([-60, y, -60, 60, y, -60, 60, y, 24, -60, y, 24], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      add(new THREE.Mesh(g, mat({ vertexShader: WORLD_VERT, fragmentShader: SURF_FRAG, uniforms: { uTime: U.uTime, uRes: U.uRes, uCaus: U.uCaus }, side: THREE.DoubleSide })));
    }

    const instanced = (base, attrs, count) => {
      const g = keep(new THREE.InstancedBufferGeometry());
      if (base.index) g.setIndex(base.index);
      for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.attributes[k]);
      for (const k of Object.keys(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(attrs[k][0], attrs[k][1]));
      g.instanceCount = count;
      return g;
    };
    const worldU = () => ({ uTime: U.uTime, uRes: U.uRes, uCaus: U.uCaus });

    // basalt columns
    {
      const base = keep(new THREE.CylinderGeometry(0.93, 1.0, 1, 6, 1, false));
      base.translate(0, 0.5, 0);
      const n = columns.length, a = new Float32Array(n * 4), b = new Float32Array(n * 4);
      columns.forEach((c, i) => { a.set([c.x, c.base, c.z, c.r], i * 4); b.set([c.h + 0.5, 0, 0, c.seed], i * 4); });
      add(new THREE.Mesh(instanced(base, { iA: [a, 4], iB: [b, 4] }, n), mat({ vertexShader: ROCK_VERT, fragmentShader: ROCK_FRAG, uniforms: worldU() })));
    }
    // boulders
    {
      const base = keep(new THREE.IcosahedronGeometry(1, 3));
      const p = base.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const r = 1 + 0.16 * Math.sin(3.1 * x + 1) * Math.sin(3.7 * y + 2) * Math.sin(2.9 * z + 0.5) + 0.07 * Math.sin(7 * x + 3 * y) * Math.sin(8 * z + 1) + 0.05 * Math.sin(13 * y + 5 * x);
        p.setXYZ(i, x * r, y * r, z * r);
      }
      base.attributes.normal.needsUpdate = true;
      const n = boulders.length, a = new Float32Array(n * 4), b = new Float32Array(n * 4);
      boulders.forEach((c, i) => { a.set([c.x, c.y, c.z, c.rot], i * 4); b.set([c.sx, c.sy, c.sz, c.seed], i * 4); });
      add(new THREE.Mesh(instanced(base, { iA: [a, 4], iB: [b, 4] }, n), mat({ vertexShader: ROCK_VERT, fragmentShader: ROCK_FRAG, uniforms: worldU(), defines: { BOULDER: 1 } })));
    }

    // plants: kelp ribbons and seagrass, one instanced strip
    let plantCount = 0;
    {
      const pr = stream('plants');
      const SEG = 14;
      const base = keep(new THREE.BufferGeometry());
      const p = [], idx = [];
      for (let i = 0; i <= SEG; i++) { p.push(-1, i / SEG, 0, 1, i / SEG, 0); }
      for (let i = 0; i < SEG; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      base.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      base.setIndex(idx);
      const root = [], dim = [], look = [];
      const blade = (x, z, h, w, hue, lean, sway) => {
        root.push(x, floorH(x, z) - 0.06, z); dim.push(h, w, pr() * TAU, pr() * TAU); look.push(hue, lean, sway);
      };
      const clump = (cx, cz, n, hLo, hHi, spread, hue) => {
        for (let i = 0; i < n; i++) {
          const a = pr() * TAU, d = Math.sqrt(pr()) * spread;
          const h = hLo + (hHi - hLo) * pr();
          blade(cx + Math.cos(a) * d, cz + Math.sin(a) * d, h, 0.10 + 0.035 * h + pr() * 0.05, clamp(hue + (pr() - 0.5) * 0.5, 0, 1), (pr() - 0.5) * 0.5, 1);
        }
      };
      const kn = Math.round(8 * Q);
      // kelp stands tucked behind and beside the column clusters
      clump(cA.x - flip * 1.9, cA.z - 2.2, kn, 3.2, 6.6, 1.1, 0.55);
      clump(cB.x + flip * 1.6, cB.z - 1.6, kn, 2.8, 6.0, 1.2, 0.35);
      clump(cA.x + flip * 2.6, cA.z - 0.6, Math.round(kn * 0.6), 1.6, 3.4, 0.7, 0.2);
      clump(cB.x - flip * 2.6, cB.z + 2.6, Math.round(kn * 0.6), 1.4, 3.0, 0.8, 0.7);
      for (let i = 0; i < 7; i++) clump((pr() - 0.5) * 46, -10 - pr() * 12, Math.round(6 * Q), 3.5, 7.2, 1.6, pr());
      // foreground framing blades
      clump(-flip * 8.6, 5.6, Math.round(6 * Q), 1.6, 3.6, 0.9, 0.3);
      clump(flip * 9.4, 4.6, Math.round(4 * Q), 1.2, 2.6, 0.8, 0.6);
      // seagrass tufts
      const tufts = Math.round(46 * Q);
      for (let t = 0; t < tufts; t++) {
        let x, z;
        if (t % 3 === 0) { // hug the rocks
          const o = t % 2 ? columns[Math.floor(pr() * solidCount)] : (boulders[Math.floor(pr() * boulders.length)] || columns[0]);
          const a = pr() * TAU, d = o.r + 0.3 + pr() * 0.9;
          x = o.x + Math.cos(a) * d; z = o.z + Math.sin(a) * d;
        } else { x = (pr() - 0.5) * 30; z = -9 + pr() * 17; }
        let inside = false;
        for (let i = 0; i < solidCount; i++) if (Math.hypot(x - columns[i].x, z - columns[i].z) < columns[i].r + 0.1) inside = true;
        if (inside) continue;
        const hue = pr() * 0.6, n = 5 + Math.floor(pr() * 6), hh = 0.35 + pr() * 0.75;
        for (let i = 0; i < n; i++) {
          const a = pr() * TAU, d = pr() * 0.28;
          blade(x + Math.cos(a) * d, z + Math.sin(a) * d, hh * (0.6 + 0.6 * pr()), 0.022 + pr() * 0.02, hue, (pr() - 0.5) * 1.4, 2.2);
        }
      }
      plantCount = root.length / 3;
      const g = instanced(base, { iRoot: [new Float32Array(root), 3], iDim: [new Float32Array(dim), 4], iLook: [new Float32Array(look), 3] }, plantCount);
      add(new THREE.Mesh(g, mat({ vertexShader: PLANT_VERT, fragmentShader: PLANT_FRAG, uniforms: worldU(), side: THREE.DoubleSide })));
    }

    // ------------------------------------------------------------------------------------------- fish
    const sp = SPECIES.map((d, si) => ({ ...d, si, count: Math.max(3, Math.round(d.n * Q)) }));
    const N = sp.reduce((a, s) => a + s.count, 0);
    const P = new Float32Array(N * 3), D = new Float32Array(N * 3), PP = new Float32Array(N * 3), PD = new Float32Array(N * 3);
    const SPD = new Float32Array(N), PH = new Float32Array(N), PPH = new Float32Array(N), BEND = new Float32Array(N), PBEND = new Float32Array(N);
    const ACC = new Float32Array(N * 3);
    const SC = new Float32Array(N), TINT = new Float32Array(N), W1 = new Float32Array(N), W2 = new Float32Array(N), SPOF = new Uint8Array(N);
    const fr = stream('fish');
    const obstacles = []; // cylinders {x, z, r, top}
    for (let i = 0; i < solidCount; i++) obstacles.push({ x: columns[i].x, z: columns[i].z, r: columns[i].r, top: columns[i].base + columns[i].h + 0.5 });
    const leaders = sp.map((s) => ({
      ax: 4.0 + fr() * 2.8, az: 1.6 + fr() * 1.4, ay: s.floor ? 0 : (s.yHi - s.yLo) * 0.32,
      fx: 0.07 + fr() * 0.06, fz: 0.09 + fr() * 0.07, fy: 0.05 + fr() * 0.05,
      px: fr() * TAU, pz: fr() * TAU, py: fr() * TAU, yc: (s.yLo + s.yHi) / 2, x: 0, y: 0, z: 0,
    }));
    const leaderAt = (L, t) => {
      L.x = L.ax * Math.sin(L.fx * t + L.px) + 1.6 * Math.sin(L.fx * 2.3 * t + L.pz);
      L.z = -1.7 + L.az * Math.sin(L.fz * t + L.pz);
      L.y = L.yc + L.ay * Math.sin(L.fy * t + L.py);
    };
    const freeAt = (x, y, z, c) => {
      for (const o of obstacles) if (y < o.top + c && Math.hypot(x - o.x, z - o.z) < o.r + c) return false;
      for (const b of boulders) if (Math.hypot((x - b.x) / (b.rh + c), (y - b.y) / (b.rv + c), (z - b.z) / (b.rh + c)) < 1) return false;
      return true;
    };
    const T_PRE = -3.5;
    {
      let i = 0;
      sp.forEach((s, si) => {
        s.i0 = i;
        const L = leaders[si];
        leaderAt(L, T_PRE);
        const ang = fr() * TAU, spread = 0.5 + Math.cbrt(s.count) * s.sr * 0.9;
        for (let k = 0; k < s.count; k++, i++) {
          let x = 0, y = 0, z = 0;
          for (let tr = 0; tr < 30; tr++) {
            x = clamp(L.x + (fr() + fr() - 1) * spread * 1.5, -TANK.X + 1, TANK.X - 1);
            z = clamp(L.z + (fr() + fr() - 1) * spread, TANK.Z0 + 1, TANK.Z1 - 1);
            y = s.floor ? floorH(x, z) + 0.3 : clamp(L.y + (fr() + fr() - 1) * spread * 0.6, 0.9, TANK.TOP - 0.3);
            if (freeAt(x, y, z, 0.6)) break;
          }
          P.set([x, y, z], i * 3);
          const a = ang + (fr() - 0.5) * 0.8;
          D.set([Math.cos(a), 0, Math.sin(a)], i * 3);
          const sv = 0.85 + fr() * 0.3;
          SC[i] = s.scale * sv; SPD[i] = s.speed * (0.9 + fr() * 0.2); PH[i] = fr() * TAU; TINT[i] = fr();
          W1[i] = fr() * TAU; W2[i] = fr() * TAU; SPOF[i] = si;
        }
        s.i1 = i;
      });
    }

    const DT = 1 / 60;
    const diag = { steps: 0, rockPushes: 0, wallClamps: 0, turnLimited: 0, flips: 0 };
    function simStep(t) {
      PP.set(P); PD.set(D); PPH.set(PH); PBEND.set(BEND);
      for (let si = 0; si < sp.length; si++) leaderAt(leaders[si], t);
      const X = TANK.X, Z0 = TANK.Z0, Z1 = TANK.Z1;
      for (let i = 0; i < N; i++) {
        const i3 = i * 3, si = SPOF[i], S = sp[si], L = leaders[si];
        const px = PP[i3], py = PP[i3 + 1], pz = PP[i3 + 2];
        const dx0 = PD[i3], dy0 = PD[i3 + 1], dz0 = PD[i3 + 2];
        const sc = SC[i], speed = SPD[i] * (1 + 0.18 * Math.sin(t * 0.31 + W1[i]));
        let ax = 0, ay = 0, az = 0;
        // neighbours: separation from everyone, alignment and cohesion within the species
        let cnt = 0, cx = 0, cy = 0, cz = 0, mx = 0, my = 0, mz = 0;
        const nr2 = S.nr * S.nr;
        for (let j = 0; j < N; j++) {
          if (j === i) continue;
          const j3 = j * 3;
          const ex = px - PP[j3], ey = py - PP[j3 + 1], ez = pz - PP[j3 + 2];
          const d2 = ex * ex + ey * ey + ez * ez;
          if (d2 > 12) continue;
          const sj = SPOF[j], same = sj === si;
          const sr = same ? S.sr : (S.sr + sp[sj].sr) * 0.7;
          if (d2 < sr * sr && d2 > 1e-9) {
            const d = Math.sqrt(d2), f = ((1 - d / sr) / d) * S.wS;
            ax += ex * f; ay += ey * f * 0.6; az += ez * f;
          }
          if (same && d2 < nr2) { cnt++; cx += PP[j3]; cy += PP[j3 + 1]; cz += PP[j3 + 2]; mx += PD[j3]; my += PD[j3 + 1]; mz += PD[j3 + 2]; }
        }
        if (cnt) {
          const inv = 1 / cnt;
          ax += (mx * inv - dx0) * S.wA + (cx * inv - px) * S.wC;
          ay += (my * inv - dy0) * S.wA + (cy * inv - py) * S.wC;
          az += (mz * inv - dz0) * S.wA + (cz * inv - pz) * S.wC;
        }
        // follow the school's roaming point, with a personal wander
        {
          const lx = L.x - px, ly = (S.floor ? 0 : L.y - py), lz = L.z - pz;
          const d = Math.hypot(lx, ly, lz) + 1e-6, w = (S.wL * sstep(1.2, 5.0, d)) / d;
          ax += lx * w; ay += ly * w * 0.6; az += lz * w;
          ax += Math.sin(t * 0.47 + W1[i]) * S.wW; az += Math.cos(t * 0.39 + W2[i]) * S.wW; ay += Math.sin(t * 0.33 + W2[i]) * S.wW * 0.3;
        }
        {
          const sl = Math.hypot(ax, ay, az), smax = 3.2;
          if (sl > smax) { const f = smax / sl; ax *= f; ay *= f; az *= f; }
        }
        // walls, floor and surface: steer on where the fish will be shortly
        const look = 0.9 * speed;
        const qx = px + dx0 * look, qy = py + dy0 * look, qz = pz + dz0 * look;
        const fh = floorH(px, pz), clr = 0.16 + 0.22 * sc;
        {
          const m = 2.4, k = 10;
          let e = (qx - (X - m)) / m; if (e > 0) ax -= e * e * k;
          e = (-X + m - qx) / m; if (e > 0) ax += e * e * k;
          e = (qz - (Z1 - m)) / m; if (e > 0) az -= e * e * k;
          e = (Z0 + m - qz) / m; if (e > 0) az += e * e * k;
          if (S.floor) {
            ay += (fh + clr + 0.05 + 0.12 * Math.sin(t * 0.21 + W1[i]) - py) * 3.0;
          } else {
            e = (qy - (TANK.TOP - 1.0)) / 1.0; if (e > 0) ay -= e * e * 5;
            e = (fh + clr + 1.0 - qy) / 1.0; if (e > 0) ay += e * e * 5;
            if (py > S.yHi) ay -= (py - S.yHi) * 0.8; else if (py < S.yLo) ay += (S.yLo - py) * 0.8;
          }
        }
        // obstacles: push out, slide around, and lift over the low ones
        for (let o = 0; o < obstacles.length; o++) {
          const ob = obstacles[o], m = 1.5;
          const R = ob.r + clr;
          for (let pass = 0; pass < 2; pass++) {
            const tx = pass ? qx : px, ty = pass ? qy : py, tz = pass ? qz : pz;
            if (ty > ob.top + clr + 0.7) continue;
            const ex = tx - ob.x, ez = tz - ob.z, d = Math.hypot(ex, ez) + 1e-6;
            if (d > R + m) continue;
            const s = clamp(1 - (d - R) / m, 0, 1), k = 9 * s * s * (pass ? 0.7 : 1);
            const nx = ex / d, nz = ez / d;
            const tang = dx0 * -nz + dz0 * nx >= 0 ? 1 : -1;
            ax += nx * k + -nz * tang * k * 0.7; az += nz * k + nx * tang * k * 0.7;
            if (ty > ob.top - 0.9 && !S.floor) ay += k * 0.6;
          }
        }
        for (let o = 0; o < boulders.length; o++) {
          const b = boulders[o], R = b.rh + clr, m = 1.2, vs = b.rh / b.rv;
          const ex = qx * 0.5 + px * 0.5 - b.x, ey = (qy * 0.5 + py * 0.5 - b.y) * vs, ez = qz * 0.5 + pz * 0.5 - b.z;
          const d = Math.hypot(ex, ey, ez) + 1e-6;
          if (d > R + m) continue;
          const s = clamp(1 - (d - R) / m, 0, 1), k = (9 * s * s) / d;
          const tang = dx0 * -ez + dz0 * ex >= 0 ? 1 : -1;
          ax += ex * k - ez * tang * k * 0.6; ay += (S.floor ? 0 : Math.abs(ey) * k * 0.5); az += ez * k + ex * tang * k * 0.6;
        }
        // integrate: turn-rate limited heading, eased speed
        const al = Math.hypot(ax, ay, az), amax = 11;
        if (al > amax) { const f = amax / al; ax *= f; ay *= f; az *= f; }
        // low-pass the steering so headings ease instead of twitching
        ax = ACC[i3] += (ax - ACC[i3]) * 0.09; ay = ACC[i3 + 1] += (ay - ACC[i3 + 1]) * 0.09; az = ACC[i3 + 2] += (az - ACC[i3 + 2]) * 0.09;
        let nx = dx0 + ax * DT * S.turn * 0.26, ny = (dy0 + ay * DT * S.turn * 0.26) * (1 - 0.9 * DT), nz = dz0 + az * DT * S.turn * 0.26;
        let l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        const dot = clamp(nx * dx0 + ny * dy0 + nz * dz0, -1, 1), ang = Math.acos(dot), maxA = S.turn * DT;
        if (ang > maxA) {
          diag.turnLimited++;
          const f = maxA / ang;
          nx = dx0 + (nx - dx0) * f; ny = dy0 + (ny - dy0) * f; nz = dz0 + (nz - dz0) * f;
          l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        }
        ny = clamp(ny, -0.42, 0.42);
        l = Math.hypot(nx, nz) || 1;
        const hs = Math.sqrt(1 - ny * ny) / l; nx *= hs; nz *= hs;
        const rate = (-(nx - dx0) * dz0 + (nz - dz0) * dx0) / DT; // turn to the right, rad/s
        if (rate * PBEND[i] < 0 && Math.abs(rate) > 0.6) diag.flips++;
        BEND[i] = PBEND[i] + (clamp((rate * sc) / speed * 0.9, -0.9, 0.9) - PBEND[i]) * Math.min(1, 4 * DT);
        const v = speed * (1 - 0.25 * Math.min(1, Math.abs(rate) / S.turn));
        let x = px + nx * v * DT, y = py + ny * v * DT, z = pz + nz * v * DT;
        // hard limits: nothing leaves the tank or enters rock
        if (x < -X + 0.3 || x > X - 0.3 || z < Z0 + 0.3 || z > Z1 - 0.3) diag.wallClamps++;
        x = clamp(x, -X + 0.3, X - 0.3); z = clamp(z, Z0 + 0.3, Z1 - 0.3);
        y = clamp(y, floorH(x, z) + clr, TANK.TOP);
        for (let o = 0; o < obstacles.length; o++) {
          const ob = obstacles[o], R = ob.r + clr * 0.7;
          if (y > ob.top + clr * 0.6) continue;
          const ex = x - ob.x, ez = z - ob.z, d = Math.hypot(ex, ez);
          if (d >= R || d < 1e-6) continue;
          if (py >= ob.top + clr * 0.6 - 0.02) { y = ob.top + clr * 0.6; continue; }
          diag.rockPushes++;
          x = ob.x + (ex / d) * R; z = ob.z + (ez / d) * R;
        }
        for (let o = 0; o < boulders.length; o++) {
          const b = boulders[o], R = b.rh + clr * 0.6, vs = b.rh / b.rv;
          const ex = x - b.x, ey = (y - b.y) * vs, ez = z - b.z, d = Math.hypot(ex, ey, ez);
          if (d >= R || d < 1e-6) continue;
          diag.rockPushes++;
          const f = R / d; x = b.x + ex * f; z = b.z + ez * f; y = Math.max(b.y + (ey * f) / vs, floorH(x, z) + clr);
        }
        P[i3] = x; P[i3 + 1] = y; P[i3 + 2] = z;
        D[i3] = nx; D[i3 + 1] = ny; D[i3 + 2] = nz;
        PH[i] = PPH[i] + S.beat * (0.55 + 0.45 * v / SPD[i]) * DT;
      }
      diag.steps += N;
      if (PH[0] > 4096 * TAU) for (let i = 0; i < N; i++) PH[i] -= 4096 * TAU;
    }

    // settle the schools before the first frame, then remember that state as scene time zero
    let simK = Math.round(T_PRE * 60);
    while (simK < 0) simStep(++simK * DT);
    simStep(++simK * DT); // PP holds step 0, P holds step 1
    const snap = [P, D, PP, PD, PH, PPH, BEND, PBEND, ACC].map((a) => a.slice());
    const restore = () => { [P, D, PP, PD, PH, PPH, BEND, PBEND, ACC].forEach((a, i) => a.set(snap[i])); simK = 1; };

    const fishMeshes = sp.map((s) => {
      const g = keep(buildFishGeometry(THREE, s));
      const n = s.count;
      const aPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      const aDir = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      const aMisc = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      for (const a of [aPos, aDir, aMisc]) a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('iPos', aPos); g.setAttribute('iDir', aDir); g.setAttribute('iMisc', aMisc);
      g.instanceCount = n;
      const c = s.cols.map((v) => new THREE.Vector3(v[0], v[1], v[2]));
      const hEye = s.H * prof(s.eye[0], s.pk, s.tail, s.np);
      const m = mat({
        vertexShader: FISH_VERT, fragmentShader: FISH_FRAG, side: THREE.DoubleSide, defines: { PAT: s.pat },
        uniforms: { ...worldU(), uFlex: { value: new THREE.Vector3(s.flex[0], s.flex[1], 0) }, uA: { value: c[0] }, uB: { value: c[1] }, uC: { value: c[2] }, uD: { value: c[3] }, uEye: { value: new THREE.Vector4(s.eye[0], s.eye[1], hEye, s.eye[2]) } },
      });
      add(new THREE.Mesh(g, m), 1);
      return { s, aPos, aDir, aMisc };
    });
    const shA = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    const shD = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    {
      shA.setUsage(THREE.DynamicDrawUsage); shD.setUsage(THREE.DynamicDrawUsage);
      const base = keep(new THREE.PlaneGeometry(1, 1));
      const g = keep(new THREE.InstancedBufferGeometry());
      g.setIndex(base.index); g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv);
      g.setAttribute('iSh', shA); g.setAttribute('iSd', shD);
      g.instanceCount = N;
      add(new THREE.Mesh(g, mat({ vertexShader: SHADOW_VERT, fragmentShader: SHADOW_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })), 2);
    }
    function writeShadows() {
      const a = shA.array, d = shD.array;
      let o = 0;
      for (const f of fishMeshes) {
        const p = f.aPos.array, dir = f.aDir.array, n = f.s.count;
        for (let i = 0; i < n; i++, o++) {
          const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
          const h = Math.max(0, y - floorH(x, z));
          const sx = x - 0.35 * h, sz = z - 0.32 * h;
          const k = clamp(1 - h / 6.5, 0, 1);
          a[o * 4] = sx; a[o * 4 + 1] = floorH(sx, sz) + 0.035; a[o * 4 + 2] = sz; a[o * 4 + 3] = k * Math.sqrt(k);
          const dx = dir[i * 3], dz = dir[i * 3 + 2], l = Math.hypot(dx, dz) || 1;
          d[o * 3] = dx / l; d[o * 3 + 1] = dz / l; d[o * 3 + 2] = f.s.scale * (1 + h * 0.16);
        }
      }
      shA.needsUpdate = true; shD.needsUpdate = true;
    }
    function writeFish(alpha) {
      for (const f of fishMeshes) {
        const { s } = f, p = f.aPos.array, d = f.aDir.array, m = f.aMisc.array;
        for (let i = s.i0, o = 0; i < s.i1; i++, o++) {
          const i3 = i * 3, o3 = o * 3, o4 = o * 4;
          p[o3] = PP[i3] + (P[i3] - PP[i3]) * alpha; p[o3 + 1] = PP[i3 + 1] + (P[i3 + 1] - PP[i3 + 1]) * alpha; p[o3 + 2] = PP[i3 + 2] + (P[i3 + 2] - PP[i3 + 2]) * alpha;
          let x = PD[i3] + (D[i3] - PD[i3]) * alpha, y = PD[i3 + 1] + (D[i3 + 1] - PD[i3 + 1]) * alpha, z = PD[i3 + 2] + (D[i3 + 2] - PD[i3 + 2]) * alpha;
          const l = Math.hypot(x, y, z) || 1;
          d[o3] = x / l; d[o3 + 1] = y / l; d[o3 + 2] = z / l;
          m[o4] = PPH[i] + (PH[i] - PPH[i]) * alpha; m[o4 + 1] = SC[i]; m[o4 + 2] = PBEND[i] + (BEND[i] - PBEND[i]) * alpha; m[o4 + 3] = TINT[i];
        }
        f.aPos.needsUpdate = true; f.aDir.needsUpdate = true; f.aMisc.needsUpdate = true;
      }
    }

    // ------------------------------------------------------------------------- rays, bubbles, motes
    {
      const rr = stream('rays');
      const n = quality === 'low' ? 7 : quality === 'high' ? 14 : 11;
      const base = keep(new THREE.PlaneGeometry(1, 1, 1, 1));
      const a = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const z = -8.5 + (13.5 * (i + rr() * 0.6)) / n;
        a.set([(rr() - 0.5) * 20 + 1.5, z, 5.5 + rr() * 5.5, rr() * 10], i * 4);
      }
      const m = mat({ vertexShader: RAY_VERT, fragmentShader: RAY_FRAG, uniforms: { uTime: U.uTime, uCaus: U.uCaus }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide });
      add(new THREE.Mesh(instanced(base, { iRay: [a, 4] }, n), m), 5);
    }
    let bubbleCount = 0;
    {
      const br = stream('bubbles');
      const vents = [];
      const nearCol = (c, off) => ({ x: c.x + off * flip, z: c.z + 1.4 });
      vents.push(nearCol(columns[0], 1.9), nearCol(columns[8], -2.2));
      vents.push({ x: flip * (-1.5 + br() * 3), z: -0.8 + br() * 2.5 });
      if (boulders[0]) vents.push({ x: boulders[0].x + 0.4, z: boulders[0].z + boulders[0].r + 0.3 });
      const per = Math.round(34 * Q);
      const pos = [], r = [], dir = [];
      for (const v of vents) {
        const y0 = floorH(v.x, v.z) + 0.02;
        for (let i = 0; i < per; i++) {
          pos.push(v.x + (br() - 0.5) * 0.25, y0, v.z + (br() - 0.5) * 0.25);
          const big = br() < 0.18;
          r.push(br(), 0.75 + br() * 0.55 + (big ? 0.25 : 0), big ? 0.065 + br() * 0.04 : 0.022 + br() * 0.032, br());
          dir.push((br() - 0.5) * 0.7, (br() - 0.5) * 0.7);
        }
      }
      bubbleCount = pos.length / 3;
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aR', new THREE.Float32BufferAttribute(r, 4));
      g.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 2));
      add(new THREE.Points(g, mat({ vertexShader: BUB_VERT, fragmentShader: BUB_FRAG, uniforms: { uTime: U.uTime, uPx: U.uPx }, transparent: true, depthWrite: false })), 6);
    }
    {
      const mr = stream('motes');
      const n = Math.round(260 * Q), pos = [], r = [];
      for (let i = 0; i < n; i++) {
        pos.push((mr() - 0.5) * 26, 0.3 + mr() * 7, -8 + mr() * 17);
        r.push(mr(), mr(), 0.012 + mr() * 0.022);
      }
      const g = keep(new THREE.BufferGeometry());
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aR', new THREE.Float32BufferAttribute(r, 3));
      add(new THREE.Points(g, mat({ vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, uniforms: { uTime: U.uTime, uPx: U.uPx }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor })), 7);
    }

    // ----------------------------------------------------------------------------------- camera, loop
    const cr = stream('camera');
    const camPh = [cr() * TAU, cr() * TAU, cr() * TAU, cr() * TAU];
    const target = new THREE.Vector3();
    let lift = 0;
    function setCamera(t) {
      camera.position.set(
        Math.sin(t * 0.043 + camPh[0]) * 1.7 + Math.sin(t * 0.017 + camPh[1]) * 0.8,
        3.15 + Math.sin(t * 0.031 + camPh[2]) * 0.40,
        12.6 + Math.sin(t * 0.037 + camPh[3]) * 0.9,
      );
      target.set(Math.sin(t * 0.027 + camPh[1]) * 0.9, 3.0 + lift + Math.sin(t * 0.023 + camPh[0]) * 0.25, -1.0);
      camera.lookAt(target);
      camera.updateMatrixWorld();
    }
    const size = new THREE.Vector2();
    function layout(w, h) {
      const aspect = w / Math.max(1, h);
      camera.aspect = aspect;
      const tv = Math.tan((38 * Math.PI) / 360);
      camera.fov = (Math.min(Math.atan(aspect < 1.35 ? (tv * 1.35) / aspect : tv), 0.60) * 360) / Math.PI;
      lift = clamp(1.35 - aspect, 0, 1) * 2.2;
      camera.updateProjectionMatrix();
      renderer.getDrawingBufferSize(size);
      U.uRes.value.set(Math.max(1, size.x), Math.max(1, size.y));
      U.uPx.value = size.y / (2 * Math.tan((camera.fov * Math.PI) / 360));
    }
    layout(canvas.width || 960, canvas.height || 540);

    function renderScene(T) {
      const x = T * 60;
      let k = Math.floor(x + 1e-4), alpha = x - k;
      if (alpha < 1e-3) { alpha = 0; T = k / 60; }
      if (k + 1 < simK) restore();
      let guard = 0;
      while (simK < k + 1) { simStep(++simK * DT); if (++guard > 100000) break; }
      writeFish(alpha);
      writeShadows();
      U.uTime.value = T;
      U.uCausTime.value = ctx.reducedMotion ? T * 1.5 : T;
      setCamera(T);
      renderer.setRenderTarget(causRT);
      renderer.render(causMesh, causCam);
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    }

    setCamera(0);
    writeFish(0);
    writeShadows();
    renderer.setRenderTarget(causRT);
    renderer.compile(causMesh, causCam);
    renderer.setRenderTarget(null);
    await renderer.compileAsync(scene, camera);

    let handle = 0, t0 = 0, sceneMs = 0, lastNow = 0, running = false, disposed = false;
    const frame = (now) => {
      handle = 0;
      if (!running) return;
      if (now - lastNow > 250) t0 += now - lastNow - 50; // a stall: don't fast-forward the tank
      lastNow = now;
      sceneMs = Math.max(sceneMs, now - t0);
      renderScene((sceneMs / 1000) * timeScale);
      handle = ctx.clock.requestFrame(frame);
    };

    return {
      start() {
        if (running || disposed) return;
        running = true;
        lastNow = ctx.clock.now();
        t0 = lastNow - sceneMs;
        handle = ctx.clock.requestFrame(frame);
      },
      stop() {
        running = false;
        if (handle) ctx.clock.cancelFrame(handle);
        handle = 0;
      },
      resize(w, h) {
        renderer.setSize(w, h, false);
        layout(w, h);
      },
      renderAt(seconds) {
        sceneMs = Math.max(0, seconds) * 1000;
        restore();
        renderScene((sceneMs / 1000) * timeScale);
      },
      stats() {
        return { quality, fish: N, species: sp.map((s) => `${s.key}:${s.count}`), plants: plantCount, bubbles: bubbleCount, columns: columns.length, boulders: boulders.length, reducedMotion: !!ctx.reducedMotion, sim: { ...diag } };
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        running = false;
        if (handle) ctx.clock.cancelFrame(handle);
        handle = 0;
        scene.clear();
        for (const d of disposables) d.dispose();
        disposables.length = 0;
        renderer.setRenderTarget(null);
        renderer.dispose();
      },
    };
  },
};
