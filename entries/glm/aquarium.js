// Aquarium screensaver for Lull. Original design: six species of procedural fish
// schooling with boid rules, over a rippled sand floor with kelp, rocks, bubbles,
// caustics, light shafts and depth fog. Everything is derived from ctx.seed.

const TANK_WIDE = 7.4;
const TANK = { x: TANK_WIDE, yMin: 0.95, yMax: 7.7, zMin: -3.3, zMax: 2.5, water: 9.4 };
const STEP = 1 / 60;

/* ---------------------------------------------------------------- seeded random */

function mulberry32(a) {
    return () => {
        a |= 0; a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function stream(seed, name) {
    let h = seed | 0;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 3432918353) ^ (h >>> 13);
    return mulberry32(h ^ 0x9e3779b9);
}

/* deterministic lattice value noise (CPU side) */
function makeNoise(seed) {
    const g = (x, y, z) => {
        let h = (Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2246822519) ^ seed) | 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const s = (t) => t * t * (3 - 2 * t);
    const n2 = (x, y) => {
        const xi = Math.floor(x), yi = Math.floor(y), fx = s(x - xi), fy = s(y - yi);
        const a = g(xi, yi, 0), b = g(xi + 1, yi, 0), c = g(xi, yi + 1, 0), d = g(xi + 1, yi + 1, 0);
        return a + (b - a) * fx + (c + a - b - a) * fx * fy + (d - c) * fx * fy;
    };
    const n3 = (x, y, z) => {
        const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
        const fx = s(x - xi), fy = s(y - yi), fz = s(z - zi);
        const l = (a, b, t) => a + (b - a) * t;
        const v = (dx, dy, dz) => g(xi + dx, yi + dy, zi + dz);
        return l(
            l(l(v(0, 0, 0), v(1, 0, 0), fx), l(v(0, 1, 0), v(1, 1, 0), fx), fy),
            l(l(v(0, 0, 1), v(1, 0, 1), fx), l(v(0, 1, 1), v(1, 1, 1), fx), fy), fz);
    };
    return { n2, n3 };
}

/* ---------------------------------------------------------------- shared GLSL */

const GLSL_NOISE = /* glsl */`
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;

const GLSL_WATER = /* glsl */`
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSky;
uniform vec3 uSun;
uniform float uWaterH;
uniform float uFog;
uniform float uFogP;
uniform float uTime;

float causticLayer(vec2 p, float t){
    vec2 q = p + 0.55 * vec2(sin(p.y * 0.9 + t * 0.8), cos(p.x * 0.8 - t * 0.6));
    float a = sin(q.x * 1.7 + t * 0.9) + sin(q.y * 1.3 - t * 0.7) + sin((q.x - q.y) * 0.9 + t * 0.5);
    float b = sin(q.x * 1.1 - t * 0.6) + sin(q.y * 1.5 + t * 0.8) + sin((q.x + q.y) * 1.2 - t * 0.4);
    float v = 1.0 - abs(a * b) * 0.155;
    return pow(clamp(v, 0.0, 1.0), 7.0);
}
float caustics(vec2 p, float t){
    float c = causticLayer(p, t);
    c += 0.72 * causticLayer(p * 1.41 + vec2(3.1, 1.7), t * 1.23 + 2.0);
    c += 0.5 * causticLayer(p * 0.63 - vec2(1.3, 2.2), t * 0.81 + 4.0);
    return c;
}
vec3 waterAt(float y){ return mix(uDeep, uShallow, pow(clamp(y / uWaterH, 0.0, 1.0), 1.2)); }
float fogF(float dist){ return clamp(1.0 - exp(-pow(dist * uFog, uFogP)), 0.0, 0.97); }
vec3 applyFog(vec3 col, vec3 world){
    float d = distance(world, cameraPosition);
    return mix(col, waterAt(world.y), fogF(d));
}
float depthLight(vec3 world){ return 0.6 + 0.4 * smoothstep(0.0, uWaterH * 0.85, world.y); }
`;

/* ---------------------------------------------------------------- fish geometry */

// Body of revolution-ish profile: u = 0 nose .. 1 tail base. Fins are flat fans.
function buildFish(d, THREE) {
    const L = d.L, H = d.H, P = d.prof;
    const NS = d.seg || 20, NR = d.rings || 12;
    let gmax = 0;
    for (let i = 1; i < 200; i++) gmax = Math.max(gmax, Math.pow(i / 200, P.a) * Math.pow(1 - i / 200, P.b));
    const prof = (u) => Math.pow(Math.pow(Math.max(u, 1e-4), P.a) * Math.pow(Math.max(1 - u, 1e-4), P.b) / gmax, P.c);
    const halfH = (u) => H * prof(u);
    const halfW = (u) => halfH(u) * d.W * (0.55 + 0.45 * Math.sin(Math.PI * u));
    const yc = (u) => -(d.sag || 0) * Math.sin(Math.PI * u);
    const posX = (u) => L * (0.5 - u);

    const pos = [], uv = [], fin = [], idx = [];
    for (let i = 1; i < NS; i++) {
        const u = i / NS, h = halfH(u), w = halfW(u), x = posX(u), y0 = yc(u);
        for (let j = 0; j < NR; j++) {
            const a = (j / NR) * Math.PI * 2;
            pos.push(x, y0 + h * Math.sin(a), w * Math.cos(a));
            uv.push(u, j / NR); fin.push(0, 0);
        }
    }
    const nose = pos.length / 3; pos.push(L / 2, yc(0), 0); uv.push(0, 0.25); fin.push(0, 0);
    const tail = pos.length / 3; pos.push(-L / 2, yc(1), 0); uv.push(1, 0.25); fin.push(0, 0);
    const R = (i) => i * NR;
    for (let j = 0; j < NR; j++) idx.push(nose, R(0) + ((j + 1) % NR), R(0) + j);
    for (let i = 0; i < NS - 2; i++) for (let j = 0; j < NR; j++) {
        const a = R(i) + j, b = R(i) + ((j + 1) % NR), c = R(i + 1) + ((j + 1) % NR), e = R(i + 1) + j;
        idx.push(a, c, e, a, b, c);
    }
    for (let j = 0; j < NR; j++) idx.push(tail, R(NS - 2) + j, R(NS - 2) + ((j + 1) % NR));

    const push = (x, y, z, u, r, across) => { pos.push(x, y, z); uv.push(u, r); fin.push(1, across); return pos.length / 3 - 1; };
    const LEN = { fork: (q) => 0.55 + 0.45 * Math.pow(q, 1.2), fan: (q) => 0.8 + 0.2 * (1 - q * q), pin: (q) => 1 - 0.22 * q,
        round: (q) => 0.72 + 0.28 * Math.sqrt(1 - q * q), trail: (q) => 0.42 + 1.15 * Math.pow(q, 1.4), veil: (q) => 0.5 + 0.62 * q };
    // caudal fin
    const C = d.caudal, A = C.angle || 0.72, NF = 11, ped = Math.max(halfH(0.97), 0.012), mid = (NF - 1) / 2;
    const rim = [];
    for (let k = 0; k < NF; k++) {
        const q = Math.abs(k - mid) / mid, ph = (1 - 2 * k / (NF - 1)) * A, len = C.len * L * LEN[C.shape](q);
        rim.push(push(-L / 2 + 0.02 * L - Math.cos(ph) * len, Math.sin(ph) * len, 0, 1, 1, k / (NF - 1)));
    }
    const inT = push(-L / 2 + 0.04 * L, ped, 0, 1, 0, 0.2), inB = push(-L / 2 + 0.04 * L, -ped, 0, 1, 0, 0.8);
    for (let k = 0; k < NF - 1; k++) idx.push(k < mid ? inT : inB, rim[k], rim[k + 1]);
    idx.push(inT, rim[mid], inB);

    // dorsal and anal fins: strips along the back / belly
    const strip = (up, F) => {
        const N = 7, base = [], edge = [];
        const SHAPE = { sail: (s) => Math.pow(Math.sin(Math.PI * s), 0.6), round: (s) => Math.sin(Math.PI * s),
            long: (s) => Math.pow(Math.sin(Math.PI * s), 0.55), spiny: (s) => 1 - 0.55 * s };
        for (let i = 0; i <= N; i++) {
            const s = i / N, u = F.a + (F.b - F.a) * s, h = halfH(u), x = posX(u), y0 = yc(u) + up * (h - 0.012);
            base.push(push(x, y0, 0, u, 0, s));
            const e = F.h * L * SHAPE[F.shape](s) * (F.jag ? 1 + 0.12 * Math.sin(s * 38) : 1);
            edge.push(push(x - F.sweep * L * s, y0 + up * e, 0, u, 1, s));
        }
        for (let i = 0; i < N; i++) idx.push(base[i], edge[i], base[i + 1], edge[i], edge[i + 1], base[i + 1]);
    };
    if (d.dorsal) strip(1, d.dorsal);
    if (d.anal) strip(-1, d.anal);
    // pectoral fins, one each side
    if (d.pectoral) {
        const u = d.pectoral.u || 0.2, w = halfW(u), x = posX(u), y = yc(u) - halfH(u) * 0.15, s = d.pectoral.len * L;
        for (const side of [1, -1]) {
            const a = push(x, y, side * w * 0.9, u, 0, 0);
            const b = push(x - s * 0.55, y - s * 0.55, side * (w + s * 0.38), u, 1, 1);
            const c = push(x - s * 0.95, y - s * 0.05, side * (w + s * 0.2), u, 1, 0);
            if (side > 0) idx.push(a, c, b); else idx.push(a, b, c);
        }
    }
    // long pelvic streamers
    if (d.pelvic) {
        const u = 0.34, x = posX(u), y = yc(u) - halfH(u) + 0.01, s = d.pelvic * L;
        for (const side of [1, -1]) {
            const a = push(x, y, side * 0.012, u, 0, 0), b = push(x + 0.05 * L, y, side * 0.012, u, 0, 1);
            const c = push(x - s * 0.72, y - s * 0.62, side * 0.03, u, 1, 0.5);
            idx.push(a, c, b);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aFin', new THREE.Float32BufferAttribute(fin, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
}

/* ---------------------------------------------------------------- fish shader */

const FISH_VERT = /* glsl */`
uniform float uPivot; uniform float uFlutter;
attribute vec2 aFlex;
attribute vec2 aFin;
varying vec3 vWorld; varying vec3 vN; varying vec3 vLocal; varying vec2 vUv; varying float vFin; varying float vAcross;
void main(){
    vLocal = position; vUv = uv; vFin = aFin.x; vAcross = aFin.y;
    vec3 p = position;
    float w = smoothstep(0.22, 1.0, uv.x);
    float th = aFlex.y * w * sin(aFlex.x - uv.x * 2.8);
    p.z += (p.x - uPivot) * th;
    p.z += aFin.x * aFin.y * sin(aFlex.x * 0.5 + uv.x * 6.0) * uFlutter;
    vec3 n = normal;
    n = vec3(n.x + n.z * th, n.y, n.z - n.x * th);
    vec4 wp = instanceMatrix * vec4(p, 1.0);
    wp = modelMatrix * wp;
    vWorld = wp.xyz;
    vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FISH_FRAG = (mark) => /* glsl */`
${GLSL_WATER}${GLSL_NOISE}
uniform vec3 uLight; uniform vec3 uFinCol; uniform vec3 uIris; uniform vec3 uEyeC; uniform float uEyeR;
varying vec3 vWorld; varying vec3 vN; varying vec3 vLocal; varying vec2 vUv; varying float vFin; varying float vAcross;
vec3 fishColor(){
${mark}
    return col;
}
void main(){
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 col = fishColor();
    float dz = abs(vLocal.z) - uEyeC.z;
    vec3 e = vec3(vLocal.x - uEyeC.x, vLocal.y - uEyeC.y, dz);
    float de = length(e);
    float iris = 1.0 - smoothstep(uEyeR * 0.92, uEyeR * 1.25, de);
    float pupil = 1.0 - smoothstep(uEyeR * 0.6, uEyeR * 0.95, de);
    col = mix(col, uIris, iris);
    col = mix(col, vec3(0.015, 0.02, 0.03), pupil);
    float glint = 1.0 - smoothstep(0.0, uEyeR * 0.32, length(e.xy - vec2(uEyeR * 0.3, uEyeR * 0.3)));
    col = mix(col, vec3(1.0), glint * 0.9);

    float radial = vUv.y;
    col = mix(col, uFinCol, vFin * 0.5);
    col *= 1.0 - vFin * 0.2 * (0.5 + 0.5 * sin(vAcross * 44.0));
    col = mix(col, col * 0.86 + 0.14 * uFinCol, vFin * smoothstep(0.55, 1.0, radial));

    float ndl = dot(N, uLight);
    float diff = mix(max(ndl, 0.0), abs(ndl) * 0.85 + 0.15, vFin);
    float shade = 0.5 + 0.5 * diff;
    float dl = depthLight(vWorld);
    vec3 H = normalize(uLight + V);
    float spec = pow(max(dot(N, H), 0.0), 42.0) * (1.0 - vFin * 0.7);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    vec3 lit = col * shade * dl;
    lit += uSky * fres * 0.4 * dl;
    lit += uSun * spec * 0.4 * dl;
    lit += uSun * caustics(vWorld.xz * 0.85, uTime) * 0.14 * max(N.y, 0.0) * dl;
    gl_FragColor = vec4(applyFog(lit, vWorld), 1.0);
}`;

/* markings: each species has its own fragment shader */
const SPECIES = [
    { // ribbon tetra: slim silver schooling fish with a coral lateral ribbon
        name: 'ribbon', tight: true, L: 0.82, H: 0.19, W: 0.5, prof: { a: 0.5, b: 1.0, c: 0.72 }, seg: 18, rings: 10,
        caudal: { shape: 'fork', len: 0.34, angle: 0.72 }, dorsal: { a: 0.5, b: 0.72, h: 0.16, shape: 'round', sweep: 0.1 },
        anal: { a: 0.56, b: 0.78, h: 0.11, shape: 'round', sweep: 0.08 }, pectoral: { len: 0.13 },
        eye: [0.36, 0.03, 0.045], finCol: [1.0, 0.66, 0.42], iris: [0.85, 0.6, 0.3],
        mark: /* glsl */`
            float fy = vLocal.y * 5.2;
            vec3 col = mix(vec3(0.95, 0.98, 0.98), vec3(0.4, 0.55, 0.66), smoothstep(-0.1, 0.8, fy));
            float st = exp(-pow((vLocal.y - 0.02) * 11.0, 2.0));
            col = mix(col, vec3(1.0, 0.5, 0.2), st * 0.95);
            col = mix(col, vec3(0.14, 0.2, 0.3), smoothstep(0.75, 1.1, fy) * 0.55);`,
        count: [26, 52, 84], speed: 1.55, turn: 2.6, range: 1.5, coh: 1.0, ali: 1.4, sep: 2.6, zone: [1.6, 7.2], tail: 13, amp: 0.2,
    },
    { // sun disc: tall amber disc with soft bars and sail fins
        name: 'sun', size: 0.72, L: 1.3, H: 0.72, W: 0.2, prof: { a: 0.62, b: 0.62, c: 0.52 }, seg: 20, rings: 14, sag: 0.05,
        caudal: { shape: 'pin', len: 0.26, angle: 0.62 }, dorsal: { a: 0.22, b: 0.8, h: 0.42, shape: 'sail', sweep: 0.16 },
        anal: { a: 0.3, b: 0.84, h: 0.38, shape: 'sail', sweep: 0.14 }, pectoral: { len: 0.12 },
        eye: [0.5, 0.12, 0.075], finCol: [0.98, 0.62, 0.2], iris: [0.75, 0.3, 0.1],
        mark: /* glsl */`
            float fy = vLocal.y / 0.72;
            float fx = vLocal.x / 1.3;
            vec3 col = mix(vec3(1.0, 0.95, 0.82), vec3(0.98, 0.64, 0.14), smoothstep(-0.9, 0.4, fy));
            col = mix(col, vec3(0.8, 0.34, 0.08), smoothstep(0.55, 1.1, abs(fy)) * 0.8);
            float bar = pow(0.5 + 0.5 * sin(fx * 15.5 + 1.3), 7.0);
            col = mix(col, vec3(0.32, 0.13, 0.05), bar * 0.62 * (1.0 - vFin * 0.5));
            col = mix(col, vec3(1.0, 0.98, 0.9), vFin * smoothstep(0.7, 1.0, vUv.y) * 0.5);`,
        count: [3, 5, 8], speed: 0.85, turn: 1.5, range: 2.0, coh: 0.8, ali: 1.0, sep: 2.2, zone: [2.4, 6.6], tail: 7, amp: 0.16,
    },
    { // moon angel: pearl body, black bars through long trailing fins
        name: 'moon', size: 0.72, L: 1.05, H: 0.56, W: 0.11, prof: { a: 0.6, b: 0.75, c: 0.6 }, seg: 18, rings: 10, sag: 0.03,
        caudal: { shape: 'trail', len: 0.3, angle: 0.95 }, dorsal: { a: 0.3, b: 0.74, h: 0.62, shape: 'long', sweep: 0.34 },
        anal: { a: 0.4, b: 0.8, h: 0.6, shape: 'long', sweep: 0.3 }, pectoral: { len: 0.1 }, pelvic: 0.4,
        eye: [0.4, 0.1, 0.035], finCol: [0.55, 0.62, 0.66], iris: [0.9, 0.85, 0.55],
        mark: /* glsl */`
            float fy = vLocal.y / 0.56;
            float fx = vLocal.x / 1.05;
            vec3 col = mix(vec3(0.96, 0.97, 0.94), vec3(0.5, 0.62, 0.68), smoothstep(-0.6, 1.0, fy));
            col *= 0.9 + 0.1 * vnoise(vLocal.xy * 9.0);
            float b = 0.0;
            b = max(b, 1.0 - smoothstep(0.05, 0.075, abs(fx - 0.27)));
            b = max(b, 1.0 - smoothstep(0.045, 0.07, abs(fx - 0.02)));
            b = max(b, 1.0 - smoothstep(0.035, 0.065, abs(fx - 0.36)));
            b = max(b, 1.0 - smoothstep(0.045, 0.07, abs(fx + 0.2)));
            col = mix(col, vec3(0.04, 0.05, 0.06), min(b, 1.0));
            col = mix(col, vec3(0.09, 0.12, 0.14), vFin * smoothstep(0.3, 1.0, vUv.y) * 0.6);
            `,
        count: [2, 3, 5], speed: 0.7, turn: 1.2, range: 2.2, coh: 0.5, ali: 0.6, sep: 2.4, zone: [2.0, 6.9], tail: 6, amp: 0.17,
    },
    { // copper carp: chunky orange fish, mottled, flowing tail, white fin tips
        name: 'copper', size: 0.8, L: 1.5, H: 0.44, W: 0.62, prof: { a: 0.55, b: 0.85, c: 0.62 }, seg: 20, rings: 14, sag: 0.07,
        caudal: { shape: 'veil', len: 0.42, angle: 0.78 }, dorsal: { a: 0.36, b: 0.78, h: 0.3, shape: 'round', sweep: 0.1 },
        anal: { a: 0.5, b: 0.8, h: 0.22, shape: 'round', sweep: 0.08 }, pectoral: { len: 0.16 },
        eye: [0.53, 0.1, 0.07], finCol: [1.0, 0.62, 0.3], iris: [0.95, 0.8, 0.35],
        mark: /* glsl */`
            float fy = vLocal.y / 0.44;
            vec3 col = mix(vec3(1.0, 0.9, 0.74), vec3(0.95, 0.46, 0.13), smoothstep(-0.85, 0.5, fy));
            float n = vnoise(vLocal.xy * 4.2 + vLocal.z * 5.0) * 0.65 + vnoise(vLocal.xy * 11.0 - 3.0) * 0.35;
            float blot = smoothstep(0.5, 0.64, n);
            col = mix(col, vec3(0.6, 0.19, 0.05), blot * 0.8 * smoothstep(-0.9, -0.2, fy));
            col = mix(col, vec3(1.0, 0.97, 0.9), vFin * smoothstep(0.62, 1.0, vUv.y) * 0.85);`,
        count: [3, 6, 9], speed: 0.95, turn: 1.7, range: 1.9, coh: 0.7, ali: 0.9, sep: 2.6, zone: [1.5, 6.4], tail: 8, amp: 0.15,
    },
    { // violet blade: flat indigo oval, black palette stroke, coral tail
        name: 'blade', size: 0.8, L: 1.15, H: 0.5, W: 0.13, prof: { a: 0.7, b: 0.55, c: 0.5 }, seg: 20, rings: 12, sag: 0.04,
        caudal: { shape: 'pin', len: 0.3, angle: 0.7 }, dorsal: { a: 0.2, b: 0.86, h: 0.2, shape: 'sail', sweep: 0.05 },
        anal: { a: 0.28, b: 0.88, h: 0.2, shape: 'sail', sweep: 0.05 }, pectoral: { len: 0.11 },
        eye: [0.43, 0.1, 0.04], finCol: [1.0, 0.44, 0.3], iris: [0.9, 0.9, 1.0],
        mark: /* glsl */`
            float fy = vLocal.y / 0.5;
            float fx = vLocal.x / 1.15;
            vec3 col = mix(vec3(0.62, 0.7, 0.99), vec3(0.2, 0.25, 0.8), smoothstep(-0.6, 0.95, fy));
            float t = clamp((0.28 - fx) / 0.7, 0.0, 1.0);
            float d = abs(fy - (0.22 + 0.36 * t));
            float band = (1.0 - smoothstep(0.1, 0.2, d)) * step(-0.36, fx) * (1.0 - vFin);
            col = mix(col, vec3(0.03, 0.04, 0.09), band);
            col = mix(col, vec3(1.0, 0.46, 0.32), smoothstep(-0.4, -0.48, fx) * 0.9 + vFin * 0.45);
            col = mix(col, vec3(0.03, 0.04, 0.09), vFin * (1.0 - smoothstep(-0.4, -0.47, fx)) * 0.55);`,
        count: [3, 5, 8], speed: 1.05, turn: 1.9, range: 1.8, coh: 0.9, ali: 1.1, sep: 2.6, zone: [1.8, 6.8], tail: 9, amp: 0.17,
    },
    { // glass loach: near-transparent bottom dweller with dark dashes
        name: 'glass', tight: true, L: 1.0, H: 0.1, W: 0.6, prof: { a: 0.45, b: 0.9, c: 0.7 }, seg: 18, rings: 10,
        caudal: { shape: 'fork', len: 0.3, angle: 0.6 }, dorsal: { a: 0.5, b: 0.66, h: 0.14, shape: 'round', sweep: 0.06 },
        anal: { a: 0.6, b: 0.78, h: 0.1, shape: 'round', sweep: 0.05 }, pectoral: { len: 0.08 },
        eye: [0.38, 0.0, 0.025], finCol: [0.75, 0.88, 0.84], iris: [0.5, 0.6, 0.6],
        mark: /* glsl */`
            float fy = vLocal.y * 9.0;
            float fx = vLocal.x / 1.0;
            vec3 col = mix(vec3(0.88, 0.96, 0.92), vec3(0.56, 0.72, 0.7), smoothstep(0.0, 0.9, fy));
            float s = pow(0.5 + 0.5 * sin(fx * 42.0), 10.0) * exp(-pow(fy * 2.6, 2.0));
            col = mix(col, vec3(0.1, 0.15, 0.17), s);
            col = mix(col, vec3(0.1, 0.15, 0.17), smoothstep(-0.46, -0.5, fx) * 0.6);`,
        count: [4, 7, 11], speed: 0.75, turn: 2.2, range: 1.4, coh: 0.7, ali: 1.0, sep: 3.0, zone: [1.05, 2.5], tail: 12, amp: 0.24,
    },
];

/* ---------------------------------------------------------------- species sim */

function makeSchool(sp, n, rng, rocks) {
    const p = new Float32Array(n * 3), v = new Float32Array(n * 3), flex = new Float32Array(n * 2), meta = new Float32Array(n * 4);
    const z0 = sp.zone;
    for (let i = 0; i < n; i++) {
        // each school starts as one loose cluster
        const cx = (rng() - 0.5) * 8, cy = z0[0] + rng() * (z0[1] - z0[0]), cz = TANK.zMin + 0.8 + rng() * (TANK.zMax - TANK.zMin - 1.4);
        const spread = sp.tight ? 3.5 : 5.5;
        p[i * 3] = cx + (rng() - 0.5) * spread; p[i * 3 + 1] = cy + (rng() - 0.5) * (sp.tight ? 1.2 : 2.2); p[i * 3 + 2] = cz + (rng() - 0.5) * 1.6;
        const a = rng() * Math.PI * 2;
        v[i * 3] = Math.cos(a) * sp.speed; v[i * 3 + 1] = 0; v[i * 3 + 2] = Math.sin(a) * sp.speed * 0.4;
        meta[i * 4] = rng() * Math.PI * 2;                 // wander phase
        meta[i * 4 + 1] = (0.85 + rng() * 0.3) * (sp.size || 1);   // scale
        meta[i * 4 + 2] = 0.4 + rng() * 0.6;                // speed temperament
        meta[i * 4 + 3] = 0;                               // bank
        flex[i * 2] = rng() * Math.PI * 2;
    }
    return { sp, n, p, v, flex, meta, rocks, p0: p.slice(), v0: v.slice(), f0: flex.slice(), m0: meta.slice() };
}

const boundX = (z) => TANK.x - 0.34 * (z - TANK.zMin);

function stepSchool(s, dt, t) {
    const { sp, n, p, v, flex, meta, rocks } = s;
    const R2 = sp.range * sp.range, Rs = sp.range * 0.32, Rs2 = Rs * Rs;
    const m = 1.3, kWall = 4.5 * sp.speed;
    const acc = 2.2 * sp.speed;
    for (let i = 0; i < n; i++) {
        const ix = i * 3, x = p[ix], y = p[ix + 1], z = p[ix + 2];
        let cx = 0, cy = 0, cz = 0, ax = 0, ay = 0, az = 0, sx = 0, sy = 0, sz = 0, cnt = 0;
        for (let j = 0; j < n; j++) {
            if (j === i) continue;
            const jx = j * 3, dx = p[jx] - x, dy = p[jx + 1] - y, dz = p[jx + 2] - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > R2) continue;
            cnt++; cx += p[jx]; cy += p[jx + 1]; cz += p[jx + 2]; ax += v[jx]; ay += v[jx + 1]; az += v[jx + 2];
            if (d2 < Rs2) { const w = 1 / (d2 + 0.03); sx -= dx * w; sy -= dy * w; sz -= dz * w; }
        }
        let fx = 0, fy = 0, fz = 0;
        if (cnt) {
            const inv = 1 / cnt;
            fx += ((cx * inv - x) * sp.coh + (ax * inv - v[ix]) * sp.ali) * 0.9 - sx * sp.sep * 0.25;
            fy += ((cy * inv - y) * sp.coh + (ay * inv - v[ix + 1]) * sp.ali * 0.9) - sy * sp.sep * 0.25;
            fz += ((cz * inv - z) * sp.coh + (az * inv - v[ix + 2]) * sp.ali * 0.9) - sz * sp.sep * 0.25;
        }
        // gentle wander and a soft pull toward the species' preferred depth
        const w = t * 0.3 + meta[i * 4];
        fx += Math.cos(w * 0.9) * 0.5 * sp.speed; fy += Math.sin(w * 1.3) * 0.2 * sp.speed; fz += Math.sin(w * 0.7) * 0.4 * sp.speed;
        fy += ((sp.zone[0] + sp.zone[1]) * 0.5 - y) * 0.07 * sp.speed;
        // walls: soft push, growing toward the glass
        const bx = boundX(z);
        const wall = (d) => { const q = 1 - d / m; return q > 0 ? q * q : 0; };
        fx -= wall(bx - x) * kWall; fx += wall(x + bx) * kWall;
        fy -= wall(TANK.yMax - y) * kWall; fy += wall(y - TANK.yMin) * kWall;
        fz -= wall(TANK.zMax - z) * kWall; fz += wall(z - TANK.zMin) * kWall;
        // obstacles: rocks ahead and overlap
        for (let r = 0; r < rocks.length; r += 4) {
            const rx = rocks[r], ry = rocks[r + 1], rz = rocks[r + 2], rr = rocks[r + 3];
            const dx = x - rx, dy = y - ry, dz = z - rz, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-4;
            const reach = rr + 1.1;
            if (d < reach) { const q = (1 - d / reach) * kWall * 1.4 / d; fx += dx * q; fy += dy * q; fz += dz * q; }
        }
        const al = Math.sqrt(fx * fx + fy * fy + fz * fz);
        if (al > acc) { const q = acc / al; fx *= q; fy *= q; fz *= q; }
        // steer: turn the heading toward the desired direction at a bounded rate
        let vx = v[ix], vy = v[ix + 1], vz = v[ix + 2];
        let dx = vx + fx * dt * 1.1, dy = vy + fy * dt * 1.1, dz = vz + fz * dt * 1.1;
        let dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        dx /= dl; dy /= dl; dz /= dl;
        let vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
        vx /= vl; vy /= vl; vz /= vl;
        let c = vx * dx + vy * dy + vz * dz;
        const maxTurn = sp.turn * dt;
        let turn = 0;
        if (c < Math.cos(maxTurn)) {
            const s0 = Math.sqrt(Math.max(1 - c * c, 1e-6));
            const ct = Math.cos(maxTurn), st = Math.sin(maxTurn) / s0;
            const nx = vx * ct + (dx - vx * c) * st, ny = vy * ct + (dy - vy * c) * st, nz = vz * ct + (dz - vz * c) * st;
            vx = nx; vy = ny; vz = nz; turn = maxTurn;
        } else { vx = dx; vy = dy; vz = dz; }
        // bank into the turn: sign from the horizontal component of the turn
        const side = vx * dz - vz * dx;
        const bankT = -Math.sign(side) * Math.min(Math.abs(Math.atan2(side, vx * dx + vz * dz + 1e-6)), 0.6) * 1.1;
        meta[i * 4 + 3] += (bankT - meta[i * 4 + 3]) * Math.min(1, dt * 2.5);
        // pitch limit keeps fish level
        vy = Math.max(-0.45, Math.min(0.45, vy));
        const pl = Math.sqrt(vx * vx + vy * vy + vz * vz); vx /= pl; vy /= pl; vz /= pl;
        const cruise = sp.speed * (0.55 + 0.45 * meta[i * 4 + 2]) * (1 + 0.12 * Math.sin(t * 0.7 + meta[i * 4] * 3));
        v[ix] = vx * cruise; v[ix + 1] = vy * cruise; v[ix + 2] = vz * cruise;
        p[ix] += v[ix] * dt; p[ix + 1] += v[ix + 1] * dt; p[ix + 2] += v[ix + 2] * dt;
        // hard containment: never through glass, rock or sand
        const bx2 = boundX(p[ix + 2]);
        if (p[ix] > bx2) p[ix] = bx2; else if (p[ix] < -bx2) p[ix] = -bx2;
        if (p[ix + 1] > TANK.yMax) p[ix + 1] = TANK.yMax; else if (p[ix + 1] < TANK.yMin) p[ix + 1] = TANK.yMin;
        if (p[ix + 2] > TANK.zMax) p[ix + 2] = TANK.zMax; else if (p[ix + 2] < TANK.zMin) p[ix + 2] = TANK.zMin;
        for (let r = 0; r < rocks.length; r += 4) {
            const dx2 = p[ix] - rocks[r], dy2 = p[ix + 1] - rocks[r + 1], dz2 = p[ix + 2] - rocks[r + 2];
            const d = Math.sqrt(dx2 * dx2 + dy2 * dy2 + dz2 * dz2), rr = rocks[r + 3] + 0.15;
            if (d < rr && d > 1e-4) { const q = rr / d; p[ix] = rocks[r] + dx2 * q; p[ix + 1] = rocks[r + 1] + dy2 * q; p[ix + 2] = rocks[r + 2] + dz2 * q; }
        }
        const spd = cruise;
        flex[i * 2] += (sp.tail * (0.6 + spd)) * dt;
        flex[i * 2 + 1] = sp.amp * 1.7 * (0.55 + spd * 0.45);
    }
}

function writeInstances(s, mesh) {
    const { n, p, v, meta } = s, a = mesh.instanceMatrix.array;
    for (let i = 0; i < n; i++) {
        const ix = i * 3, o = i * 16, sc = meta[i * 4 + 1];
        let fx = v[ix], fy = v[ix + 1], fz = v[ix + 2];
        const fl = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1; fx /= fl; fy /= fl; fz /= fl;
        // side = forward x up
        let sx = -fz, sy = 0, sz = fx;               // (fx,fy,fz) x (0,1,0) = (-fz, 0, fx)
        let sl = Math.sqrt(sx * sx + sz * sz);
        if (sl < 1e-4) { sx = 0; sz = 1; sl = 1; }
        sx /= sl; sz /= sl;
        let ux = sy * fz - sz * fy, uy = sz * fx - sx * fz, uz = sx * fy - sy * fx;   // side x forward
        const roll = meta[i * 4 + 3], cr = Math.cos(roll), sr = Math.sin(roll);
        const tx = ux * cr + sx * sr, ty = uy * cr + sy * sr, tz = uz * cr + sz * sr;
        const qx = sx * cr - ux * sr, qy = sy * cr - uy * sr, qz = sz * cr - uz * sr;
        a[o] = fx * sc; a[o + 1] = fy * sc; a[o + 2] = fz * sc; a[o + 3] = 0;
        a[o + 4] = tx * sc; a[o + 5] = ty * sc; a[o + 6] = tz * sc; a[o + 7] = 0;
        a[o + 8] = qx * sc; a[o + 9] = qy * sc; a[o + 10] = qz * sc; a[o + 11] = 0;
        a[o + 12] = p[ix]; a[o + 13] = p[ix + 1]; a[o + 14] = p[ix + 2]; a[o + 15] = 1;
    }
    mesh.instanceMatrix.needsUpdate = true;
    s.mesh.geometry.getAttribute('aFlex').needsUpdate = true;
}

/* ---------------------------------------------------------------- scene shaders */

const BACK_FRAG = /* glsl */`
${GLSL_WATER}${GLSL_NOISE}
varying vec3 vWorld;
void main(){
    float h = clamp(vWorld.y / uWaterH, 0.0, 1.0);
    vec3 col = waterAt(vWorld.y);
    float murk = vnoise(vec2(vWorld.x * 0.06 + vWorld.y * 0.05 + uTime * 0.01, vWorld.y * 0.11 - uTime * 0.006));
    col *= 0.96 + 0.08 * murk;
    col += uShallow * 0.22 * pow(h, 3.0);
    // the underside of the surface: bright, with slow swells
    if (vWorld.y > uWaterH * 0.999) {
        vec2 q = vWorld.xz * 0.5;
        float swell = 0.5 + 0.5 * sin(q.x * 1.3 + uTime * 0.4 + sin(q.y * 0.9 + uTime * 0.25) * 1.2);
        col = mix(uShallow * 1.15, vec3(0.8, 0.97, 1.0), pow(swell, 2.0) * 0.6);
        col *= 0.88 + 0.12 * vnoise(q * 2.0 + uTime * 0.03);
        col = mix(col, waterAt(uWaterH) + uShallow * 0.22, fogF(distance(vWorld, cameraPosition)) * 0.92);
    }
    gl_FragColor = vec4(col, 1.0);
}`;
const BACK_VERT = /* glsl */`
varying vec3 vWorld;
void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;

const SAND_FRAG = /* glsl */`
${GLSL_WATER}${GLSL_NOISE}
uniform vec3 uSandA; uniform vec3 uSandB; uniform vec3 uLight;
varying vec3 vWorld; varying vec3 vN;
void main(){
    vec3 N = normalize(vN);
    float large = vnoise(vWorld.xz * 0.35);
    float grain = vnoise(vWorld.xz * 34.0) * 0.6 + vnoise(vWorld.xz * 90.0 + 7.0) * 0.4;
    float pebble = smoothstep(0.78, 0.9, vnoise(vWorld.xz * 9.0 + 31.0));
    vec3 col = mix(uSandA, uSandB, large);
    col *= 0.86 + 0.26 * grain;
    col = mix(col, col * 0.55, pebble * 0.6);
    float diff = 0.55 + 0.45 * max(dot(N, uLight), 0.0);
    float dl = depthLight(vWorld);
    vec3 lit = col * diff * dl;
    float c = caustics(vWorld.xz * 0.78 + vec2(uTime * 0.02, uTime * 0.013), uTime * 0.7);
    lit += uSun * c * 0.5 * dl;
    gl_FragColor = vec4(applyFog(lit, vWorld), 1.0);
}`;
const SAND_VERT = /* glsl */`
varying vec3 vWorld; varying vec3 vN;
void main(){
    vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const ROCK_FRAG = /* glsl */`
${GLSL_WATER}${GLSL_NOISE}
uniform vec3 uRockA; uniform vec3 uRockB; uniform vec3 uMoss; uniform vec3 uLight;
varying vec3 vWorld; varying vec3 vN;
void main(){
    vec3 N = normalize(vN);
    float n = vnoise(vWorld.xy * 1.6 + vWorld.z * 1.1) * 0.6 + vnoise(vWorld.zy * 6.0 + 5.0) * 0.4;
    vec3 col = mix(uRockA, uRockB, n);
    float up = smoothstep(0.35, 0.95, N.y);
    col = mix(col, uMoss, up * (0.35 + 0.4 * vnoise(vWorld.xz * 3.0)));
    col *= 0.8 + 0.2 * vnoise(vWorld.yz * 22.0);
    float diff = 0.5 + 0.5 * max(dot(N, uLight), 0.0);
    float dl = depthLight(vWorld);
    vec3 lit = col * diff * dl;
    lit += uSun * caustics(vWorld.xz * 0.78 + vec2(uTime * 0.02, uTime * 0.013), uTime * 0.7) * 0.42 * up * dl;
    gl_FragColor = vec4(applyFog(lit, vWorld), 1.0);
}`;

const PLANT_VERT = /* glsl */`
uniform float uTime;
attribute vec3 aRoot;     // x, z, yaw
attribute vec4 aSize;     // height, width, phase, kind
varying vec3 vWorld; varying vec2 vUv; varying float vKind;
void main(){
    float h = position.y;
    float ph = aSize.z;
    float sw = sin(uTime * 0.5 + ph + h * 1.2) * 0.6 + sin(uTime * 1.05 + ph * 1.7 + h * 2.2) * 0.22 + 0.2;
    float bend = sw * h * h * (0.1 + aSize.x * 0.035);
    vec2 off = vec2(sin(aRoot.y), cos(aRoot.y)) * bend;
    vec3 p = vec3(aRoot.x + off.x + position.x * aSize.y, 0.02 + h * aSize.x, aRoot.z + off.y);
    vWorld = p; vUv = uv; vKind = aSize.w;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const PLANT_FRAG = /* glsl */`
${GLSL_WATER}
uniform vec3 uKelpA; uniform vec3 uKelpB; uniform vec3 uGrassA; uniform vec3 uGrassB; uniform vec3 uLight;
varying vec3 vWorld; varying vec2 vUv; varying float vKind;
void main(){
    float mid = 1.0 - abs(vUv.x * 2.0 - 1.0);
    vec3 base = mix(uKelpA, uGrassA, vKind);
    vec3 tip = mix(uKelpB, uGrassB, vKind);
    vec3 col = mix(base, tip, smoothstep(0.0, 1.0, vUv.y));
    float shade = 0.62 + 0.38 * mid * mid;
    float dl = (0.7 + 0.3 * smoothstep(0.0, uWaterH * 0.85, vWorld.y)) * (0.62 + 0.38 * vUv.y);
    vec3 lit = col * shade * dl;
    float rim = pow(1.0 - mid, 2.0);
    lit += uKelpB * rim * 0.1 * (1.0 - vKind);
    lit *= gl_FrontFacing ? 1.0 : 0.78;
    gl_FragColor = vec4(applyFog(lit, vWorld), 1.0);
}`;

const POINT_VERT = /* glsl */`
uniform float uTime; uniform float uScale; uniform float uRiseH;
attribute vec4 aSeed;     // x, z, offset, speed
attribute vec3 aMisc;     // size, phase, spread
varying float vFade; varying vec3 vWorld;
void main(){
    float life = fract(aSeed.z + uTime * aSeed.w);
    float sway = sin(uTime * 1.2 + aMisc.y + life * 7.0) * aMisc.z * life;
    vec3 p = vec3(aSeed.x + sway, 0.2 + life * uRiseH, aSeed.y + sway * 0.6);
    vWorld = p;
    vFade = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.85, 1.0, life));
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_PointSize = clamp(aMisc.x * (0.55 + 0.5 * life) * uScale / -mv.z, 1.0, 42.0);
    gl_Position = projectionMatrix * mv;
}`;
const BUBBLE_FRAG = /* glsl */`
${GLSL_WATER}
varying float vFade; varying vec3 vWorld;
void main(){
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r = length(c);
    if (r > 1.0) discard;
    float ring = smoothstep(0.5, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r));
    float glint = 1.0 - smoothstep(0.0, 0.42, length(c - vec2(-0.36, -0.38)));
    float a = ring * 0.5 + glint * 0.75 + 0.07;
    vec3 col = vec3(0.85, 0.98, 1.0);
    float fog = fogF(distance(vWorld, cameraPosition));
    gl_FragColor = vec4(mix(col, waterAt(vWorld.y), fog), a * vFade * (1.0 - fog * 0.6));
}`;
const DUST_FRAG = /* glsl */`
${GLSL_WATER}
varying float vFade; varying vec3 vWorld;
void main(){
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r = dot(c, c);
    if (r > 1.0) discard;
    float a = (1.0 - r) * 0.32;
    float fog = fogF(distance(vWorld, cameraPosition));
    gl_FragColor = vec4(mix(vec3(0.9, 0.98, 1.0), waterAt(vWorld.y), fog), a * vFade * (1.0 - fog));
}`;

const RAY_VERT = /* glsl */`
uniform float uTime; uniform float uTop;
attribute vec4 aRay;     // x, z, tilt, width
attribute vec2 aPhase;   // phase, length
varying vec2 vQ; varying float vPh; varying vec3 vWorld;
void main(){
    float sway = sin(uTime * 0.22 + aPhase.x) * 0.6;
    vec3 top = vec3(aRay.x + sway, uTop, aRay.y);
    float v = position.y, u = position.x;
    vec3 dir = normalize(vec3(aRay.z, -1.0, 0.0));
    vec3 p = top + dir * (v * aPhase.y) + vec3(u * aRay.w * (0.5 + v * 1.5), 0.0, 0.0);
    vQ = vec2(u, v); vPh = aPhase.x; vWorld = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const RAY_FRAG = /* glsl */`
${GLSL_WATER}
uniform vec3 uRayCol; uniform float uRayA;
varying vec2 vQ; varying float vPh; varying vec3 vWorld;
void main(){
    float a = pow(max(1.0 - abs(vQ.x), 0.0), 2.4) * pow(1.0 - vQ.y, 1.5) * smoothstep(0.0, 0.1, vQ.y);
    a *= 0.55 + 0.45 * sin(uTime * 0.37 + vPh * 2.0);
    a *= uRayA * (1.0 - fogF(distance(vWorld, cameraPosition)) * 0.8);
    gl_FragColor = vec4(uRayCol * a, a);
}`;

const SHADE_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const SHADE_FRAG = /* glsl */`
uniform float uAspect;
varying vec2 vUv;
void main(){
    vec2 q = (vUv - 0.5) * vec2(max(uAspect, 1.0) * 0.78, 1.0);
    float d = length(q) * 2.0;
    float vig = smoothstep(0.72, 1.42, d);
    float top = smoothstep(0.55, 1.0, vUv.y) * 0.05;
    gl_FragColor = vec4(vec3(0.02, 0.09, 0.12), vig * 0.5 + top * 0.6);
}`;

/* ---------------------------------------------------------------- addon */

export default {
    id: 'aquarium',
    async create(canvas, ctx) {
        const THREE = ctx.THREE;
        const q = { low: 0, medium: 1, high: 2 }[ctx.quality] ?? 1;
        const noise = makeNoise(ctx.seed);
        const motion = ctx.reducedMotion ? 0.08 : 1;
        const geoms = [], mats = [];
        const track = (g) => (geoms.push(g), g);
        const mat = (m) => (mats.push(m), m);

        const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
        renderer.setPixelRatio(ctx.pixelRatio);
        renderer.setClearColor(0x06222c, 1);

        const U = {
            uDeep: { value: new THREE.Color(0.06, 0.25, 0.31) }, uShallow: { value: new THREE.Color(0.16, 0.6, 0.68) },
            uSky: { value: new THREE.Color(0.55, 0.9, 0.95) }, uSun: { value: new THREE.Color(1.0, 0.97, 0.86) },
            uWaterH: { value: TANK.water }, uFog: { value: 0.046 }, uFogP: { value: 1.7 }, uTime: { value: 0 },
        };
        const light = new THREE.Vector3(0.25, 0.86, 0.44).normalize();
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 120);

        // backdrop: the water column itself, with the bright underside of the surface
        const backGeo = track(new THREE.BoxGeometry(80, TANK.water, 70));
        const backMat = mat(new THREE.ShaderMaterial({ vertexShader: BACK_VERT, fragmentShader: BACK_FRAG, uniforms: U, side: THREE.BackSide, depthWrite: false, depthTest: false }));
        const back = new THREE.Mesh(backGeo, backMat); back.renderOrder = -10; scene.add(back);

        // sand
        const sandGeo = track(new THREE.PlaneGeometry(80, 70, 110, 70));
        sandGeo.rotateX(-Math.PI / 2);
        {
            const a = sandGeo.getAttribute('position');
            for (let i = 0; i < a.count; i++) {
                const x = a.getX(i), z = a.getZ(i) - 12;
                const n = noise.n2(x * 0.32 + 11, z * 0.32) * 0.24 + noise.n2(x * 1.25, z * 1.25 + 4) * 0.085;
                const ripple = Math.sin(x * 2.1 + noise.n2(x * 0.4, z * 0.4) * 6 + z * 0.6) * 0.028;
                a.setXYZ(i, x, -0.12 + n + ripple, z);
            }
            sandGeo.computeVertexNormals();
        }
        const sandMat = mat(new THREE.ShaderMaterial({ vertexShader: SAND_VERT, fragmentShader: SAND_FRAG, uniforms: { ...U, uSandA: { value: new THREE.Color(0.78, 0.66, 0.44) }, uSandB: { value: new THREE.Color(0.9, 0.8, 0.58) }, uLight: { value: light } } }));
        const sand = new THREE.Mesh(sandGeo, sandMat); scene.add(sand);

        // rocks: welded, noise-displaced spheres merged into one mesh; they are the fish obstacles
        const rockRng = stream(ctx.seed, 'rocks');
        const rocks = [];
        const rPos = [], rIdx = []; let rBase = 0;
        const rockSpots = [[-4.6, -1.6, 1.25], [-5.7, -0.6, 0.8], [-3.4, -2.3, 0.7], [4.9, -2.1, 1.05], [5.9, -0.9, 0.65], [0.8, -3.0, 0.75], [2.3, -2.8, 0.5], [-1.9, 0.6, 0.42]];
        for (const [sx, sz, sr] of rockSpots) {
            const g = new THREE.IcosahedronGeometry(1, 2), pa = g.getAttribute('position');
            const weld = new Map(), out = [], oIdx = [];
            for (let i = 0; i < pa.count; i++) {
                const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
                const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
                let k = weld.get(key);
                if (k === undefined) {
                    const bump = 1 + 0.26 * (noise.n3(x * 1.6 + sx, y * 1.6, z * 1.6) - 0.5) * 2 + 0.1 * (noise.n3(x * 4 + 9, y * 4, z * 4) - 0.5) * 2;
                    const px = x * bump * sr * (1 + (rockRng() - 0.5) * 0.5), py = y * bump * sr * 0.72, pz = z * bump * sr * (1 + (rockRng() - 0.5) * 0.5);
                    k = out.length / 3; out.push(sx + px, py + sr * 0.3, sz + pz);
                    weld.set(key, k);
                }
                oIdx.push(k);
            }
            for (const i of oIdx) rIdx.push(rBase + i);
            for (const v of out) rPos.push(v);
            rBase = rPos.length / 3;
            rocks.push(sx, sr * 0.4, sz, sr * 0.8);
            g.dispose();
        }
        const rockGeo = track(new THREE.BufferGeometry());
        rockGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3)); rockGeo.setIndex(rIdx); rockGeo.computeVertexNormals();
        const rockMat = mat(new THREE.ShaderMaterial({ vertexShader: SAND_VERT, fragmentShader: ROCK_FRAG, uniforms: { ...U, uRockA: { value: new THREE.Color(0.2, 0.22, 0.24) }, uRockB: { value: new THREE.Color(0.42, 0.4, 0.37) }, uMoss: { value: new THREE.Color(0.16, 0.34, 0.26) }, uLight: { value: light } } }));
        scene.add(new THREE.Mesh(rockGeo, rockMat));

        // kelp and grass: instanced swaying ribbons
        const plantRng = stream(ctx.seed, 'plants');
        const SEG = 8, pp = [], pu = [], pi = [];
        for (let i = 0; i <= SEG; i++) {
            const y = i / SEG, hw = 0.5 * (0.3 + 0.7 * Math.sqrt(Math.sin(Math.PI * y)));
            pp.push(-hw, y, 0, hw, y, 0); pu.push(0, y, 1, y);
            if (i < SEG) { const a = i * 2; pi.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
        }
        const kelpCount = [22, 34, 46][q], grassCount = [140, 260, 380][q];
        const plantGeo = track(new THREE.InstancedBufferGeometry());
        plantGeo.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
        plantGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pu, 2));
        plantGeo.setIndex(pi);
        const roots = new Float32Array((kelpCount + grassCount) * 3), sizes = new Float32Array((kelpCount + grassCount) * 4);
        const clusters = [[-4.2, -2.2], [-5.4, -1.0], [5.2, -2.2], [6.1, -1.2], [0.9, -3.1], [2.4, -2.9]];
        for (let i = 0; i < kelpCount + grassCount; i++) {
            const kelp = i < kelpCount, c = clusters[Math.floor(plantRng() * clusters.length)];
            const r = kelp ? 0.15 + plantRng() * 0.7 : 0.1 + plantRng() * 1.1;
            const a = plantRng() * Math.PI * 2;
            roots[i * 3] = c[0] + Math.cos(a) * r; roots[i * 3 + 1] = plantRng() * Math.PI; roots[i * 3 + 2] = c[1] + Math.sin(a) * r * 0.5;
            sizes[i * 4] = kelp ? 2.6 + plantRng() * 4.6 : 0.35 + plantRng() * 0.6;
            sizes[i * 4 + 1] = kelp ? 0.22 + plantRng() * 0.2 : 0.07 + plantRng() * 0.06;
            sizes[i * 4 + 2] = plantRng() * Math.PI * 2; sizes[i * 4 + 3] = kelp ? 0 : 1;
        }
        plantGeo.setAttribute('aRoot', new THREE.InstancedBufferAttribute(roots, 3));
        plantGeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 4));
        plantGeo.instanceCount = kelpCount + grassCount;
        const plantMat = mat(new THREE.ShaderMaterial({ vertexShader: PLANT_VERT, fragmentShader: PLANT_FRAG, uniforms: { ...U, uKelpA: { value: new THREE.Color(0.1, 0.38, 0.26) }, uKelpB: { value: new THREE.Color(0.5, 0.9, 0.5) }, uGrassA: { value: new THREE.Color(0.12, 0.36, 0.22) }, uGrassB: { value: new THREE.Color(0.6, 0.85, 0.48) }, uLight: { value: light } }, side: THREE.DoubleSide }));
        const plants = new THREE.Mesh(plantGeo, plantMat); plants.frustumCulled = false; scene.add(plants);

        // bubbles from three vents beside the rocks
        const makePoints = (count, kind, frag, opts) => {
            if (!count) return null;
            const g = track(new THREE.BufferGeometry());
            const seed = new Float32Array(count * 4), misc = new Float32Array(count * 3);
            for (let i = 0; i < count; i++) {
                if (kind === 'bubble') {
                    const v = [[-3.9, -1.9], [4.4, -2.4], [1.4, -2.8]][Math.floor(plantRng() * 3)];
                    seed[i * 4] = v[0]; seed[i * 4 + 1] = v[1]; seed[i * 4 + 2] = plantRng(); seed[i * 4 + 3] = 0.07 + plantRng() * 0.07;
                    misc[i * 3] = 0.08 + plantRng() * 0.1; misc[i * 3 + 1] = plantRng() * 6.28; misc[i * 3 + 2] = 0.08 + plantRng() * 0.14;
                } else {
                    seed[i * 4] = (plantRng() - 0.5) * 17; seed[i * 4 + 1] = TANK.zMin - 1 + plantRng() * (TANK.zMax - TANK.zMin + 1.5);
                    seed[i * 4 + 2] = plantRng(); seed[i * 4 + 3] = 0.006 + plantRng() * 0.012;
                    misc[i * 3] = 0.02 + plantRng() * 0.025; misc[i * 3 + 1] = plantRng() * 6.28; misc[i * 3 + 2] = 0.5 + plantRng() * 0.8;
                }
            }
            g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
            g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
            g.setAttribute('aMisc', new THREE.Float32BufferAttribute(misc, 3));
            const m = mat(new THREE.ShaderMaterial({ vertexShader: POINT_VERT, fragmentShader: frag, uniforms: { ...U, uScale: { value: 1 }, uRiseH: { value: opts.rise } }, transparent: true, depthWrite: false, blending: opts.blend }));
            const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts); return m;
        };
        const bubbleMat = makePoints([60, 90, 130][q], 'bubble', BUBBLE_FRAG, { rise: TANK.yMax + 1.6, blend: THREE.NormalBlending });
        const dustMat = makePoints([0, 240, 380][q], 'dust', DUST_FRAG, { rise: 7.6, blend: THREE.AdditiveBlending });

        // light shafts
        const rayRng = stream(ctx.seed, 'rays');
        const NRAY = [6, 8, 10][q], rv = [], rr = [], rp = [], ri = [];
        for (let i = 0; i < NRAY; i++) {
            const x = -7 + rayRng() * 14, z = -2.4 + rayRng() * 2.6, w = 0.5 + rayRng() * 1.3, b = rv.length / 3;
            for (const [u, v] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { rv.push(u, v, 0); rr.push(x, z, 0.25 + rayRng() * 0.3, w); rp.push(rayRng() * 6.28, 11); }
            ri.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
        const rayGeo = track(new THREE.BufferGeometry());
        rayGeo.setAttribute('position', new THREE.Float32BufferAttribute(rv, 3));
        rayGeo.setAttribute('aRay', new THREE.Float32BufferAttribute(rr, 4));
        rayGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(rp, 2));
        rayGeo.setIndex(ri);
        const rayMat = mat(new THREE.ShaderMaterial({ vertexShader: RAY_VERT, fragmentShader: RAY_FRAG, uniforms: { ...U, uTop: { value: TANK.water + 0.4 }, uRayCol: { value: new THREE.Color(0.6, 0.95, 1.0) }, uRayA: { value: 0.5 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
        const rays = new THREE.Mesh(rayGeo, rayMat); rays.frustumCulled = false; rays.renderOrder = -5; scene.add(rays);

        // fish: one instanced mesh and one shader per species
        const schools = [];
        let fishTotal = 0;
        SPECIES.forEach((sp, si) => {
            const n = sp.count[q];
            const rng = stream(ctx.seed, 'fish' + si);
            const geo = track(buildFish(sp, THREE));
            geo.setAttribute('aFlex', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2));
            const m = mat(new THREE.ShaderMaterial({
                vertexShader: FISH_VERT, fragmentShader: FISH_FRAG(sp.mark),
                uniforms: { ...U, uLight: { value: light }, uPivot: { value: sp.L * 0.05 }, uFlutter: { value: sp.L * 0.03 },
                    uFinCol: { value: new THREE.Color(...sp.finCol) }, uIris: { value: new THREE.Color(...sp.iris) },
                    uEyeC: { value: new THREE.Vector3(sp.eye[0] * sp.L, sp.eye[1] * sp.L, sp.eye[2] * sp.L) }, uEyeR: { value: sp.L * 0.055 },
                },
                side: THREE.DoubleSide,
            }));
            const mesh = new THREE.InstancedMesh(geo, m, n);
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.frustumCulled = false;
            scene.add(mesh);
            const s = makeSchool(sp, n, rng, rocks); s.mesh = mesh;
            schools.push(s); fishTotal += n;
        });

        // soft vignette drawn over everything
        const shadeMat = mat(new THREE.ShaderMaterial({ vertexShader: SHADE_VERT, fragmentShader: SHADE_FRAG, uniforms: { uAspect: { value: 16 / 9 } }, depthWrite: false, depthTest: false, transparent: true }));
        const shade = new THREE.Mesh(track(new THREE.PlaneGeometry(2, 2)), shadeMat); shade.renderOrder = 10; scene.add(shade);

        // ---- state
        let vt = 0, prev = null, acc = 0, handle = 0, W = 960, Hh = 540;
        let aspect = 16 / 9;
        const camTarget = new THREE.Vector3();

        function simulate(dt) {
            for (const s of schools) stepSchool(s, dt, vt);
            vt += dt;
        }
        function layout() {
            const pull = aspect < 1 ? Math.min(1 / aspect, 1.9) : 1;
            // a portrait screen sees a narrower slice of the tank: pull the side glass in to match
            TANK.x = aspect < 1 ? TANK_WIDE * Math.max(0.45, (aspect / 1.78) * 1.35) : TANK_WIDE;
            const dist = 10.4 * (0.4 + 0.6 * pull), y0 = 4.35 + (pull - 1) * 1.2;
            const cx = Math.sin(vt * 0.06) * 0.6, cy = Math.sin(vt * 0.043 + 1.3) * 0.22, cz = Math.sin(vt * 0.037 + 2.6) * 0.4;
            camera.position.set(cx, y0 + cy, dist + cz);
            camTarget.set(cx * 0.75, 3.95 + cy * 0.5 + (pull - 1) * 1.1, -0.4);
            camera.lookAt(camTarget);
            back.position.set(cx, TANK.water / 2, cz + dist - 34);
            shadeMat.uniforms.uAspect.value = aspect;
            const hpx = renderer.domElement.height || Hh * ctx.pixelRatio;
            for (const m of [bubbleMat, dustMat]) if (m) m.uniforms.uScale.value = hpx / (2 * Math.tan((camera.fov * Math.PI) / 360));
        }
        function update() {
            for (const s of schools) writeInstances(s, s.mesh);
            U.uTime.value = vt;
            layout();
        }
        function render() { renderer.render(scene, camera); }

        update();
        try { await renderer.compileAsync(scene, camera); } catch (e) { /* first frame compiles instead */ }

        const frame = (now) => {
            if (prev === null) prev = now;
            let dt = (now - prev) / 1000; prev = now;
            if (dt > 0.5) dt = 0.5; if (dt < 0) dt = 0;
            acc += dt * motion;
            let steps = 0;
            while (acc >= STEP && steps < 14) { simulate(STEP); acc -= STEP; steps++; }
            if (steps === 0 && acc < STEP) { /* same instant: redraw only */ }
            update();
            render();
            handle = ctx.clock.requestFrame(frame);
        };

        return {
            start() { if (!handle) { prev = null; handle = ctx.clock.requestFrame(frame); } },
            stop() { ctx.clock.cancelFrame(handle); handle = 0; prev = null; },
            resize(w, h) {
                W = w; Hh = h; aspect = w / Math.max(h, 1);
                renderer.setSize(w, h, false);
                camera.aspect = aspect; camera.updateProjectionMatrix();
                layout();
            },
            renderAt(seconds) {
                // rebuild the exact state at a scene time by replaying fixed steps
                for (const s of schools) { s.p.set(s.p0); s.v.set(s.v0); s.flex.set(s.f0); s.meta.set(s.m0); }
                vt = 0;
                const n = Math.max(0, Math.round(seconds / STEP));
                for (let i = 0; i < n; i++) simulate(STEP);
                update(); render();
            },
            stats() { return { fish: fishTotal, species: schools.length, kelp: kelpCount, quality: ctx.quality, reducedMotion: ctx.reducedMotion }; },
            dispose() {
                handle = 0; prev = null;
                for (const s of schools) s.mesh.dispose();   // frees the per-instance matrix buffer
                scene.clear();
                for (const g of geoms) g.dispose();
                for (const m of mats) m.dispose();
                renderer.dispose();
            },
        };
    },
};
