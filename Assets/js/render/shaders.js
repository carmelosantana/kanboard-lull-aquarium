// GLSL for every object in the tank. ShaderMaterial (not RawShaderMaterial), so three.js
// supplies the matrices, cameraPosition and, on InstancedMesh, instanceMatrix.
// Colours are written in display (sRGB) space straight to the output; no tone mapping.

// Shared by every fragment shader: caustics, depth fog and a cheap hash.
export const COMMON = /* glsl */ `
uniform float uCausticTime;
uniform sampler2D uCaustics;
uniform vec3 uSunDir;
uniform float uTankHeight;

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float caustic(vec3 wp) {
    vec2 uv = wp.xz * 0.16;
    float t = uCausticTime;
    float a = texture2D(uCaustics, uv + vec2(t * 0.021, t * 0.013)).r;
    float b = texture2D(uCaustics, uv * 1.31 + vec2(-t * 0.017, t * 0.019) + 0.37).r;
    float depth = clamp(wp.y / uTankHeight, 0.0, 1.0);
    return (min(a, b) * 1.6 + a * b * 0.6) * mix(0.55, 1.0, depth);
}

// Fog is computed per vertex (FOG_VERT) and only mixed in here: per-fragment fog was a
// large share of the frame on software rasterisers.
varying vec3 vFogCol;
varying float vFogF;

vec3 applyFog(vec3 col) {
    return mix(col, vFogCol, vFogF);
}
`;

// Vertex-stage fog. The colour depends only on the view ray's elevation, so everything
// that fades into the distance in one direction reaches the same colour as the backdrop
// behind it: no seams where planes end.
export const FOG_VERT = /* glsl */ `
uniform vec3 uFogTop;
uniform vec3 uFogDeep;
uniform float uFogDensity;
varying vec3 vFogCol;
varying float vFogF;

vec3 fogColour(vec3 wp) {
    vec3 dir = normalize(wp - cameraPosition);
    return mix(uFogDeep, uFogTop, smoothstep(-0.18, 0.32, dir.y));
}

void fogVarying(vec3 wp, float densityScale) {
    float d = uFogDensity * densityScale * distance(cameraPosition, wp);
    vFogF = clamp(1.0 - exp(-d * d), 0.0, 1.0);
    vFogCol = fogColour(wp);
}
`;

// ---------------------------------------------------------------- fish

export const FISH_VERT = /* glsl */ `
${FOG_VERT}
attribute float aFlex;
attribute float aFin;
attribute float aPhase;
attribute float aTint;
uniform float uTailTime;
uniform float uTailHz;
uniform float uFlexAmp;
uniform float uLength;
uniform float uWaveK;
uniform float uEnvelope;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vWorld;
varying float vFin;
varying float vTint;

void main() {
    vec3 p = position;
    float f = aFlex;
    float w = uTailTime * uTailHz * 6.2831853 + aPhase;
    float th = w - uWaveK * f;
    // Lateral bend grows with flex^envelope: the head holds its line, the tail sweeps.
    float env = pow(max(f, 1e-4), uEnvelope);
    p.z += uFlexAmp * uLength * (env * sin(th) - 0.06 * (1.0 - f) * sin(w));
    // Slope of that bend along x, to tilt the normal with it.
    float denv = uEnvelope * pow(max(f, 1e-4), uEnvelope - 1.0);
    float slope = -uFlexAmp * (denv * sin(th) - uWaveK * env * cos(th));
    vec3 n = normalize(vec3(normal.x - slope * normal.z, normal.y, normal.z));

    mat4 model = modelMatrix * instanceMatrix;
    vec4 world = model * vec4(p, 1.0);
    vWorld = world.xyz;
    vNormalW = normalize(mat3(model) * n);
    vUv = uv;
    vFin = aFin;
    vTint = aTint;
    fogVarying(world.xyz, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

// Skin patterns, chosen per species by uPattern (PATTERN_CODE in species.js). One shared
// program for every species: fewer programs to compile, and on software GL fewer to JIT.
export const FISH_FRAG = /* glsl */ `
${COMMON}
uniform vec3 uBase;
uniform vec3 uAccent;
uniform vec3 uBelly;
uniform float uPattern;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vWorld;
varying float vFin;
varying float vTint;

