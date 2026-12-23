// Aquarium screensaver: an original procedural tank for the Lull shell (contract 1).

const PI = Math.PI;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

function hash32(str, seed) {
    let h = (seed ^ 0x9e3779b9) >>> 0;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}
function mulberry32(a) {
    return function () {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function stream(seed, name) { return mulberry32(hash32(name, seed)); }

// Shared GLSL: water colour, fog and caustics. Every surface uses the same functions so the
// tank reads as one body of water.
let DEF = '#define CSTEPS 4\n';
const COMMON = /* glsl */ `
#define PI 3.14159265
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uLight;
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float caustic(vec2 uv, float t) {
    vec2 p = mod(uv * 6.2832, 6.2832) - 250.0;
    vec2 i = p;
    float c = 1.0;
    for (int n = 0; n < CSTEPS; n++) {
        float ft = t * (1.0 - 3.0 / float(n + 1)) + float(n) * 1.3;
        i = p + vec2(cos(ft + i.x) + sin(ft + i.y), sin(ft + i.y) + cos(ft + i.x));
        c += 222.2 / max(length(vec2(p.x / sin(i.x + ft), p.y / cos(i.y + ft))), 1e-4);
    }
    c = 1.17 - pow(c / float(CSTEPS), 1.4);
    return clamp(pow(abs(c), 5.0), 0.0, 1.4);
}
vec3 water(vec3 d) {
    float t = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(vec3(0.015, 0.20, 0.30), vec3(0.13, 0.47, 0.55), smoothstep(0.18, 0.62, t));
    col = mix(col, vec3(0.52, 0.86, 0.84), smoothstep(0.62, 1.0, t));
    col += vec3(0.35, 0.30, 0.20) * pow(max(dot(d, uLight), 0.0), 6.0);
    col += vec3(0.30, 0.42, 0.40) * smoothstep(0.70, 1.0, t) * smoothstep(0.70, 1.0, t);
    return col;
}
vec3 applyFog(vec3 c, vec3 w) {
    vec3 d = w - uCam;
    float dist = length(d);
    float f = 1.0 - exp(-0.024 * dist);
    return mix(c, water(d / max(dist, 1e-4)), f);
}
`;

const VERT_STD = /* glsl */ `
varying vec3 vW;
varying vec3 vN;
varying vec2 vU;
void main() {
    vU = uv;
    vW = (modelMatrix * vec4(position, 1.0)).xyz;
    vN = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;

function surfaceUniforms() {
    return { uTime: { value: 0 }, uCam: { value: null }, uLight: { value: null } };
}

// ---------------------------------------------------------------- backdrop
function makeBackdrop(THREE, uni) {
    const geo = new THREE.SphereGeometry(140, 32, 16);
    const mat = new THREE.ShaderMaterial({
        uniforms: uni,
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
        fragmentShader: DEF + COMMON + 'varying vec3 vD; void main(){ gl_FragColor = vec4(water(normalize(vD)), 1.0); }',
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -10;
    mesh.frustumCulled = false;
    return mesh;
}

// ---------------------------------------------------------------- sand
function makeSand(THREE, uni, seg) {
    const geo = new THREE.PlaneGeometry(170, 150, seg, Math.round(seg * 0.75));
    geo.rotateX(-PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        const h = 0.28 * Math.sin(x * 0.33 + 1.3) * Math.cos(z * 0.21 + 0.4)
            + 0.14 * Math.sin(x * 0.83 + z * 0.47) + 0.07 * Math.sin(x * 2.1 - z * 1.3);
        pos.setY(i, h - 0.05);
    }
    geo.computeVertexNormals();
    const mat = new THREE.ShaderMaterial({
        uniforms: uni,
        vertexShader: VERT_STD,
        fragmentShader: DEF + COMMON + /* glsl */ `
varying vec3 vW; varying vec3 vN; varying vec2 vU;
void main() {
    vec3 n = normalize(vN);
    vec3 alb = mix(vec3(0.56, 0.47, 0.33), vec3(0.76, 0.66, 0.46), vnoise(vW.xz * 0.35));
    float grain = vnoise(vW.xz * 22.0) * 0.6 + vnoise(vW.xz * 61.0) * 0.4;
    alb *= 0.86 + 0.28 * grain;
    float ripple = 0.5 + 0.5 * sin(vW.x * 2.6 + vW.z * 0.5 + vnoise(vW.xz * 0.5) * 5.0);
    alb *= 0.92 + 0.12 * ripple;
    float ndl = max(dot(n, uLight), 0.0);
    vec3 col = alb * (0.5 + 0.5 * ndl);
    float c = min(caustic(vW.xz * 0.42, uTime * 0.4) + 0.5 * caustic(vW.xz * 0.61 + 9.0, uTime * 0.45), 0.75);

    col += alb * c * vec3(1.0, 1.0, 0.9) * 1.5 * (0.5 + 0.5 * ndl);
    col = applyFog(col, vW);
    gl_FragColor = vec4(col, 1.0);
}
`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0, -28);
    return mesh;
}

// ---------------------------------------------------------------- rocks
function mergeRocks(THREE, rocks, rng) {
    const base = new THREE.IcosahedronGeometry(1, 2);
    const bp = base.attributes.position.array;
    const pos = [], nor = [];
    const seedA = rng() * 10, seedB = rng() * 10;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (const r of rocks) {
        e.set(rng() * PI, rng() * PI, rng() * PI);
        q.setFromEuler(e);
        m.compose(new THREE.Vector3(r.x, r.y, r.z), q, new THREE.Vector3(r.sx, r.sy, r.sz));
        for (let i = 0; i < bp.length; i += 9) {
            for (let k = 0; k < 3; k++) {
                v.set(bp[i + k * 3], bp[i + k * 3 + 1], bp[i + k * 3 + 2]);
                const d = 1 + 0.16 * Math.sin(v.x * 3.1 + seedA) * Math.sin(v.y * 2.7 + seedB)
                    + 0.1 * Math.sin(v.z * 4.3 + v.x * 2.2);
                v.multiplyScalar(d).applyMatrix4(m);
                pos.push(v.x, v.y, v.z);
                if (k === 0) a.copy(v); else if (k === 1) b.copy(v); else c.copy(v);
            }
            b.sub(a); c.sub(a); b.cross(c).normalize();
            for (let k = 0; k < 3; k++) nor.push(b.x, b.y, b.z);
        }
    }
    base.dispose();
    const acc = new Map();
    for (let i = 0; i < pos.length; i += 3) {
        const key = Math.round(pos[i] * 200) + ',' + Math.round(pos[i + 1] * 200) + ',' + Math.round(pos[i + 2] * 200);
        let a = acc.get(key);
        if (!a) { a = [0, 0, 0]; acc.set(key, a); }
        a[0] += nor[i]; a[1] += nor[i + 1]; a[2] += nor[i + 2];
    }
    for (let i = 0; i < pos.length; i += 3) {
        const a = acc.get(Math.round(pos[i] * 200) + ',' + Math.round(pos[i + 1] * 200) + ',' + Math.round(pos[i + 2] * 200));
        const l = Math.hypot(a[0], a[1], a[2]) || 1;
        nor[i] = a[0] / l; nor[i + 1] = a[1] / l; nor[i + 2] = a[2] / l;
    }
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(pos);
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    return geo;
}

function makeRocks(THREE, uni, rocks, rng) {
    const geo = mergeRocks(THREE, rocks, rng);
    const mat = new THREE.ShaderMaterial({
        uniforms: uni,
        vertexShader: VERT_STD.replace('varying vec2 vU;', '').replace('vU = uv;', ''),
        fragmentShader: DEF + COMMON + /* glsl */ `
varying vec3 vW; varying vec3 vN;
void main() {
    vec3 n = normalize(vN);
    float m = vnoise(vW.xz * 1.7 + vW.y * 0.9);
    vec3 alb = mix(vec3(0.30, 0.34, 0.35), vec3(0.52, 0.50, 0.44), m);
    alb = mix(alb, vec3(0.22, 0.38, 0.20), smoothstep(0.55, 0.95, n.y) * 0.75);
    alb *= 0.7 + 0.3 * vnoise(vW.xz * 9.0 + vW.y * 7.0);
    float ndl = max(dot(n, uLight), 0.0);
    vec3 col = alb * (0.26 + 0.34 * (0.5 + 0.5 * n.y) + 0.8 * ndl);
    col += alb * caustic(vW.xz * 0.62, uTime * 0.55) * vec3(1.0, 1.0, 0.92) * 0.8 * max(n.y, 0.0);
    col = applyFog(col, vW);
    gl_FragColor = vec4(col, 1.0);
}
`,
    });
    return new THREE.Mesh(geo, mat);
}

// ---------------------------------------------------------------- plants (one instanced draw of swaying blades)
function makePlants(THREE, uni, spots, low) {
    const SEG = low ? 8 : 14;
    const geo = new THREE.InstancedBufferGeometry();
    const bp = [], bu = [], bi = [];
    for (let j = 0; j <= SEG; j++) for (let i = 0; i < 2; i++) { bp.push(i - 0.5, j / SEG, 0); bu.push(i, j / SEG); }
    for (let j = 0; j < SEG; j++) { const a = j * 2; bi.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const p = new Float32Array(bp);
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(p.length).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bu), 2));
    geo.setIndex(bi);
    const n = spots.length;
    const ip = new Float32Array(n * 3), ia = new Float32Array(n * 4), ib = new Float32Array(n * 4);
    spots.forEach((s, i) => {
        ip.set([s.x, s.y, s.z], i * 3);
        ia.set([s.yaw, s.h, s.ph, s.bend], i * 4);
        ib.set([s.w, s.hue, s.rate, 0], i * 4);
    });
    geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(ip, 3));
    geo.setAttribute('iA', new THREE.InstancedBufferAttribute(ia, 4));
    geo.setAttribute('iB', new THREE.InstancedBufferAttribute(ib, 4));
    geo.instanceCount = n;
    const mat = new THREE.ShaderMaterial({
        uniforms: uni,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
attribute vec3 iPos; attribute vec4 iA; attribute vec4 iB;
uniform float uTime;
varying vec3 vW; varying vec3 vN; varying vec2 vU;
void main() {
    float y = position.y;
    float t = uTime * iB.z + iA.z;
    float sway = (iA.w + 0.5 * sin(t + y * 1.3) + 0.22 * sin(t * 0.43 + y * 2.1)) * y * y * iA.y * 0.24
               + 0.06 * sin(t * 0.5) * y * iA.y;
    float w = position.x * iB.x * (1.0 - 0.55 * y);
    float cy = cos(iA.x), sy = sin(iA.x);
    vec3 l = vec3(w + sway, y * iA.y, 0.0);
    vW = iPos + vec3(l.x * cy, l.y, l.x * sy);
    vN = vec3(sy, 0.0, cy);
    vU = vec2(position.x + 0.5, y);
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`,
        fragmentShader: DEF + COMMON + /* glsl */ `
varying vec3 vW; varying vec3 vN; varying vec2 vU;
void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    float y = vU.y;
    vec3 alb = mix(vec3(0.03, 0.15, 0.10), vec3(0.30, 0.60, 0.26), pow(y, 1.3));
    alb = mix(alb, alb * vec3(0.85, 1.2, 0.7), 0.5);
    alb *= 0.8 + 0.4 * smoothstep(0.25, 0.0, abs(vU.x - 0.5)) ;
    alb *= 0.82 + 0.36 * sin(vU.x * PI);
    float light = 0.45 + 0.35 * max(dot(n, uLight), 0.0) + 0.3 * y;
    vec3 col = alb * light;
    col += alb * caustic(vW.xz * 0.62, uTime * 0.55) * 0.45;
    col = applyFog(col, vW);
    gl_FragColor = vec4(col, 1.0);
}
`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    return mesh;
}

// ---------------------------------------------------------------- bubbles (closed form in the vertex shader)
function makeBubbles(THREE, uni, columns, per, rng) {
    const n = columns.length * per;
    const a = new Float32Array(n * 3), b = new Float32Array(n * 4);
    let k = 0;
    for (const c of columns) for (let i = 0; i < per; i++) {
        a.set([c.x + (rng() - 0.5) * 0.3, c.y, c.z + (rng() - 0.5) * 0.3], k * 3);
        b.set([0.06 + rng() * 0.1, rng() * 6.28, 0.55 + rng() * 0.5, rng() * 6.28], k * 4);
        k++;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
    geo.setAttribute('aB', new THREE.BufferAttribute(b, 4));
    const mat = new THREE.ShaderMaterial({
        uniforms: Object.assign(uni, { uTop: { value: 8.2 } }),
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
attribute vec4 aB;
uniform float uTime; uniform float uTop;
varying float vA; varying float vHi;
void main() {
    float span = uTop - position.y;
    float t = mod(aB.w * span + uTime * aB.z, span);
    float y = position.y + t;
    float ph = aB.y + y * 1.7;
    vec3 w = vec3(position.x + sin(uTime * 2.0 + ph) * 0.1, y, position.z + cos(uTime * 1.6 + ph) * 0.1);
    vA = smoothstep(0.0, 0.6, t) * (1.0 - smoothstep(span - 1.2, span, t));
    vHi = fract(aB.w * 7.31);
    vec4 mv = viewMatrix * vec4(w, 1.0);
    gl_PointSize = aB.x * 1500.0 / max(-mv.z, 1.0);
    gl_Position = projectionMatrix * mv;
}
`,
        fragmentShader: /* glsl */ `
varying float vA; varying float vHi;
void main() {
    vec2 d = gl_PointCoord * 2.0 - 1.0;
    float r = length(d);
    if (r > 1.0) discard;
    float ring = smoothstep(0.62, 0.9, r) * (1.0 - smoothstep(0.92, 1.0, r));
    float hi = 1.0 - smoothstep(0.12, 0.34, length(d - vec2(-0.3, 0.38)));
    float a = (0.16 + ring * 0.5 + hi * (0.6 + 0.4 * vHi)) * vA;
    gl_FragColor = vec4(vec3(0.75, 0.95, 1.0) * a, a);
}
`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    return pts;
}

// ---------------------------------------------------------------- drifting motes
function makeMotes(THREE, uni, count, rng) {
    const a = new Float32Array(count * 3), b = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        a.set([-14 + rng() * 28, 0, -16 + rng() * 20], i * 3);
        b.set([0.5 + rng() * 0.5, rng(), rng() * 6.28], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
    geo.setAttribute('aM', new THREE.BufferAttribute(b, 3));
    const mat = new THREE.ShaderMaterial({
        uniforms: uni,
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
attribute vec4 aM;
uniform float uTime;
varying float vA;
void main() {
    vec3 w = position + vec3(sin(uTime * 0.11 + aM.z) * 0.6, 0.0, cos(uTime * 0.09 + aM.z) * 0.6);
    w.y = mod(w.y, 9.0);
    vec4 mv = viewMatrix * vec4(w, 1.0);
    float fog = exp(-0.03 * -mv.z);
    vA = (0.25 + 0.5 * aM.y) * fog * smoothstep(0.4, 1.5, -mv.z) * (0.7 + 0.3 * sin(uTime * 0.4 + aM.z * 3.0));
    gl_PointSize = clamp(aM.x * 5.0 * 540.0 / -mv.z, 1.0, 6.0);
    gl_Position = projectionMatrix * mv;
}
`,
        fragmentShader: 'varying float vA; void main(){ vec2 d = gl_PointCoord * 2.0 - 1.0; float r = dot(d, d); if (r > 1.0) discard; gl_FragColor = vec4(vec3(0.8, 0.95, 0.95) * vA * (1.0 - r), vA * (1.0 - r)); }',
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 4;
    return pts;
}

// ---------------------------------------------------------------- light shafts
function makeShafts(THREE, uni, count, rng) {
    const pos = [], uv = [], off = [], idx = [];
    for (let i = 0; i < count; i++) {
        const x = -9 + 18 * rng(), z = -11 + 9 * rng(), w = 0.5 + rng() * 2.2;
        const tx = 2.6 + rng() * 1.5, o = rng(), ang = (rng() - 0.5) * 0.9;
        const c = Math.cos(ang), s = Math.sin(ang);
        const v = i * 4;
        // corners: (side 0/1, top/bottom); tops lean toward +x
        for (let k = 0; k < 4; k++) {
            const side = k % 2, top = k > 1 ? 1 : 0;
            const dx = (side - 0.5) * w + tx * top, y = top ? 13.0 : -0.5;
            pos.push(x + dx * c, y, z + dx * s);
            uv.push(side, top);
            off.push(o);
        }
        idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    geo.setAttribute('aOff', new THREE.BufferAttribute(new Float32Array(off), 1));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
        uniforms: uni,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: 'attribute float aOff; varying vec2 vU; varying float vO; void main(){ vU = uv; vO = aOff; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
uniform float uTime;
varying vec2 vU; varying float vO;
void main() {
    float a = pow(sin(vU.x * 3.14159), 1.6) * pow(vU.y, 1.3) * (1.0 - smoothstep(0.5, 0.92, vU.y));
    float pulse = 0.6 + 0.4 * sin(uTime * 0.22 + vO * 6.28) * sin(uTime * 0.13 + vO * 11.0);
    float streak = 0.7 + 0.3 * sin(vU.x * 14.0 + vO * 20.0 + uTime * 0.12);
    gl_FragColor = vec4(vec3(0.55, 0.85, 0.88) * a * pulse * streak * 0.2, 1.0);
}
`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    return mesh;
}

// ---------------------------------------------------------------- fish geometry
// Each species is built from a profile: rings of an ellipse from tail base to nose, plus fin sheets.
// uv.x encodes the part: 0 body, 1 tail fin, 2 dorsal fin, 3 anal fin, 4 pectoral fin.
function fishGeometry(THREE, P) {
    const pos = [], nor = [], uv = [], idx = [];
    const zt = -0.5 + P.tail, span = 0.5 - zt;
    const uOf = (z) => (z - zt) / span;
    const nose = (u) => 1 - 0.9 * Math.pow(clamp01((u - 0.86) / 0.14), 1.5);
    const prof = (z) => {
        const u = clamp01(uOf(z)), s = P.prof(u), k = nose(u);
        return { h0: Math.max(s.h0 * k, 0.004), h1: Math.max(s.h1 * k, 0.004), w: Math.max(s.w * k, 0.004), y: s.y };
    };
    const S = P.seg, R = P.rings;
    for (let i = 0; i <= R; i++) {
        const u = i / R, z = zt + u * span;
        const s = prof(z);
        const rp = prof(z - 0.02 * span), rn = prof(z + 0.02 * span);
        const slope = ((rp.h0 + rp.h1) - (rn.h0 + rn.h1)) / (0.08 * span);
        for (let j = 0; j <= S; j++) {
            const a = j / S * PI * 2, c = Math.cos(a), sn = Math.sin(a);
            const h = sn >= 0 ? s.h0 : s.h1;
            pos.push(s.w * c, s.y + h * sn, z);
            let nx = c / s.w, ny = sn / h, nz = -slope * 0.5;
            const l = Math.hypot(nx, ny, nz);
            nor.push(nx / l, ny / l, nz / l);
            uv.push(u, j / S);
        }
    }
    for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) {
        const a = i * (S + 1) + j, b = a + S + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    // cap at the tail base so the peduncle is closed
    const capBase = pos.length / 3, s0 = prof(zt);
    pos.push(0, s0.y, zt); nor.push(0, 0, -1); uv.push(0, 0.5);
    for (let j = 0; j < S; j++) idx.push(capBase, j + 1, j);

    // tail fin: a fan in the midline plane
    const base = pos.length / 3;
    const tail = [[0, zt], [P.tailH * 0.4, zt], [P.tailH, -0.5], [0, -0.5 + P.notch], [-P.tailH, -0.5], [-P.tailH * 0.4, zt]];
    for (const t of tail) {
        pos.push(0, t[0], t[1]); nor.push(1, 0, 0);
        uv.push(1 + (zt - t[1]) / (zt + 0.5), (t[0] / P.tailH + 1) * 0.5);
    }
    for (let k = 1; k < tail.length - 1; k++) idx.push(base, base + k, base + k + 1);

    // midline fins along the back (side +1) or belly (side -1)
    const sheet = (part, z0, z1, side, hFn) => {
        const b = pos.length / 3, n = 6;
        for (let k = 0; k <= n; k++) {
            const z = z0 + (z1 - z0) * k / n, s = prof(z);
            const yb = s.y + (side > 0 ? s.h0 : -s.h1) * 0.85;
            pos.push(0, yb, z); nor.push(1, 0, 0); uv.push(part + k / n, 0);
            pos.push(0, yb + side * hFn(k / n), z); nor.push(1, 0, 0); uv.push(part + k / n, 1);
        }
        for (let k = 0; k < n; k++) {
            const a = b + k * 2;
            idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
    };
    if (P.dorsal) sheet(2, P.dorsal.z0, P.dorsal.z1, 1, (k) => P.dorsal.h * Math.pow(Math.sin(PI * Math.pow(k, P.dorsal.k || 0.6)), 0.8));
    if (P.anal) sheet(3, P.anal.z0, P.anal.z1, -1, (k) => P.anal.h * Math.pow(Math.sin(PI * Math.pow(k, 0.6)), 0.8));
    if (P.pect) {
        for (const side of [-1, 1]) {
            const z = P.pect.z, s = prof(z), b = pos.length / 3;
            const x = side * s.w * 0.8, y = s.y - s.h1 * 0.25;
            const pts = [[x, y, z], [x, y, z - 0.09], [side * (s.w + P.pect.len), y - P.pect.drop, z - P.pect.len * 0.7]];
            for (const p of pts) { pos.push(p[0], p[1], p[2]); nor.push(0, 1, 0); }
            uv.push(4, 0, 4.02, 0.9, 4.04, 0.5);
            if (side > 0) idx.push(b, b + 1, b + 2); else idx.push(b, b + 2, b + 1);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    geo.setIndex(idx);
    return geo;
}

function rayGeometry(THREE) {
    const pos = [], nor = [], uv = [], idx = [];
    const NA = 26, NB = 8;
    for (let i = 0; i <= NA; i++) {
        const a = i / NA * 2 - 1, aa = Math.abs(a);
        const chord = 0.6 * (1 - Math.pow(aa, 1.7)) + 0.02, zc = 0.3 - 0.42 * a * a;
        for (let j = 0; j <= NB; j++) {
            const b = j / NB;
            pos.push(a, 0.05 * (1 - a * a) * (1 - Math.pow(2 * b - 1, 2)), zc + (0.5 - b) * chord);
            nor.push(0, 1, 0);
            uv.push(b, i / NA);
        }
    }
    for (let i = 0; i < NA; i++) for (let j = 0; j < NB; j++) {
        const p = i * (NB + 1) + j, q = p + NB + 1;
        idx.push(p, q, p + 1, q, q + 1, p + 1);
    }
    const tb = pos.length / 3;
    pos.push(0, 0.02, 0.3, -0.012, 0, -0.85, 0, 0.02, 0.3, 0.012, 0, -0.85);
    for (let k = 0; k < 4; k++) { nor.push(0, 1, 0); uv.push(k < 2 ? 0 : 1, k % 2); }
    idx.push(tb, tb + 1, tb + 2, tb + 1, tb + 3, tb + 2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    geo.setIndex(idx);
    return geo;
}

// ---------------------------------------------------------------- fish shaders
const FISH_VERT = /* glsl */ `
attribute vec3 iPos; attribute vec3 iDir; attribute vec2 iDyn; attribute vec2 iTail; attribute vec2 iMisc;
uniform float uTime; uniform vec4 uFlex;
varying vec3 vW; varying vec3 vN; varying vec2 vU;
void main() {
    vec3 f = normalize(iDir + vec3(0.0, 1e-4, 0.0));
    vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), f));
    vec3 up = cross(f, r);
    float cb = cos(iDyn.y), sb = sin(iDyn.y);
    vec3 rb = r * cb + up * sb, ub = up * cb - r * sb;
    vec3 p = position;
    float s = clamp(0.5 - p.z, 0.0, 1.4);
    float ph = uTime * iTail.x + iTail.y;
    p.x += sin(ph - s * uFlex.y) * uFlex.x * (0.5 + 0.5 * iDyn.x) * s * s;
    p.y += sin(ph * 0.5 + abs(p.x) * uFlex.w) * uFlex.z * pow(abs(p.x) * 2.0, 1.5);
    float sc = iMisc.x;
    vW = iPos + (rb * p.x + ub * p.y + f * p.z) * sc;
    vN = normalize(rb * normal.x + ub * normal.y + f * normal.z);
    vU = uv;
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;

function fishFragment(body, fin) {
    return DEF + COMMON + /* glsl */ `
varying vec3 vW; varying vec3 vN; varying vec2 vU;
float band(float x, float c, float w) { return smoothstep(w, w * 0.55, abs(x - c)); }
float eyeOf(float u, float sd, float eu, float r) {
    return 1.0 - smoothstep(r * 0.7, r, length(vec2((u - eu) * 2.4, sd - 0.07)));
}
void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    float part = floor(vU.x + 0.001);
    vec2 q = vec2(fract(vU.x + 0.001), vU.y);
    float sd = min(q.y, 1.0 - q.y);
    float top = 0.5 + 0.5 * cos(q.y * 6.2832);
    float u = q.x;
    vec3 alb, emit = vec3(0.0);
    if (part < 0.5) {
        ${body}
    } else {
        alb = ${fin};
        alb *= 0.9 + 0.1 * sin(q.y * 30.0 + q.x * 9.0);
        alb = mix(alb, alb * 0.8, smoothstep(0.75, 1.0, q.y));
        n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.55));
    }
    vec3 V = normalize(uCam - vW);
    float ndl = max(dot(n, uLight), 0.0);
    float sky = 0.5 + 0.5 * n.y;
    float fill = max(dot(n, vec3(0.0, 0.35, 1.0)), 0.0);
    vec3 col = alb * (0.46 + 0.38 * sky + 0.5 * ndl + 0.3 * fill);
    col += alb * caustic(vW.xz * 0.62, uTime * 0.55) * vec3(1.0, 1.0, 0.9) * 0.55 * max(n.y, 0.0);
    float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
    col += rim * vec3(0.5, 0.85, 0.88) * 0.4 * (0.3 + 0.7 * sky);
    col += emit;
    col = applyFog(col, vW);
    gl_FragColor = vec4(col, 1.0);
}
`;
}

// ---------------------------------------------------------------- species
const sinP = (u, e) => Math.pow(Math.max(Math.sin(PI * clamp01(u)), 0), e);
const SPECIES = [
    { name: 'darts', size: 0.7, n: 90, flex: [0.05, 7.5, 0, 0], beat: [8.5, 1.4],
      prof: (u) => { const b = Math.max(sinP(u * 0.9 + 0.07, 0.9), 0.1 + 0.03 * u); return { h0: 0.085 * b, h1: 0.07 * b, w: 0.042 * b, y: 0 }; },
      geo: { tail: 0.28, seg: 10, rings: 12, tailH: 0.17, notch: 0.08, dorsal: { z0: -0.04, z1: 0.15, h: 0.05 }, anal: { z0: -0.22, z1: -0.1, h: 0.04 }, pect: { z: 0.2, len: 0.06, drop: 0.03 } },
      fin: 'vec3(0.86, 0.60, 0.62)',
      body: `vec3 silver = mix(vec3(0.62, 0.70, 0.80), vec3(0.90, 0.94, 0.97), top);
        alb = mix(vec3(0.84, 0.88, 0.90), silver, smoothstep(0.34, 0.46, sd));
        alb = mix(alb, vec3(0.18, 0.24, 0.32), smoothstep(0.84, 0.96, u));
        float stripe = smoothstep(0.085, 0.05, sd) * smoothstep(0.9, 0.8, u);
        alb = mix(alb, vec3(0.25, 0.88, 1.0), stripe);
        emit = vec3(0.15, 0.72, 1.0) * stripe * 0.5;
        float red = smoothstep(0.045, 0.07, sd) * smoothstep(0.2, 0.16, sd) * smoothstep(0.72, 0.56, u);
        alb = mix(alb, vec3(0.96, 0.2, 0.32), red);
        emit += vec3(0.9, 0.12, 0.2) * red * 0.25;
        alb = mix(alb, vec3(0.02, 0.03, 0.04), eyeOf(u, sd, 0.905, 0.05));`,
      school: { rC: 2.4, rS: 0.6, wC: 0.6, wA: 1.2, wS: 2.5, sp: [1.8, 3.8], maxA: 6, cruise: 2.8, y: [3.2, 7.0], start: [-1.5, 4.8, -4], spread: 2.4 } },
    { name: 'banded', size: 1.35, n: 30, flex: [0.04, 5.5, 0, 0], beat: [4.2, 0.7],
      prof: (u) => { const b = Math.max(sinP(u, 0.5), 0.06); return { h0: 0.25 * b, h1: 0.23 * b, w: 0.05 * b, y: 0 }; },
      geo: { tail: 0.2, seg: 16, rings: 16, tailH: 0.13, notch: 0.03, dorsal: { z0: -0.05, z1: 0.3, h: 0.17, k: 0.32 }, anal: { z0: -0.25, z1: 0.08, h: 0.12 }, pect: { z: 0.22, len: 0.14, drop: 0.05 } },
      fin: 'vec3(1.0, 0.78, 0.22)',
      body: `alb = mix(vec3(0.97, 0.9, 0.74), vec3(0.95, 0.72, 0.22), smoothstep(0.2, 0.45, sd));
        float uu = u + (sd - 0.1) * 0.07;
        float b = clamp(band(uu, 0.2, 0.045) + band(uu, 0.5, 0.05) + band(uu, 0.8, 0.035), 0.0, 1.0);
        alb = mix(alb, vec3(0.09, 0.07, 0.08), b);
        alb = mix(alb, vec3(0.02, 0.02, 0.03), eyeOf(u, sd, 0.9, 0.04));`,
      school: { rC: 3.6, rS: 1.3, wC: 0.5, wA: 1.0, wS: 2.0, sp: [0.9, 2.0], maxA: 3, cruise: 1.4, y: [1.6, 6.2], start: [2, 3.6, -4.5], spread: 2.8 } },
    { name: 'amber', size: 1.25, n: 24, flex: [0.035, 5, 0, 0], beat: [4.6, 0.6],
      prof: (u) => { const b = Math.max(sinP(u, 0.45), 0.06); return { h0: 0.3 * b, h1: 0.3 * b, w: 0.038 * b, y: 0 }; },
      geo: { tail: 0.18, seg: 16, rings: 16, tailH: 0.14, notch: 0.04, dorsal: { z0: -0.06, z1: 0.32, h: 0.13 }, anal: { z0: -0.2, z1: 0.1, h: 0.11 }, pect: { z: 0.2, len: 0.1, drop: 0.04 } },
      fin: 'vec3(0.30, 0.36, 0.78)',
      body: `float e = pow(abs(u - 0.5) * 2.0, 1.6);
        alb = mix(vec3(1.0, 0.52, 0.04), vec3(0.88, 0.24, 0.03), smoothstep(0.4, 1.0, e));
        alb = mix(alb, vec3(1.0, 0.8, 0.4), smoothstep(0.34, 0.45, sd) * (1.0 - e) * 0.6);
        alb = mix(alb, vec3(0.45, 0.1, 0.16), smoothstep(0.86, 1.0, e));
        alb = mix(alb, vec3(0.32, 0.12, 0.34), band(u, 0.84, 0.05) * smoothstep(0.3, 0.2, sd));
        alb = mix(alb, vec3(0.03, 0.02, 0.03), eyeOf(u, sd, 0.85, 0.035));`,
      school: { rC: 3.4, rS: 1.25, wC: 0.45, wA: 0.9, wS: 2.0, sp: [1.0, 2.3], maxA: 3.2, cruise: 1.6, y: [1.0, 5.2], start: [-3.5, 2.6, -5.5], spread: 2.6 } },
    { name: 'ribbon', size: 1.6, n: 26, flex: [0.07, 5, 0, 0], beat: [3.6, 0.9],
      prof: (u) => { const b = 0.5 + 0.5 * sinP(u, 1.0); return { h0: 0.08 * b + 0.014, h1: 0.075 * b + 0.012, w: 0.06 * b + 0.014, y: 0 }; },
      geo: { tail: 0.14, seg: 12, rings: 18, tailH: 0.1, notch: -0.05, dorsal: { z0: 0.02, z1: 0.26, h: 0.04 }, anal: { z0: -0.2, z1: 0.05, h: 0.035 }, pect: { z: 0.22, len: 0.08, drop: 0.03 } },
      fin: 'vec3(0.95, 0.6, 0.16)',
      body: `alb = mix(vec3(0.98, 0.9, 0.7), vec3(0.9, 0.64, 0.16), top);
        float uu = u * 6.0 + sd * 0.5 + sin(sd * 9.0) * 0.1;
        float bar = smoothstep(0.6, 0.75, sin(uu * PI) * 0.5 + 0.5) * smoothstep(0.42, 0.34, sd);
        alb = mix(alb, vec3(0.16, 0.1, 0.06), bar);
        alb = mix(alb, vec3(0.03, 0.03, 0.03), eyeOf(u, sd, 0.9, 0.035));`,
      school: { rC: 3.8, rS: 1.1, wC: 0.35, wA: 0.8, wS: 2.0, sp: [0.8, 1.9], maxA: 2.5, cruise: 1.3, y: [0.9, 3.4], start: [3, 1.8, -3.2], spread: 2.2 } },
];

const RAY_BODY = `float a = abs(q.y * 2.0 - 1.0);
    if (n.y > 0.0) {
        alb = mix(vec3(0.07, 0.10, 0.17), vec3(0.16, 0.20, 0.27), q.x);
        vec2 cell = floor(vec2(q.x * 7.0, q.y * 12.0));
        vec2 f = fract(vec2(q.x * 7.0, q.y * 12.0)) - 0.5 - (vec2(hash21(cell), hash21(cell + 7.0)) - 0.5) * 0.5;
        float spot = (1.0 - smoothstep(0.12, 0.2, length(f))) * step(0.45, hash21(cell + 3.0));
        alb = mix(alb, vec3(0.92, 0.96, 0.98), spot * (0.4 + 0.6 * a));
        alb += vec3(0.1, 0.14, 0.12) * pow(a, 4.0);
    } else { alb = vec3(0.78, 0.84, 0.86) - 0.2 * a; }`;

// ---------------------------------------------------------------- schooling
const BOX = { x: 8.6, z0: -7.6, z1: -0.9 };
function makeSchool(THREE, S, n, rng, base, mat) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('normal', base.getAttribute('normal'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    geo.setIndex(base.getIndex());
    const ip = new Float32Array(n * 3), id = new Float32Array(n * 3), iD = new Float32Array(n * 2);
    const iT = new Float32Array(n * 2), iM = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
        iT.set([S.beat[0] * (0.85 + rng() * 0.3), rng() * 6.28], i * 2);
        iM.set([S.size * (0.8 + rng() * 0.4), 0], i * 2);
    }
    const mk = (name, arr, size, dyn) => { const a = new THREE.InstancedBufferAttribute(arr, size); if (dyn) a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    const aP = mk('iPos', ip, 3, true), aD = mk('iDir', id, 3, true), aY = mk('iDyn', iD, 2, true);
    mk('iTail', iT, 2); mk('iMisc', iM, 2);
    geo.instanceCount = n;
    const p = new Float32Array(n * 3), v = new Float32Array(n * 3), off = new Float32Array(n), bank = new Float32Array(n), py = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const c = S.start, k = i * 3;
        p[k] = c[0] * (BOX.x / 8.6) + (rng() - 0.5) * 2 * S.spread;
        p[k + 1] = Math.min(S.y[1] - 0.5, Math.max(S.y[0] + 0.5, c[1] + (rng() - 0.5) * 2 * S.spread));
        p[k + 2] = Math.min(BOX.z1 - 0.5, Math.max(BOX.z0 + 0.5, c[2] + (rng() - 0.5) * 2 * S.spread));
        const a = rng() * 6.28, sp = S.cruise * (0.8 + rng() * 0.4);
        v[k] = Math.sin(a) * sp; v[k + 2] = Math.cos(a) * sp;
        off[i] = rng() * 6.28;
        py[i] = Math.atan2(v[k], v[k + 2]);
        id.set([0, 0, 1], k);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    return { n, p, v, off, bank, py, ip, id, iD, aP, aD, aY, mesh, base };
}

function schoolStep(s, S, dt, t, obstacles) {
    const n = s.n, p = s.p, v = s.v, M = 2.2;
    const r2 = S.rC * S.rC, s2 = S.rS * S.rS, ylo = S.y[0], yhi = S.y[1];
    for (let i = 0; i < n; i++) {
        const k = i * 3, px = p[k], py = p[k + 1], pz = p[k + 2];
        let cx = 0, cy = 0, cz = 0, ax = 0, ay = 0, az = 0, sx = 0, sy = 0, sz = 0, cnt = 0;
        for (let j = 0; j < n; j++) {
            if (j === i) continue;
            const m = j * 3, dx = px - p[m], dy = py - p[m + 1], dz = pz - p[m + 2];
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < r2) {
                cnt++; cx += p[m]; cy += p[m + 1]; cz += p[m + 2];
                ax += v[m]; ay += v[m + 1]; az += v[m + 2];
                if (d2 < s2 && d2 > 1e-6) { const w = 1 / d2; sx += dx * w; sy += dy * w; sz += dz * w; }
            }
        }
        let fx = 0, fy = 0, fz = 0;
        if (cnt) {
            const ic = 1 / cnt;
            fx = (cx * ic - px) * S.wC + (ax * ic - v[k]) * S.wA + sx * S.wS;
            fy = (cy * ic - py) * S.wC + (ay * ic - v[k + 1]) * S.wA + sy * S.wS;
            fz = (cz * ic - pz) * S.wC + (az * ic - v[k + 2]) * S.wA + sz * S.wS;
        }
        const o = s.off[i];
        fx += 0.3 * Math.sin(t * 0.37 + o); fy += 0.15 * Math.sin(t * 0.23 + o * 1.7) + (ylo + yhi - 2 * py) * 0.02; fz += 0.3 * Math.cos(t * 0.29 + o);
        const fl = Math.hypot(fx, fy, fz), lim = S.maxA;
        if (fl > lim) { const g = lim / fl; fx *= g; fy *= g; fz *= g; }
        // walls and rocks: stronger than any social force
        const wall = (d) => { const x = 1 - d / M; return x > 0 ? 14 * x * x : 0; };
        fx += wall(BOX.x - px) - wall(px + BOX.x);
        fy += (wall(yhi - py) - wall(py - ylo)) * 0.45;
        fz += wall(BOX.z1 - pz) - wall(pz - BOX.z0);
        for (let q = 0; q < obstacles.length; q++) {
            const r = obstacles[q], dx = px - r.x, dy = py - r.y, dz = pz - r.z, rr = r.r + 1.3;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (d < rr) { const g = 18 * Math.pow(1 - d / rr, 2) / Math.max(d, 0.05); fx += dx * g; fy += dy * g * 0.15; fz += dz * g; }
        }
        v[k] += fx * dt; v[k + 1] += fy * dt; v[k + 2] += fz * dt;
        let sp = Math.hypot(v[k], v[k + 1], v[k + 2]) || 1e-3;
        const sp2 = Math.min(S.sp[1], Math.max(S.sp[0], sp));
        if (sp > 0.05) {
            const g = sp2 / sp;
            v[k] *= g; v[k + 2] *= g;
            v[k + 1] = Math.max(-0.22 * sp2, Math.min(0.22 * sp2, v[k + 1] * g * 0.9));
            sp = sp2;
        }
        p[k] = Math.min(BOX.x - 0.15, Math.max(-BOX.x + 0.15, p[k] + v[k] * dt));
        p[k + 1] = Math.min(yhi - 0.15, Math.max(ylo + 0.15, p[k + 1] + v[k + 1] * dt));
        p[k + 2] = Math.min(BOX.z1 - 0.15, Math.max(BOX.z0 + 0.15, p[k + 2] + v[k + 2] * dt));
    }
}

function schoolWrite(s, S, dt) {
    const n = s.n, p = s.p, v = s.v, sp = S.sp;
    for (let i = 0; i < n; i++) {
        const k = i * 3;
        const l = Math.hypot(v[k], v[k + 1], v[k + 2]) || 1;
        s.ip[k] = p[k]; s.ip[k + 1] = p[k + 1]; s.ip[k + 2] = p[k + 2];
        s.id[k] = v[k] / l; s.id[k + 1] = v[k + 1] / l; s.id[k + 2] = v[k + 2] / l;
        const yaw = Math.atan2(v[k], v[k + 2]);
        let d = yaw - s.py[i];
        if (d > PI) d -= 2 * PI; else if (d < -PI) d += 2 * PI;
        s.py[i] = yaw;
        const target = Math.max(-0.55, Math.min(0.55, -d / dt * 0.45));
        s.bank[i] += (target - s.bank[i]) * Math.min(1, dt * 6);
        s.iD[i * 2] = (l - sp[0]) / (sp[1] - sp[0]);
        s.iD[i * 2 + 1] = s.bank[i];
    }
    s.aP.needsUpdate = true; s.aD.needsUpdate = true; s.aY.needsUpdate = true;
}

function fishMaterial(THREE, uni, flex, frag) {
    const mat = new THREE.ShaderMaterial({
        uniforms: Object.assign({}, uni, { uTime: { value: 0 }, uFlex: { value: flex } }),
        side: THREE.DoubleSide,
        vertexShader: FISH_VERT,
        fragmentShader: frag,
    });
    return mat;
}

// ---------------------------------------------------------------- rays: a slow closed-form circuit
function makeRay(THREE, uni, rng, n) {
    const geo = new THREE.InstancedBufferGeometry();
    const base = rayGeometry(THREE);
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('normal', base.getAttribute('normal'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    geo.setIndex(base.getIndex());
    base.dispose();
    const mk = (name, size, n2) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n2 * size), size); geo.setAttribute(name, a); return a; };
    const aP = mk('iPos', 3, n), aD = mk('iDir', 3, n), aY = mk('iDyn', 2, n), aT = mk('iTail', 2, n), aM = mk('iMisc', 2, n);
    geo.instanceCount = n;
    const ph = [rng() * 6.28, rng() * 6.28], sz = [1.7, 1.25], yo = [0, 0.7];
    for (let i = 0; i < n; i++) { aT.array[i * 2] = 2.0 + rng() * 0.4; aT.array[i * 2 + 1] = rng() * 6.28; aM.array[i * 2] = sz[i]; }
    const mat = fishMaterial(THREE, uni, [0, 1, 0.11, 2.4], fishFragment(RAY_BODY, 'vec3(0.2, 0.26, 0.36)'));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const at = (t, i) => {
        const w = 0.13 + i * 0.03, a = t * w + ph[i];
        return [1.5 + 6.0 * Math.sin(a), 2.4 + yo[i] + 0.9 * Math.sin(a * 1.6 + 1), -4.6 + 2.2 * Math.sin(2 * a + 0.6)];
    };
    return {
        mesh, clock: mat.uniforms.uTime, update(t) {
            for (let i = 0; i < n; i++) {
                const a = at(t, i), b = at(t - 0.05, i), k = i * 3;
                aP.array[k] = a[0]; aP.array[k + 1] = a[1]; aP.array[k + 2] = a[2];
                const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2], l = Math.hypot(dx, dy, dz) || 1;
                aD.array[k] = dx / l; aD.array[k + 1] = dy / l; aD.array[k + 2] = dz / l;
                const yaw = Math.atan2(dx, dz), yaw0 = Math.atan2(at(t - 0.2, i)[0] - at(t - 0.25, i)[0], at(t - 0.2, i)[2] - at(t - 0.25, i)[2]);
                let d = yaw - yaw0; if (d > PI) d -= 2 * PI; else if (d < -PI) d += 2 * PI;
                aY.array[i * 2] = 0.6; aY.array[i * 2 + 1] = 0.25 * Math.tanh(dx * 60.0);
            }
            aP.needsUpdate = true; aD.needsUpdate = true; aY.needsUpdate = true;
        },
    };
}

// ---------------------------------------------------------------- saver
export default {
    id: 'aquarium',
    async create(canvas, ctx) {
        const { THREE } = ctx;
        const low = ctx.quality === 'low', high = ctx.quality === 'high';
        BOX.x = 8.6;
        const k = low ? 0.45 : high ? 1 : 0.75;
        DEF = '#define CSTEPS ' + (low ? 3 : high ? 5 : 4) + '\n';
        const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
        renderer.setPixelRatio(ctx.pixelRatio);
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 400);
        const uni = {
            uTime: { value: 0 },
            uCam: { value: new THREE.Vector3() },
            uLight: { value: new THREE.Vector3(-0.3, 1, 0.6).normalize() },
        };
        const layout = stream(ctx.seed, 'layout');

        // rocks: big framing stones, two the fish must steer around, and a far ridge for depth
        const rockDefs = [
            { x: -3.6, y: 0.5, z: -4.6, sx: 1.3, sy: 0.75, sz: 1.0 },
            { x: 4.2, y: 0.4, z: -3.2, sx: 1.0, sy: 0.55, sz: 0.8 },
            { x: -1.4, y: 0.2, z: -6.9, sx: 0.55, sy: 0.3, sz: 0.5 },
            { x: 6.9, y: 0.3, z: -6.6, sx: 0.9, sy: 0.5, sz: 0.75 },
            { x: -7.4, y: 0.45, z: -7.4, sx: 1.0, sy: 0.62, sz: 0.85 },
            { x: -9.8, y: 0.9, z: -2.6, sx: 1.7, sy: 1.5, sz: 1.5 },
            { x: 9.9, y: 1.0, z: -4.2, sx: 1.8, sy: 1.6, sz: 1.6 },
        ];
        for (let i = 0; i < 6; i++) rockDefs.push({ x: -13 + i * 5.4 + (layout() - 0.5) * 2, y: 0.6, z: -13 - layout() * 4, sx: 2.6 + layout() * 1.6, sy: 1.3 + layout() * 0.9, sz: 2.2 });
        const obstacles = rockDefs.slice(0, 2).map((r) => ({ x: r.x, y: r.y + r.sy * 0.5, z: r.z, r: Math.max(r.sx, r.sz) * 1.15 }));
        scene.add(makeBackdrop(THREE, uni));
        scene.add(makeSand(THREE, uni, low ? 56 : 96));
        scene.add(makeRocks(THREE, uni, rockDefs, stream(ctx.seed, 'rocks')));

        // plants: kelp walls left and right, bushes on the rocks, a band behind, grass on the sand
        const spots = [];
        const blade = (x, z, h, w, rr) => spots.push({ x, y: 0, z, yaw: (rr() - 0.5) * 2.4, h: h * (0.7 + rr() * 0.6), ph: rr() * 6.28, bend: (rr() - 0.5) * 1.6, w, hue: rr(), rate: 0.6 + rr() * 0.5 });
        const pr = stream(ctx.seed, 'plants');
        const count = (c) => Math.round(c * k);
        for (let i = 0; i < count(150); i++) { const side = i % 2 ? 1 : -1; blade(side * (5.4 + pr() * 4.6 + pr() * 2), -7.5 + pr() * 6.5, 5.5, 0.36, pr); }
        for (let i = 0; i < count(70); i++) blade(-12 + pr() * 24, -10.5 - pr() * 3.5, 2.4, 0.24, pr);
        for (let i = 0; i < count(50); i++) { const r = rockDefs[i % 7]; blade(r.x + (pr() - 0.5) * r.sx * 2.4, r.z + (pr() - 0.5) * r.sz * 2.4, 1.5, 0.2, pr); }
        for (let i = 0; i < count(320); i++) blade(-15 + pr() * 30, -9.5 + pr() * 10, 0.55, 0.075, pr);
        scene.add(makePlants(THREE, uni, spots, low));

        const columns = [{ x: -3.6, y: 0.8, z: -4.6 }, { x: 4.2, y: 0.7, z: -3.2 }, { x: -7.4, y: 0.9, z: -7.4 }];
        scene.add(makeBubbles(THREE, uni, columns, Math.round((low ? 14 : high ? 44 : 26)), stream(ctx.seed, 'bubbles')));
        scene.add(makeShafts(THREE, uni, Math.round((low ? 6 : high ? 16 : 10)), stream(ctx.seed, 'shafts')));
        scene.add(makeMotes(THREE, uni, Math.round((low ? 90 : high ? 320 : 180)), stream(ctx.seed, 'motes')));

        // fish: one instanced draw per species, plus the rays
        const schools = [];
        SPECIES.forEach((S) => {
            const n = Math.max(4, Math.round(S.n * k));
            const base = fishGeometry(THREE, Object.assign({ prof: S.prof }, S.geo));
            const mat = fishMaterial(THREE, uni, S.flex, fishFragment(S.body, S.fin));
            const cfg = Object.assign({ beat: S.beat, size: S.size }, S.school);
            const s = makeSchool(THREE, cfg, n, stream(ctx.seed, S.name), base, mat);
            schools.push({ s, S: cfg, clock: mat.uniforms.uTime });
            scene.add(s.mesh);
        });
        const ray = makeRay(THREE, uni, stream(ctx.seed, 'ray'), low ? 1 : 2);
        scene.add(ray.mesh);
        ray.clock.value = 0;

                const ambient = ctx.reducedMotion ? 0.05 : 1, swim = ctx.reducedMotion ? 0.02 : 1;
        const look = new THREE.Vector3();
        let aspect = 16 / 9, handle = 0, steps = 0, fish = 0;
        schools.forEach((o) => { fish += o.s.n; schoolWrite(o.s, o.S, 1 / 60); });
        const frame = (now) => {
            handle = 0;
            const t = now * 0.001 * ambient, tf = now * 0.001 * swim;
            const target = Math.floor(tf * 60 + 1e-4);
            let n = 0;
            while (steps < target && n < 6) { schools.forEach((o) => schoolStep(o.s, o.S, 1 / 60, steps / 60, obstacles)); steps++; n++; }
            schools.forEach((o) => schoolWrite(o.s, o.S, 1 / 60));
            ray.update(tf);
            schools.forEach((o) => { o.clock.value = tf; });
            uni.uTime.value = t;
            const port = aspect < 1 ? 1 : 0, d = 1 + port * (1 - aspect) * 0.5;
            camera.position.set(1.1 * Math.sin(t * 0.07), 4.3 - 1.3 * port + 0.3 * Math.sin(t * 0.05 + 1), 9.4 * d + 0.4 * Math.sin(t * 0.037));
            look.set(0.5 * Math.sin(t * 0.045), 3.9 + 0.4 * port + 0.2 * Math.sin(t * 0.06), -4);
            camera.lookAt(look);
            uni.uCam.value.copy(camera.position);
            scene.children[0].position.copy(camera.position);
            renderer.render(scene, camera);
            handle = ctx.clock.requestFrame(frame);
        };
        await renderer.compileAsync(scene, camera).catch(() => {});
        return {
            start() { if (!handle) handle = ctx.clock.requestFrame(frame); },
            stop() { ctx.clock.cancelFrame(handle); handle = 0; },
            resize(w, h) {
                renderer.setSize(w, h, false);
                aspect = w / Math.max(h, 1);
                camera.aspect = aspect;
                camera.fov = aspect < 1 ? Math.min(66, 46 / aspect) : 46;
                BOX.x = aspect < 1 ? 4.4 : 8.6;
                camera.updateProjectionMatrix();
            },
            stats() { return { fish, plants: spots.length, rays: low ? 1 : 2, quality: ctx.quality }; },
            dispose() {
                schools.forEach((o) => o.s.base.dispose());
                scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
                renderer.dispose();
            },
        };
    },
};
