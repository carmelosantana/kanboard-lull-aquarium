// Aquarium screensaver: schooling fish in a planted tank.
const Q = {
  low:    { fish: [5, 4, 6], bubbles: 45, motes: 60, plants: 26, rays: 4 },
  medium: { fish: [9, 7, 11], bubbles: 80, motes: 110, plants: 42, rays: 5 },
  high:   { fish: [14, 10, 16], bubbles: 120, motes: 170, plants: 60, rays: 6 },
};
const BOUNDS = { x: 11.5, yMin: 0.7, yMax: 6.6, z: 5.2 };

function fishGeometry(THREE, L, H, W, tailH) {
  const nx = 11, nr = 10;
  const pos = [], aLocal = [], aFin = [], idx = [];
  for (let i = 0; i <= nx; i++) {
    const t = i / nx; // 0 tail peduncle -> 1 nose
    const x = -L * 0.42 + t * L * 0.92;
    const shape = Math.sin(Math.PI * (0.10 + 0.82 * t));
    const ry = (H * 0.5) * Math.max(0.06, shape);
    const rz = (W * 0.5) * Math.max(0.08, shape);
    for (let j = 0; j <= nr; j++) {
      const a = (j / nr) * Math.PI * 2;
      const y = Math.cos(a) * ry, z = Math.sin(a) * rz;
      pos.push(x, y, z); aLocal.push(x, y, z); aFin.push(0);
    }
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nr; j++) {
    const a = i * (nr + 1) + j, b = a + nr + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  // tail fin: vertical fan behind peduncle, plus small dorsal fin
  const base = pos.length / 3;
  const tx = -L * 0.42;
  const tv = [
    [tx, 0, 0], [tx - L * 0.30, tailH, 0], [tx - L * 0.34, tailH * 0.25, 0],
    [tx - L * 0.34, -tailH * 0.25, 0], [tx - L * 0.30, -tailH, 0],
    [tx + L * 0.10, H * 0.42, 0], [tx + L * 0.28, H * 0.62, 0], [tx + L * 0.42, H * 0.40, 0],
  ];
  for (const v of tv) { pos.push(v[0], v[1], v[2]); aLocal.push(v[0], v[1], v[2]); aFin.push(1); }
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3, base, base + 3, base + 4);
  idx.push(base + 5, base + 6, base + 7);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aLocal', new THREE.Float32BufferAttribute(aLocal, 3));
  g.setAttribute('aFin', new THREE.Float32BufferAttribute(aFin, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function bladeGeometry(THREE) {
  const seg = 6, pos = [], aLocal = [], idx = [], uv = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, y = t * 1.6, w = 0.15 * (1 - t * 0.7);
    pos.push(-w, y, 0, w, y, 0); aLocal.push(0, y, 0, 0, y, 0); uv.push(0, t, 1, t);
  }
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aLocal', new THREE.Float32BufferAttribute(aLocal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const FISH_VERT = `
uniform float uTime;
attribute vec3 aLocal;
attribute float aFin;
attribute float iPhase;
attribute float iFreq;
varying vec3 vLocal; varying vec3 vNormal; varying float vFin; varying float vFog; varying vec3 vWp;
void main(){
  vLocal = aLocal; vFin = aFin;
  vec3 p = position;
  float tailW = pow(clamp((0.15 - aLocal.x) * 1.4, 0.0, 1.0), 1.6);
  float wave = sin(uTime * iFreq + iPhase * 6.2831 + aLocal.x * 2.2);
  p.z += wave * tailW * 0.16;
  p.z += sin(uTime * iFreq * 0.5 + iPhase * 6.2831) * 0.02;
  vec4 wp = instanceMatrix * vec4(p, 1.0);
  vec4 world = modelMatrix * wp;
  vWp = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vec4 mv = viewMatrix * world;
  vFog = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FISH_FRAG = `
uniform vec3 uBase; uniform vec3 uBelly; uniform vec3 uAccent; uniform float uPattern;
uniform vec3 uFogColor;
varying vec3 vLocal; varying vec3 vNormal; varying float vFin; varying float vFog; varying vec3 vWp;
void main(){
  vec3 col = mix(uBelly, uBase, smoothstep(-0.25, 0.3, vLocal.y));
  float x = vLocal.x;
  if (uPattern < 0.5) {
    // banded amber: white bands
    float band = smoothstep(0.03, 0.06, abs(x - 0.08)) * smoothstep(0.10, 0.06, abs(x - 0.08));
    float band2 = smoothstep(0.02, 0.05, abs(x + 0.28)) * smoothstep(0.09, 0.05, abs(x + 0.28));
    col = mix(col, vec3(0.96, 0.95, 0.90), max(band, band2) * 0.9);
    col = mix(col, uAccent, step(abs(x - 0.30), 0.05) * 0.6);
  } else if (uPattern < 1.5) {
    // deep blue with pale underside and dark saddle
    col = mix(col, vec3(0.10, 0.16, 0.42), smoothstep(0.05, 0.2, vLocal.y) * 0.55);
    col = mix(col, vec3(0.98, 0.82, 0.25), step(abs(vLocal.y) , 0.03) * step(0.2, x) * 0.0);
    col = mix(col, uAccent, smoothstep(0.12, 0.02, abs(x + 0.05)) * smoothstep(0.0, 0.15, vLocal.y) * 0.5);
  } else {
    // silver with a lateral stripe
    float stripe = smoothstep(0.05, 0.015, abs(vLocal.y - 0.01));
    col = mix(col, uAccent, stripe * 0.65);
    col += vec3(0.10) * smoothstep(0.0, 0.25, vLocal.y);
  }
  if (vFin > 0.5) col = mix(col, uAccent, 0.45);
  // simple eye: dark spot near head on the side facing viewer-ish (both sides via abs z of local normal)
  vec3 N = normalize(vNormal);
  float ed = length(vec2((x - 0.33) * 3.2, (vLocal.y - 0.07) * 5.0));
  float eye = smoothstep(0.38, 0.18, ed) * step(0.45, abs(N.z));
  col = mix(col, vec3(0.03, 0.03, 0.05), eye);
  vec3 L = normalize(vec3(0.25, 0.85, 0.45));
  float diff = 0.58 + 0.48 * max(dot(N, L), 0.0);
  float rim = pow(1.0 - abs(dot(N, vec3(0.0, 0.0, 1.0))), 2.0) * 0.12;
  col *= diff; col += rim;
  float fogF = 1.0 - exp(-0.028 * vFog);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

const SAND_VERT = `
varying vec2 vUv; varying float vFog;
void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position,1.0); vec4 mv = viewMatrix * wp; vFog = -mv.z; gl_Position = projectionMatrix * mv; }`;
const SAND_FRAG = `
uniform float uTime; uniform vec3 uFogColor;
varying vec2 vUv; varying float vFog;
float caust(vec2 p, float t){
  float c = 0.0;
  c += sin(p.x * 9.0 + t * 0.9) * sin(p.y * 7.0 - t * 0.7);
  c += sin((p.x + p.y) * 12.0 - t * 1.1) * 0.6;
  c += sin(length(p - vec2(0.5)) * 22.0 - t * 1.3) * 0.4;
  return pow(max(c * 0.33 + 0.5, 0.0), 3.0);
}
void main(){
  vec2 p = vUv * vec2(7.0, 4.0);
  float grain = fract(sin(dot(floor(vUv * vec2(320.0, 180.0)), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 sand = mix(vec3(0.62, 0.54, 0.38), vec3(0.78, 0.69, 0.50), grain * 0.35 + vUv.y * 0.2);
  float ca = caust(p * 0.6, uTime) + caust(p * 1.3 + 3.1, uTime * 1.2) * 0.6;
  vec3 col = sand + vec3(0.55, 0.75, 0.72) * ca * 0.55;
  col *= 0.75 + 0.25 * vUv.y;
  float fogF = 1.0 - exp(-0.045 * vFog);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

const BG_FRAG = `
uniform float uTime; uniform float uSeedOff;
varying vec2 vUv; varying float vFog;
float caust(vec2 p, float t){
  float c = sin(p.x*6.0+t)*sin(p.y*5.0-t*0.8) + sin((p.x+p.y)*9.0-t)*0.5;
  return pow(max(c*0.33+0.5,0.0),3.0);
}
void main(){
  vec3 deep = vec3(0.015, 0.10, 0.16);
  vec3 shallow = vec3(0.06, 0.32, 0.38);
  vec3 col = mix(deep, shallow, pow(vUv.y, 1.4));
  col += vec3(0.10, 0.22, 0.20) * caust(vUv * vec2(5.0,3.0) + uSeedOff, uTime*0.6) * vUv.y;
  float vig = length(vUv - vec2(0.5, 0.45));
  col *= 1.0 - 0.35 * vig;
  gl_FragColor = vec4(col, 1.0);
}`;

const PLANT_VERT = `
uniform float uTime;
attribute float iPhase;
varying vec2 vUv; varying float vFog;
void main(){
  vUv = uv;
  vec3 p = position;
  float bend = pow(uv.y, 2.0);
  p.x += sin(uTime * 0.9 + iPhase * 6.2831 + uv.y * 2.0) * bend * 0.28;
  p.z += cos(uTime * 0.7 + iPhase * 4.0) * bend * 0.12;
  vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vec4 mv = viewMatrix * world;
  vFog = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const PLANT_FRAG = `
uniform vec3 uFogColor;
varying vec2 vUv; varying float vFog;
void main(){
  vec3 col = mix(vec3(0.05, 0.22, 0.10), vec3(0.25, 0.55, 0.28), vUv.y);
  col *= 0.8 + 0.2 * sin(vUv.y * 20.0);
  float fogF = 1.0 - exp(-0.028 * vFog);
  col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

const BUBBLE_VERT = `
uniform float uTime; uniform float uScale;
attribute vec4 aSeed;
varying float vA;
void main(){
  vec3 p = position;
  float h = 7.5;
  float y = mod(p.y + uTime * (0.35 + aSeed.w * 0.5) + aSeed.x * h, h);
  vec3 q = vec3(p.x + sin(uTime * 1.2 + aSeed.y * 6.2831 + y) * 0.18, y - 0.4, p.z);
  vA = 0.25 + 0.55 * aSeed.z;
  vec4 mv = modelViewMatrix * vec4(q, 1.0);
  gl_PointSize = (3.0 + aSeed.z * 7.0) * uScale * (10.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const BUBBLE_FRAG = `
varying float vA;
void main(){
  vec2 d = gl_PointCoord - 0.5; float r = dot(d,d);
  if (r > 0.25) discard;
  float ring = smoothstep(0.25, 0.18, r) - smoothstep(0.12, 0.02, r);
  gl_FragColor = vec4(vec3(0.75, 0.92, 0.95), vA * (0.35 + ring));
}`;

const RAY_FRAG = `
varying vec2 vUv; varying float vFog;
uniform float uTime; uniform float iPhaseF;
void main(){
  float a = pow(vUv.y, 1.6) * (1.0 - abs(vUv.x - 0.5) * 2.0);
  a *= 0.10 + 0.04 * sin(uTime * 0.4 + iPhaseF * 6.2831);
  gl_FragColor = vec4(vec3(0.65, 0.85, 0.80), a);
}`;
const RAY_VERT = `
attribute float iPhase;
varying vec2 vUv; varying float vFog; varying float iPhaseF;
void main(){ vUv = uv; iPhaseF = iPhase; vec4 wp = modelMatrix * instanceMatrix * vec4(position,1.0); vec4 mv = viewMatrix * wp; vFog=-mv.z; gl_Position = projectionMatrix * mv; }`;
// ray frag needs iPhaseF varying: patch via separate frag below

export default {
  id: 'aquarium',
  async create(canvas, ctx) {
    const { THREE } = ctx;
    const rng = ctx.rng;
    const quality = ctx.quality || 'medium';
    const cfg = Q[quality] || Q.medium;
    const reduced = !!ctx.reducedMotion;
    const speedFactor = reduced ? 0.12 : 1;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    renderer.setClearColor(new THREE.Color(0.035, 0.16, 0.22), 1);
    renderer.setPixelRatio(ctx.pixelRatio);
    renderer.autoClear = true;

    const scene = new THREE.Scene();
    const fogColor = new THREE.Color(0.035, 0.16, 0.22);
    scene.fog = new THREE.FogExp2(fogColor.getHex(), 0.028);

    const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.1, 100);
    camera.position.set(0, 2.8, 14);

    const seedOff = rng() * 10;
    const uniformsList = [];
    const mkU = (u) => { uniformsList.push(u); return u; };

    // background wall
    const bgUni = mkU({ uTime: { value: 0 }, uSeedOff: { value: seedOff } });
    const bgMat = new THREE.ShaderMaterial({ uniforms: bgUni, vertexShader: SAND_VERT, fragmentShader: BG_FRAG, depthWrite: false, fog: false });
    const bgGeo = new THREE.PlaneGeometry(60, 36);
    const bg = new THREE.Mesh(bgGeo, bgMat);
    bg.position.set(0, 4, -9.5); bg.renderOrder = -2; bg.frustumCulled = false;
    scene.add(bg);

    // sand floor
    const sandUni = mkU({ uTime: { value: 0 }, uFogColor: { value: new THREE.Color(0.035, 0.16, 0.22) } });
    const sandMat = new THREE.ShaderMaterial({ uniforms: sandUni, vertexShader: SAND_VERT, fragmentShader: SAND_FRAG, fog: false });
    const sandGeo = new THREE.PlaneGeometry(70, 38, 1, 1);
    const sand = new THREE.Mesh(sandGeo, sandMat);
    sand.rotation.x = -Math.PI / 2; sand.position.set(0, -0.55, 3);
    scene.add(sand);

    // rocks (obstacles)
    const rockGeo = new THREE.IcosahedronGeometry(1, 1);
    // jitter rock vertices deterministically from rng
    {
      const p = rockGeo.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
        const j = 0.88 + (h - Math.floor(h)) * 0.24;
        p.setXYZ(i, x * j, y * j * 0.62, z * j);
      }
      rockGeo.computeVertexNormals();
    }
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x5a6670 });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 7);
    const obstacles = [];
    const dummy = new THREE.Object3D();
    const rockDefs = [];
    for (let i = 0; i < 7; i++) {
      const x = -10 + rng() * 20, z = -5 + rng() * 7, s = 0.6 + rng() * 1.1;
      rockDefs.push({ x, z, s });
      dummy.position.set(x, -0.45, z); dummy.scale.set(s, s * 0.7, s);
      dummy.rotation.set(rng() * 0.4, rng() * Math.PI, 0); dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      if (i < 3) obstacles.push({ x, y: 0.4, z, r: s + 0.7 });
    }
    rocks.instanceMatrix.needsUpdate = true;
    scene.add(rocks);
    // soft ambient + directional via Lambert needs lights
    scene.add(new THREE.AmbientLight(0x88aabb, 1.2));
    const dir = new THREE.DirectionalLight(0xdfffee, 1.6); dir.position.set(3, 10, 6); scene.add(dir);

    // plants
    const plantGeo = bladeGeometry(THREE);
    const plantCount = cfg.plants;
    const pPhase = new Float32Array(plantCount);
    for (let i = 0; i < plantCount; i++) pPhase[i] = rng();
    plantGeo.setAttribute('iPhase', new THREE.InstancedBufferAttribute(pPhase, 1));
    const plantUni = mkU({ uTime: { value: 0 }, uFogColor: { value: new THREE.Color(0.035, 0.16, 0.22) } });
    const plantMat = new THREE.ShaderMaterial({ uniforms: plantUni, vertexShader: PLANT_VERT, fragmentShader: PLANT_FRAG, side: THREE.DoubleSide, fog: false });
    const plants = new THREE.InstancedMesh(plantGeo, plantMat, plantCount);
    for (let i = 0; i < plantCount; i++) {
      const x = -12 + rng() * 24, z = -7 + rng() * 10, s = 0.8 + rng() * 1.6;
      dummy.position.set(x, -0.55, z); dummy.scale.set(1, s, 1);
      dummy.rotation.set(0, rng() * Math.PI, 0); dummy.updateMatrix();
      plants.setMatrixAt(i, dummy.matrix);
    }
    plants.instanceMatrix.needsUpdate = true;
    scene.add(plants);

    // god rays as instanced planes
    const rayGeo = new THREE.PlaneGeometry(2.6, 16);
    const rayCount = cfg.rays;
    const rPhase = new Float32Array(rayCount);
    for (let i = 0; i < rayCount; i++) rPhase[i] = rng();
    rayGeo.setAttribute('iPhase', new THREE.InstancedBufferAttribute(rPhase, 1));
    const RAY_FRAG2 = `
uniform float uTime;
varying vec2 vUv; varying float vPhase;
void main(){
  float core = 1.0 - abs(vUv.x - 0.5) * 2.0;
  float a = pow(max(core, 0.0), 1.8) * pow(vUv.y, 1.3) * (0.16 + 0.05 * sin(uTime * 0.35 + vPhase * 6.2831));
  gl_FragColor = vec4(vec3(0.70, 0.90, 0.84), a);
}`;
    const RAY_VERT2 = `
attribute float iPhase;
varying vec2 vUv; varying float vPhase;
void main(){ vUv = uv; vPhase = iPhase; vec4 wp = modelMatrix * instanceMatrix * vec4(position,1.0); gl_Position = projectionMatrix * viewMatrix * wp; }`;
    const rayUni = mkU({ uTime: { value: 0 } });
    const rayMat = new THREE.ShaderMaterial({ uniforms: rayUni, vertexShader: RAY_VERT2, fragmentShader: RAY_FRAG2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const rays = new THREE.InstancedMesh(rayGeo, rayMat, rayCount);
    for (let i = 0; i < rayCount; i++) {
      dummy.position.set(-8 + i * 3.4 + rng() * 1.5, 5.5, -4 - rng() * 2);
      dummy.scale.set(1, 1, 1); dummy.rotation.set(0, 0, 0.28 + rng() * 0.12); dummy.updateMatrix();
      rays.setMatrixAt(i, dummy.matrix);
    }
    rays.instanceMatrix.needsUpdate = true; rays.renderOrder = 3; rays.frustumCulled = false;
    scene.add(rays);

    // fish species
    const species = [
      { L: 1.15, H: 0.46, W: 0.22, tail: 0.30, base: [0.98, 0.52, 0.12], belly: [0.99, 0.72, 0.35], accent: [0.15, 0.10, 0.08], pattern: 0, count: cfg.fish[0], centerPhase: rng() * 6.28, depth: -1.2, cruise: 1.55 },
      { L: 1.35, H: 0.66, W: 0.18, tail: 0.34, base: [0.10, 0.32, 0.85], belly: [0.55, 0.75, 0.95], accent: [0.08, 0.10, 0.30], pattern: 1, count: cfg.fish[1], centerPhase: rng() * 6.28, depth: 1.2, cruise: 1.25 },
      { L: 1.0, H: 0.30, W: 0.13, tail: 0.26, base: [0.72, 0.80, 0.84], belly: [0.92, 0.95, 0.96], accent: [0.15, 0.45, 0.55], pattern: 2, count: cfg.fish[2], centerPhase: rng() * 6.28, depth: 0.2, cruise: 1.9 },
    ];
    const fishSystems = [];
    const fishUniforms = [];
    for (const sp of species) {
      const geo = fishGeometry(THREE, sp.L, sp.H, sp.W, sp.tail);
      const n = sp.count;
      const phases = new Float32Array(n), freqs = new Float32Array(n);
      for (let i = 0; i < n; i++) { phases[i] = rng(); freqs[i] = 5.5 + rng() * 3.5; }
      geo.setAttribute('iPhase', new THREE.InstancedBufferAttribute(phases, 1));
      geo.setAttribute('iFreq', new THREE.InstancedBufferAttribute(freqs, 1));
      const uni = { uTime: { value: 0 }, uBase: { value: new THREE.Color(...sp.base) }, uBelly: { value: new THREE.Color(...sp.belly) }, uAccent: { value: new THREE.Color(...sp.accent) }, uPattern: { value: sp.pattern }, uFogColor: { value: new THREE.Color(0.035, 0.16, 0.22) } };
      fishUniforms.push(uni);
      const mat = new THREE.ShaderMaterial({ uniforms: uni, vertexShader: FISH_VERT, fragmentShader: FISH_FRAG, fog: false });
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      mesh.frustumCulled = false;
      scene.add(mesh);
      // boids state
      const px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n);
      const vx = new Float32Array(n), vy = new Float32Array(n), vz = new Float32Array(n);
      const sc = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        px[i] = -6 + rng() * 12; py[i] = 1.5 + rng() * 4; pz[i] = sp.depth + (rng() - 0.5) * 2.5;
        const a = rng() * Math.PI * 2;
        vx[i] = Math.cos(a) * sp.cruise; vz[i] = Math.sin(a) * sp.cruise * 0.4; vy[i] = 0;
        sc[i] = 0.95 + rng() * 0.55;
      }
      fishSystems.push({ sp, mesh, n, px, py, pz, vx, vy, vz, sc, phases });
    }

    // bubbles
    function makePoints(count, isBubble) {
      const pos = new Float32Array(count * 3), seed = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        pos.set([(rng() - 0.5) * 24, rng() * 7.5, -6 + rng() * 9], i * 3);
        seed.set([rng(), rng(), rng(), rng()], i * 4);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
      return g;
    }
    const bubUni = mkU({ uTime: { value: 0 }, uScale: { value: 1 } });
    const bubGeo = makePoints(cfg.bubbles, true);
    const bubMat = new THREE.ShaderMaterial({ uniforms: bubUni, vertexShader: BUBBLE_VERT, fragmentShader: BUBBLE_FRAG, transparent: true, depthWrite: false, fog: false });
    const bubbles = new THREE.Points(bubGeo, bubMat); bubbles.frustumCulled = false; bubbles.renderOrder = 5;
    scene.add(bubbles);

    const MOTE_VERT = `
uniform float uTime; uniform float uScale;
attribute vec4 aSeed; varying float vA;
void main(){
  vec3 p = position;
  p.x += sin(uTime * 0.15 + aSeed.x * 6.2831) * 0.6;
  p.y += sin(uTime * 0.10 + aSeed.y * 6.2831) * 0.4;
  vA = 0.10 + 0.25 * aSeed.z;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = (1.5 + aSeed.w * 2.5) * uScale * (9.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
    const moteUni = mkU({ uTime: { value: 0 }, uScale: { value: 1 } });
    const moteGeo = makePoints(cfg.motes, false);
    const moteMat = new THREE.ShaderMaterial({ uniforms: moteUni, vertexShader: MOTE_VERT, fragmentShader: BUBBLE_FRAG, transparent: true, depthWrite: false, fog: false });
    const motes = new THREE.Points(moteGeo, moteMat); motes.frustumCulled = false;
    scene.add(motes);

    // boids temps
    const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(0, 1, 0), _rm = new THREE.Matrix4(), _up2 = new THREE.Vector3();

    let camDist = 14, schoolAmp = 5.5;
    function stepFish(fs, dt, t) {
      const { sp, n } = fs;
      const cx = Math.sin(t * 0.11 + sp.centerPhase) * schoolAmp;
      const cy = 3.4 + Math.sin(t * 0.17 + sp.centerPhase * 1.7) * 1.4;
      const cz = sp.depth + Math.cos(t * 0.09 + sp.centerPhase) * 2.2;
      for (let i = 0; i < n; i++) {
        let ax = 0, ay = 0, az = 0;
        let nbx = 0, nby = 0, nbz = 0, avx = 0, avy = 0, avz = 0, cnt = 0;
        for (let j = 0; j < n; j++) {
          if (j === i) continue;
          const dx = fs.px[j] - fs.px[i], dy = fs.py[j] - fs.py[i], dz = fs.pz[j] - fs.pz[i];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 9) {
            cnt++; nbx += fs.px[j]; nby += fs.py[j]; nbz += fs.pz[j]; avx += fs.vx[j]; avy += fs.vy[j]; avz += fs.vz[j];
            if (d2 < 1.1 && d2 > 1e-6) { const d = Math.sqrt(d2); ax -= (dx / d) * (1.05 - d) * 2.4; ay -= (dy / d) * (1.05 - d) * 2.4; az -= (dz / d) * (1.05 - d) * 2.4; }
          }
        }
        if (cnt) {
          ax += ((nbx / cnt - fs.px[i]) * 0.35 + (avx / cnt - fs.vx[i]) * 0.55);
          ay += ((nby / cnt - fs.py[i]) * 0.35 + (avy / cnt - fs.vy[i]) * 0.55);
          az += ((nbz / cnt - fs.pz[i]) * 0.35 + (avz / cnt - fs.vz[i]) * 0.55);
        }
        ax += (cx - fs.px[i]) * 0.22; ay += (cy - fs.py[i]) * 0.22; az += (cz - fs.pz[i]) * 0.22;
        // wander
        ax += Math.sin(t * 0.6 + fs.phases[i] * 12.0) * 0.25;
        ay += Math.sin(t * 0.45 + fs.phases[i] * 9.0) * 0.12;
        // walls
        if (fs.px[i] > BOUNDS.x - 1.5) ax -= (fs.px[i] - (BOUNDS.x - 1.5)) * 2.0;
        if (fs.px[i] < -BOUNDS.x + 1.5) ax += (-BOUNDS.x + 1.5 - fs.px[i]) * 2.0;
        if (fs.py[i] > BOUNDS.yMax - 1) ay -= (fs.py[i] - (BOUNDS.yMax - 1)) * 2.0;
        if (fs.py[i] < BOUNDS.yMin + 1) ay += (BOUNDS.yMin + 1 - fs.py[i]) * 2.0;
        if (fs.pz[i] > BOUNDS.z - 1) az -= (fs.pz[i] - (BOUNDS.z - 1)) * 2.0;
        if (fs.pz[i] < -BOUNDS.z + 1) az += (-BOUNDS.z + 1 - fs.pz[i]) * 2.0;
        // obstacles
        for (const o of obstacles) {
          const dx = fs.px[i] - o.x, dy = fs.py[i] - o.y, dz = fs.pz[i] - o.z;
          const d2 = dx * dx + dy * dy + dz * dz, rr = o.r + 0.6;
          if (d2 < rr * rr && d2 > 1e-5) { const d = Math.sqrt(d2); const f = (rr - d) * 3.0 / d; ax += dx * f; ay += Math.abs(dy) * f * 0.5 + 0.4 * f; az += dz * f; }
        }
        fs.vx[i] += ax * dt; fs.vy[i] += ay * dt; fs.vz[i] += az * dt;
        // clamp speed
        const sp2 = fs.vx[i] * fs.vx[i] + fs.vy[i] * fs.vy[i] + fs.vz[i] * fs.vz[i];
        const cruise = sp.cruise * (reduced ? 0.35 : 1);
        const maxS = cruise * 1.7, minS = cruise * 0.55;
        if (sp2 > maxS * maxS) { const k = maxS / Math.sqrt(sp2); fs.vx[i] *= k; fs.vy[i] *= k; fs.vz[i] *= k; }
        else if (sp2 < minS * minS && sp2 > 1e-6) { const k = minS / Math.sqrt(sp2); fs.vx[i] *= k; fs.vy[i] *= k; fs.vz[i] *= k; }
        fs.vy[i] = Math.max(-cruise * 0.45, Math.min(cruise * 0.45, fs.vy[i]));
        fs.px[i] += fs.vx[i] * dt; fs.py[i] += fs.vy[i] * dt; fs.pz[i] += fs.vz[i] * dt;
        // hard clamp inside tank
        fs.px[i] = Math.max(-BOUNDS.x, Math.min(BOUNDS.x, fs.px[i]));
        fs.py[i] = Math.max(BOUNDS.yMin, Math.min(BOUNDS.yMax, fs.py[i]));
        fs.pz[i] = Math.max(-BOUNDS.z, Math.min(BOUNDS.z, fs.pz[i]));
      }
      // write matrices
      for (let i = 0; i < n; i++) {
        _p.set(fs.px[i], fs.py[i], fs.pz[i]);
        _f.set(fs.vx[i], fs.vy[i], fs.vz[i]);
        if (_f.lengthSq() < 1e-6) _f.set(1, 0, 0); _f.normalize();
        _r.crossVectors(_u, _f);
        if (_r.lengthSq() < 1e-6) _r.set(0, 0, 1); _r.normalize();
        _up2.crossVectors(_f, _r);
        _rm.makeBasis(_f, _up2, _r);
        _q.setFromRotationMatrix(_rm);
        const s = fs.sc[i];
        _s.set(s, s, s);
        _m.compose(_p, _q, _s);
        fs.mesh.setMatrixAt(i, _m);
      }
      fs.mesh.instanceMatrix.needsUpdate = true;
    }

    let handle = 0, lastNow = null, simT = 0;
    function update(now) {
      const dtRaw = lastNow === null ? 1 / 60 : Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      const dt = dtRaw * speedFactor;
      simT += dt;
      const t = simT;
      for (const u of uniformsList) { /* set below individually */ }
      bgUni.uTime.value = t; sandUni.uTime.value = t; plantUni.uTime.value = t; rayUni.uTime.value = t; bubUni.uTime.value = t; moteUni.uTime.value = t;
      // bubble/mote speed already via uTime; in reduced motion t advances slowly, good
      for (const fu of fishUniforms) fu.uTime.value = t * 3.2;
      for (const fs of fishSystems) stepFish(fs, Math.max(dt, 0.0001), t);
      camera.position.x = Math.sin(t * 0.07) * 1.4;
      camera.position.y = 2.8 + Math.sin(t * 0.05 + 1.3) * 0.45;
      camera.position.z = camDist + Math.sin(t * 0.04) * 0.6;
      camera.lookAt(Math.sin(t * 0.06) * 0.6, 2.9, -1);
      renderer.render(scene, camera);
    }
    const frame = (now) => { update(now); handle = ctx.clock.requestFrame(frame); };

    try { if (renderer.compileAsync) await renderer.compileAsync(scene, camera); } catch (e) { /* ignore */ }
    // initial matrices
    for (const fs of fishSystems) stepFish(fs, 0.0001, 0);

    return {
      start() { if (!handle) { lastNow = null; handle = ctx.clock.requestFrame(frame); } },
      stop() { if (handle) ctx.clock.cancelFrame(handle); handle = 0; },
      resize(w, h) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h; camera.updateProjectionMatrix();
        camDist = camera.aspect >= 1 ? 14 : (camera.aspect < 0.7 ? 21 : 17);
        schoolAmp = camera.aspect >= 1 ? 5.5 : (camera.aspect < 0.7 ? 2.4 : 3.8);
        const s = ctx.pixelRatio * Math.max(0.7, Math.min(w, h) / 700);
        bubUni.uScale.value = s; moteUni.uScale.value = s;
        update(ctx.clock.now());
      },
      dispose() {
        if (handle) { ctx.clock.cancelFrame(handle); handle = 0; }
        scene.traverse((o) => {
          if (o.isInstancedMesh && o.dispose) o.dispose();
          if (o.geometry) o.geometry.dispose();
          if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); } m.dispose(); } }
        });
        renderer.dispose();
      },
      stats() { return { quality, fish: cfg.fish, plants: plantCount, bubbles: cfg.bubbles }; },
    };
  },
};