void main() {
    vec2 uv = vUv;
    vec3 col = mix(uBelly, uBase, smoothstep(0.3, 0.62, uv.y));
    float glow = 0.0;
    if (uPattern < 0.5) {
        // stripe: a glowing lateral line from gill to tail base
        float s = smoothstep(0.07, 0.015, abs(uv.y - 0.56)) * smoothstep(0.08, 0.22, uv.x) * smoothstep(0.82, 0.62, uv.x);
        col = mix(col, uAccent, s);
        glow += s * 0.55;
    } else if (uPattern < 1.5) {
        // spots: pale spots over the back, a few of them glowing
        vec2 g = vec2(uv.x * 10.0, uv.y * 6.0);
        float id = hash12(floor(g) + 3.1);
        float spot = smoothstep(0.3, 0.16, length(fract(g) - 0.5)) * step(0.4, id) * step(0.42, uv.y);
        col = mix(col, uAccent, spot);
        glow += spot * step(0.82, id) * 0.8;
    } else if (uPattern < 2.5) {
        // bands: broad dark vertical bands
        float b = smoothstep(0.05, 0.0, abs(fract(uv.x * 3.2 + 0.15) - 0.5) - 0.16);
        col = mix(col, uAccent, b * 0.85);
    } else if (uPattern < 3.5) {
        // chevron: marks pointing forward along the back
        float c = fract(uv.x * 7.0 + abs(uv.y - 0.5) * 2.6);
        col = mix(col, uAccent, smoothstep(0.32, 0.22, c) * smoothstep(0.38, 0.6, uv.y) * smoothstep(0.85, 0.65, uv.x));
    } else {
        // gradient: a slow shimmer of colour running down a long body
        float wave = 0.5 + 0.5 * sin(uv.x * 9.0 - uCausticTime * 0.8);
        col = mix(col, uAccent, wave * smoothstep(0.4, 0.75, uv.y) * 0.6);
        glow += wave * 0.12;
    }
    // Fins: lighter, with faint rays.
    float rays = 0.75 + 0.25 * sin(uv.y * 70.0);
    col = mix(col, mix(uBase, vec3(1.0), 0.45) * rays, vFin * 0.8);
    col *= vTint;

    vec3 n = normalize(vNormalW) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 v = normalize(cameraPosition - vWorld);
    float diff = max(dot(n, uSunDir), 0.0);
    float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    float spec = pow(max(dot(reflect(-uSunDir, n), v), 0.0), 28.0) * (1.0 - vFin);
    vec3 lit = col * (0.42 + 0.68 * diff) + col * glow
             + vec3(0.8, 0.95, 1.0) * (spec * 0.35 + rim * 0.18)
             + caustic(vWorld) * max(n.y, 0.0) * 0.35;
    gl_FragColor = vec4(applyFog(lit), 1.0);
}
`;

// ---------------------------------------------------------------- sand

export const SAND_VERT = /* glsl */ `
${FOG_VERT}
uniform vec4 uDune;
varying vec3 vWorld;
varying vec3 vNormalW;

float dune(vec2 p) {
    return 0.18 * sin(p.x * 0.45 + uDune.x) * cos(p.y * 0.38 + uDune.y)
         + 0.07 * sin(p.x * 1.3 + p.y * 0.7 + uDune.z)
         + 0.03 * sin(p.x * 3.1 - p.y * 2.3 + uDune.w)
         - 0.12;
}

void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec2 p = world.xz;
    world.y += dune(p);
    float e = 0.15;
    float dx = dune(p + vec2(e, 0.0)) - dune(p - vec2(e, 0.0));
    float dz = dune(p + vec2(0.0, e)) - dune(p - vec2(0.0, e));
    vNormalW = normalize(vec3(-dx, 2.0 * e, -dz));
    vWorld = world.xyz;
    fogVarying(world.xyz, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const SAND_FRAG = /* glsl */ `
${COMMON}
uniform vec3 uSand;
varying vec3 vWorld;
varying vec3 vNormalW;

void main() {
    vec3 n = normalize(vNormalW);
    float grain = hash12(floor(vWorld.xz * 60.0)) * 0.12 - 0.06;
    float ripple = 0.04 * sin(vWorld.x * 9.0 + sin(vWorld.z * 2.0) * 2.0);
    vec3 col = uSand * (1.0 + grain + ripple);
    float diff = max(dot(n, uSunDir), 0.0);
    vec3 lit = col * (0.35 + 0.65 * diff) + vec3(0.85, 1.0, 0.95) * caustic(vWorld) * 0.55;
    gl_FragColor = vec4(applyFog(lit), 1.0);
}
`;

// ---------------------------------------------------------------- rocks

export const ROCK_VERT = /* glsl */ `
${FOG_VERT}
varying vec3 vWorld;
varying vec3 vNormalW;
void main() {
    mat4 model = modelMatrix * instanceMatrix;
    vec4 world = model * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormalW = normalize(mat3(model) * normal);
    fogVarying(world.xyz, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const ROCK_FRAG = /* glsl */ `
${COMMON}
uniform vec3 uRock;
uniform vec3 uMoss;
varying vec3 vWorld;
varying vec3 vNormalW;
void main() {
    vec3 n = normalize(vNormalW);
    float speck = hash12(floor(vWorld.xz * 24.0 + vWorld.y * 13.0)) * 0.16 - 0.08;
    vec3 col = mix(uRock, uMoss, smoothstep(0.45, 0.85, n.y)) * (1.0 + speck);
    float diff = max(dot(n, uSunDir), 0.0);
    vec3 lit = col * (0.3 + 0.7 * diff) + caustic(vWorld) * max(n.y, 0.0) * 0.45;
    gl_FragColor = vec4(applyFog(lit), 1.0);
}
`;

// ---------------------------------------------------------------- kelp

export const KELP_VERT = /* glsl */ `
${FOG_VERT}
attribute float aSway;
attribute float aPhase;
attribute float aHue;
uniform float uSwayTime;
varying vec2 vUv;
varying vec3 vWorld;
varying float vHue;
void main() {
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    float height = length(instanceMatrix[1].xyz);
    float t = uSwayTime + aPhase;
    float bend = aSway * height * 0.16;
    world.x += bend * (sin(t * 0.7 + position.y * 1.7) + 0.4 * sin(t * 1.3 + position.y * 3.1));
    world.z += bend * 0.5 * cos(t * 0.55 + position.y * 1.3);
    vWorld = world.xyz;
    vUv = uv;
    vHue = aHue;
    fogVarying(world.xyz, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const KELP_FRAG = /* glsl */ `
${COMMON}
uniform vec3 uKelpA;
uniform vec3 uKelpB;
varying vec2 vUv;
varying vec3 vWorld;
varying float vHue;
void main() {
    float vein = smoothstep(0.06, 0.0, abs(vUv.x - 0.5)) * 0.25;
    vec3 col = mix(uKelpA, uKelpB, vHue) * (0.55 + 0.6 * vUv.y + vein);
    // Light through the blade from above.
    col += caustic(vWorld) * 0.18 + vec3(0.1, 0.18, 0.06) * vUv.y;
    gl_FragColor = vec4(applyFog(col), 1.0);
}
`;

// ---------------------------------------------------------------- bubbles

export const BUBBLE_VERT = /* glsl */ `
attribute vec3 aBubble;   // x: rise speed, y: phase, z: size
uniform float uBubbleTime;
uniform float uTankHeight;
uniform float uPointScale;
varying float vFade;
void main() {
    vec3 p = position;
    float rise = p.y + uBubbleTime * aBubble.x;
    float h = mod(rise, uTankHeight);
    float loop = floor(rise / uTankHeight);
    p.y = h;
    // Each loop starts from a slightly different spot so the stream never repeats exactly.
    p.x += sin(loop * 12.9898 + aBubble.y) * 0.25 + sin(uBubbleTime * 2.1 + aBubble.y + h * 2.0) * 0.06;
    p.z += cos(loop * 78.233 + aBubble.y) * 0.25 + cos(uBubbleTime * 1.7 + aBubble.y) * 0.06;
    vFade = smoothstep(0.0, 0.4, h) * smoothstep(uTankHeight, uTankHeight - 0.5, h);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aBubble.z * uPointScale / -mv.z;
    gl_Position = projectionMatrix * mv;
}
`;

export const BUBBLE_FRAG = /* glsl */ `
varying float vFade;
void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float rim = smoothstep(0.3, 0.48, d) * smoothstep(0.5, 0.46, d);
    float spark = smoothstep(0.14, 0.0, length(c - vec2(-0.16, -0.16)));
    float a = (0.12 + rim * 0.7 + spark * 0.8) * vFade;
    gl_FragColor = vec4(vec3(0.85, 0.97, 1.0), a);
}
`;

// ---------------------------------------------------------------- god rays

export const RAY_VERT = /* glsl */ `
attribute float aPhase;
uniform float uRayTime;
varying vec2 vUv;
varying float vPulse;
void main() {
    vUv = uv;
    vPulse = 0.6 + 0.4 * sin(uRayTime * 0.35 + aPhase) * sin(uRayTime * 0.23 + aPhase * 1.7);
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

export const RAY_FRAG = /* glsl */ `
uniform vec3 uRayColour;
uniform float uRayStrength;
varying vec2 vUv;
varying float vPulse;
void main() {
    float across = sin(vUv.x * 3.14159);
    // Brightest just under the surface, fading to nothing at the top edge and toward the sand.
    float down = pow(vUv.y, 1.6) * smoothstep(1.0, 0.86, vUv.y);
    gl_FragColor = vec4(uRayColour * across * across * down * vPulse * uRayStrength, 1.0);
}
`;

// ---------------------------------------------------------------- surface and backdrop

export const SURFACE_VERT = /* glsl */ `
${FOG_VERT}
varying vec3 vWorld;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    fogVarying(world.xyz, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const SURFACE_FRAG = /* glsl */ `
${COMMON}
uniform vec3 uFogTop;
varying vec3 vWorld;
void main() {
    float c = caustic(vec3(vWorld.x * 0.7, uTankHeight, vWorld.z * 0.7));
    vec3 col = mix(uFogTop * 1.3, vec3(0.75, 0.95, 1.0), c * 0.45);
    gl_FragColor = vec4(applyFog(col), 1.0);
}
`;

// The far wall of water: exactly the colour fog reaches in that direction.
export const BACKDROP_VERT = /* glsl */ `
${FOG_VERT}
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vFogCol = fogColour(world.xyz);
    vFogF = 1.0;
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const BACKDROP_FRAG = /* glsl */ `
varying vec3 vFogCol;
varying float vFogF;
void main() {
    gl_FragColor = vec4(vFogCol, 1.0);
}
`;
