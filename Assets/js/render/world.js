// Builds the tank as a three.js scene from the seeded sim, and keeps a list of every
// GPU resource it makes so dispose() can free all of them.
//
// THREE is passed in (Lull's copy, ctx.THREE): this module never imports three.js.
// Draw calls: backdrop, surface, sand, rocks, kelp, one per fish species, bubbles and
// god rays — about a dozen whatever the quality.

import {PATTERN_CODE, SPECIES} from '../sim/species.js';
import {motionProfile, qualityTier} from '../sim/quality.js';
import {TANK, makeTank} from '../sim/tank.js';
import {spawnSchool} from '../sim/spawn.js';
import {createSim} from '../sim/boids.js';
import {buildFishMesh, buildKelpMesh} from '../sim/geometry.js';
import {causticPattern} from '../sim/textures.js';
import {range} from '../sim/rng.js';
import * as GLSL from './shaders.js';

const PALETTE = {
    fogTop: '#2f8a9c',
    fogDeep: '#06202f',
    sand: '#cdb88c',
    rock: '#5d5a55',
    moss: '#52704a',
    kelpA: '#2f6b3a',
    kelpB: '#8a6a2c',
    ray: '#b8f0ff',
};

const SUN = [0.25, 1, 0.15];

function rgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function buildWorld(THREE, {rng, quality, reducedMotion}) {
    const tier = qualityTier(quality);
    const motion = motionProfile(Boolean(reducedMotion));
    const owned = [];
    const own = (r) => { owned.push(r); return r; };
    const vec3 = (hex) => new THREE.Vector3(...rgb(hex));
    const height = TANK.max[1] - TANK.min[1];

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 80);

    // ---- shared uniforms (one object each, referenced by every material)
    const causticSize = tier.causticSize;
    const causticData = causticPattern(rng, causticSize);
    const caustics = own(new THREE.DataTexture(causticData, causticSize, causticSize, THREE.RedFormat, THREE.UnsignedByteType));
    caustics.wrapS = caustics.wrapT = THREE.RepeatWrapping;
    caustics.magFilter = THREE.LinearFilter;
    caustics.minFilter = THREE.LinearFilter;
    caustics.generateMipmaps = false;
    caustics.needsUpdate = true;

    const shared = {
        uCausticTime: {value: 0},
        uCaustics: {value: caustics},
        uFogTop: {value: vec3(PALETTE.fogTop)},
        uFogDeep: {value: vec3(PALETTE.fogDeep)},
        uFogDensity: {value: 0.058},
        uSunDir: {value: new THREE.Vector3(...SUN).normalize()},
        uTankHeight: {value: height},
    };
    const times = {
        uTailTime: {value: 0},
        uSwayTime: {value: 0},
        uBubbleTime: {value: 0},
        uRayTime: {value: 0},
    };

    const material = (vertexShader, fragmentShader, uniforms = {}, extra = {}) => own(new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {...shared, ...times, ...uniforms},
        ...extra,
    }));
    const geometry = (g) => own(g);
    const add = (o) => { scene.add(o); return o; };

    // ---- backdrop: a far gradient wall, so the water fades into depth instead of a flat colour
    const backdrop = add(new THREE.Mesh(
        geometry(new THREE.PlaneGeometry(200, 80, 40, 24)),
        material(GLSL.BACKDROP_VERT, GLSL.BACKDROP_FRAG),
    ));
    backdrop.position.set(0, 6, -36);
    backdrop.renderOrder = 1; // after the other opaque layers, so covered pixels are never shaded

    // ---- the water surface, seen from below
    const surface = add(new THREE.Mesh(
        geometry(new THREE.PlaneGeometry(160, 120, 32, 24)),
        material(GLSL.SURFACE_VERT, GLSL.SURFACE_FRAG, {}, {side: THREE.DoubleSide}),
    ));
    surface.rotation.x = Math.PI / 2;
    surface.position.y = TANK.max[1] + 0.6;

    // ---- sand floor with seeded dunes
    const sandSeg = tier.causticSize >= 512 ? 120 : tier.causticSize >= 256 ? 90 : 56;
    const sandGeo = geometry(new THREE.PlaneGeometry(64, 56, sandSeg, Math.round(sandSeg * 0.8)));
    sandGeo.rotateX(-Math.PI / 2);
    const sand = add(new THREE.Mesh(sandGeo, material(GLSL.SAND_VERT, GLSL.SAND_FRAG, {
        uSand: {value: vec3(PALETTE.sand)},
        uDune: {value: new THREE.Vector4(range(rng, 0, 6.28), range(rng, 0, 6.28), range(rng, 0, 6.28), range(rng, 0, 6.28))},
    })));
    sand.position.set(0, TANK.min[1], -2);

    // ---- rocks: one lumpy icosphere, instanced over the sim's obstacle spheres
    const tank = makeTank(rng);
    const rockGeo = geometry(new THREE.IcosahedronGeometry(1, tier.fishSegments >= 18 ? 4 : 3));
    {
        // IcosahedronGeometry is not indexed, so computeVertexNormals() would facet it;
        // the bumps are gentle, so the squashed sphere's own normal reads as smooth.
        const pos = rockGeo.getAttribute('position');
        const nrm = rockGeo.getAttribute('normal');
        const dirs = Array.from({length: 6}, () => [range(rng, -1, 1), range(rng, -1, 1), range(rng, -1, 1), range(rng, 0, 6.28)]);
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
            let bump = 0;
            for (const [a, b, c, ph] of dirs) bump += Math.sin((x * a + y * b + z * c) * 3.1 + ph);
            const k = 0.92 + bump * 0.025;
            pos.setXYZ(i, x * k, y * k * 0.8, z * k);
            const nx = x, ny = y / 0.64, nz = z, nl = Math.hypot(nx, ny, nz) || 1;
            nrm.setXYZ(i, nx / nl, ny / nl, nz / nl);
        }
    }
    const rocks = add(new THREE.InstancedMesh(rockGeo, material(GLSL.ROCK_VERT, GLSL.ROCK_FRAG, {
        uRock: {value: vec3(PALETTE.rock)},
        uMoss: {value: vec3(PALETTE.moss)},
    }), tank.obstacles.length));
    {
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
        tank.obstacles.forEach((o, i) => {
            q.setFromEuler(e.set(range(rng, -0.3, 0.3), range(rng, 0, 6.28), range(rng, -0.3, 0.3)));
            m.compose(new THREE.Vector3(o.x, o.y, o.z), q, new THREE.Vector3(o.r, o.r, o.r));
            rocks.setMatrixAt(i, m);
        });
        rocks.instanceMatrix.needsUpdate = true;
    }

    // ---- kelp and shorter weed along the back and sides, clear of the rocks
    const kelpMesh = buildKelpMesh(tier.plantSegments);
    const kelpGeo = geometry(new THREE.BufferGeometry());
    kelpGeo.setAttribute('position', new THREE.BufferAttribute(kelpMesh.positions, 3));
    kelpGeo.setAttribute('normal', new THREE.BufferAttribute(kelpMesh.normals, 3));
    kelpGeo.setAttribute('uv', new THREE.BufferAttribute(kelpMesh.uvs, 2));
    kelpGeo.setAttribute('aSway', new THREE.BufferAttribute(kelpMesh.sway, 1));
    kelpGeo.setIndex(new THREE.BufferAttribute(kelpMesh.indices, 1));
    const plantCount = tier.plants;
    const kelpPhase = new Float32Array(plantCount), kelpHue = new Float32Array(plantCount);
    const plants = add(new THREE.InstancedMesh(kelpGeo, material(GLSL.KELP_VERT, GLSL.KELP_FRAG, {
        uKelpA: {value: vec3(PALETTE.kelpA)},
        uKelpB: {value: vec3(PALETTE.kelpB)},
    }, {side: THREE.DoubleSide}), plantCount));
    {
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
        for (let i = 0; i < plantCount; i++) {
            let x = 0, z = 0;
            for (let tries = 0; tries < 30; tries++) {
                const back = rng() < 0.7;
                x = back ? range(rng, -7.6, 7.6) : (rng() < 0.5 ? -1 : 1) * range(rng, 5.5, 7.8);
                z = back ? range(rng, -3.9, -1.8) : range(rng, -3.5, 2.5);
                if (tank.obstacles.every((o) => Math.hypot(x - o.x, z - o.z) > o.r + 0.2)) break;
            }
            const tall = rng() < 0.6;
            const h = tall ? range(rng, 3, 5.4) : range(rng, 0.8, 1.8);
            const w = tall ? range(rng, 0.22, 0.4) : range(rng, 0.25, 0.5);
            q.setFromAxisAngle(up, range(rng, 0, Math.PI * 2));
            m.compose(new THREE.Vector3(x, TANK.min[1] - 0.05, z), q, new THREE.Vector3(w, h, w));
            plants.setMatrixAt(i, m);
            kelpPhase[i] = range(rng, 0, 6.28);
            kelpHue[i] = tall ? range(rng, 0, 0.35) : range(rng, 0.5, 1);
        }
        plants.instanceMatrix.needsUpdate = true;
        kelpGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(kelpPhase, 1));
        kelpGeo.setAttribute('aHue', new THREE.InstancedBufferAttribute(kelpHue, 1));
    }

    // ---- fish: one InstancedMesh per species over its slice of the school
    const school = spawnSchool(rng, tank, tier.fishCount);
    const sim = createSim({school, tank, motion});
    const fish = [];
    for (const {species: s, start, count} of school.ranges) {
        if (count === 0) continue;
        const sp = SPECIES[s];
        const mesh = buildFishMesh(sp, tier.fishSegments);
        const g = geometry(new THREE.BufferGeometry());
        g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
        g.setAttribute('aFlex', new THREE.BufferAttribute(mesh.flex, 1));
        g.setAttribute('aFin', new THREE.BufferAttribute(mesh.fin, 1));
        g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
        g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(school.phase.slice(start, start + count), 1));
        const tint = new Float32Array(count);
        for (let k = 0; k < count; k++) tint[k] = range(rng, 0.85, 1.12);
        g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 1));
        const im = add(new THREE.InstancedMesh(g, material(GLSL.FISH_VERT, GLSL.FISH_FRAG, {
            uPattern: {value: PATTERN_CODE[sp.pattern]},
            uBase: {value: vec3(sp.palette.base)},
            uAccent: {value: vec3(sp.palette.accent)},
            uBelly: {value: vec3(sp.palette.belly)},
            uTailHz: {value: sp.tailHz},
            uFlexAmp: {value: sp.flexAmp},
            uLength: {value: sp.length},
            uWaveK: {value: sp.waveK},
            uEnvelope: {value: sp.envelope},
        }, {side: THREE.DoubleSide}), count));
        im.frustumCulled = false; // instances swim everywhere; the bounds would go stale
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.userData = {start, count};
        fish.push(im);
    }

    // ---- bubbles: GPU-animated points rising from a few vents in the sand
    const bubbleCount = tier.bubbles;
    const bubblePos = new Float32Array(bubbleCount * 3);
    const bubbleAttr = new Float32Array(bubbleCount * 3);
    const vents = Array.from({length: 3}, () => [range(rng, -6, 6), range(rng, -3, 1.5)]);
    for (let i = 0; i < bubbleCount; i++) {
        const fromVent = rng() < 0.75;
        const [vx, vz] = vents[i % vents.length];
        bubblePos[i * 3] = fromVent ? vx + range(rng, -0.3, 0.3) : range(rng, -7.5, 7.5);
        bubblePos[i * 3 + 1] = range(rng, 0, height);
        bubblePos[i * 3 + 2] = fromVent ? vz + range(rng, -0.3, 0.3) : range(rng, -3.5, 3);
        bubbleAttr[i * 3] = range(rng, 0.6, 1.4);
        bubbleAttr[i * 3 + 1] = range(rng, 0, 6.28);
        bubbleAttr[i * 3 + 2] = fromVent ? range(rng, 0.05, 0.14) : range(rng, 0.03, 0.07);
    }
    const bubbleGeo = geometry(new THREE.BufferGeometry());
    bubbleGeo.setAttribute('position', new THREE.BufferAttribute(bubblePos, 3));
    bubbleGeo.setAttribute('aBubble', new THREE.BufferAttribute(bubbleAttr, 3));
    const pointScale = {value: 400};
    const bubbles = add(new THREE.Points(bubbleGeo, material(GLSL.BUBBLE_VERT, GLSL.BUBBLE_FRAG, {
        uPointScale: pointScale,
    }, {transparent: true, depthWrite: false})));
    bubbles.frustumCulled = false;
    bubbles.renderOrder = 2;

    // ---- god rays: slanted additive sheets from the surface
    const rayCount = tier.godRays;
    const rayGeo = geometry(new THREE.PlaneGeometry(1, 1));
    rayGeo.translate(0, -0.5, 0); // hang from the top edge
    const rayPhase = new Float32Array(rayCount);
    const rays = add(new THREE.InstancedMesh(rayGeo, material(GLSL.RAY_VERT, GLSL.RAY_FRAG, {
        uRayColour: {value: vec3(PALETTE.ray)},
        uRayStrength: {value: 0.16},
    }, {transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide}), rayCount));
    {
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
        const tilt = range(rng, 0.18, 0.32);
        for (let i = 0; i < rayCount; i++) {
            q.setFromEuler(e.set(0, range(rng, -0.25, 0.25), tilt + range(rng, -0.05, 0.05)));
            m.compose(
                new THREE.Vector3(range(rng, -8, 7), TANK.max[1] + 0.5, range(rng, -3.5, 1.5)),
                q,
                new THREE.Vector3(range(rng, 0.6, 1.8), range(rng, 7.5, 9.5), 1),
            );
            rays.setMatrixAt(i, m);
            rayPhase[i] = range(rng, 0, 6.28);
        }
        rays.instanceMatrix.needsUpdate = true;
        rayGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(rayPhase, 1));
    }
    rays.renderOrder = 3;
    rays.frustumCulled = false;

    // ---- camera drift: slow Lissajous around a resting view, phase from the seed
    const camPhase = [range(rng, 0, 6.28), range(rng, 0, 6.28), range(rng, 0, 6.28)];
    let viewDistance = 12.5;
    const target = new THREE.Vector3();

    function placeCamera(t) {
        const d = motion.cameraDrift;
        camera.position.set(
            Math.sin(t * 0.045 + camPhase[0]) * 1.8 * d,
            3.0 + Math.sin(t * 0.033 + camPhase[1]) * 0.4 * d,
            viewDistance + Math.sin(t * 0.027 + camPhase[2]) * 0.7 * d,
        );
        target.set(Math.sin(t * 0.03 + camPhase[1]) * 0.8 * d, 2.6, 0);
        camera.lookAt(target);
    }

    // ---- per-frame
    const F = new Float64Array(3);
    function writeFishMatrices() {
        const {pos, vel, scale} = school;
        for (const im of fish) {
            const {start, count} = im.userData;
            const a = im.instanceMatrix.array;
            for (let k = 0; k < count; k++) {
                const i = start + k;
                let fx = vel[i * 3], fy = vel[i * 3 + 1], fz = vel[i * 3 + 2];
                const fl = Math.hypot(fx, fy, fz) || 1;
                fx /= fl; fy /= fl; fz /= fl;
                // side = forward × up; fall back to +z when swimming straight up or down
                F[0] = -fz; F[1] = 0; F[2] = fx;
                let sl = Math.hypot(F[0], F[2]);
                if (sl < 1e-4) { F[0] = 0; F[2] = 1; sl = 1; }
                const sx = F[0] / sl, sz = F[2] / sl;
                // up = side × forward
                const ux = -sz * fy, uy = sz * fx - sx * fz, uz = sx * fy;
                const s = scale[i];
                const o = k * 16;
                a[o] = fx * s; a[o + 1] = fy * s; a[o + 2] = fz * s; a[o + 3] = 0;
                a[o + 4] = ux * s; a[o + 5] = uy * s; a[o + 6] = uz * s; a[o + 7] = 0;
                a[o + 8] = sx * s; a[o + 9] = 0; a[o + 10] = sz * s; a[o + 11] = 0;
                a[o + 12] = pos[i * 3]; a[o + 13] = pos[i * 3 + 1]; a[o + 14] = pos[i * 3 + 2]; a[o + 15] = 1;
            }
            im.instanceMatrix.needsUpdate = true;
        }
    }

    function update(t, dt) {
        sim.step(dt);
        writeFishMatrices();
        shared.uCausticTime.value = t * motion.causticSpeed;
        times.uTailTime.value = t * motion.tailHzScale;
        times.uSwayTime.value = t * motion.swaySpeed;
        times.uBubbleTime.value = t * motion.bubbleSpeed;
        times.uRayTime.value = t * motion.causticSpeed;
        placeCamera(t);
    }

    function resize(w, h) {
        const aspect = w > 0 && h > 0 ? w / h : 16 / 9;
        camera.aspect = aspect;
        // Portrait screens back the camera off a little so the school still fits.
        viewDistance = 12.5 + (aspect < 1 ? Math.min(5, (1 / aspect - 1) * 4) : 0);
        camera.updateProjectionMatrix();
        pointScale.value = Math.max(1, h) * 0.9;
    }

    function stats() {
        let drawCalls = 0, triangles = 0;
        scene.traverse((o) => {
            if (!o.visible || !(o.isMesh || o.isPoints)) return;
            drawCalls++;
            if (o.isPoints) return;
            const g = o.geometry;
            const tris = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
            triangles += tris * (o.isInstancedMesh ? o.count : 1);
        });
        return {drawCalls, triangles};
    }

    function dispose() {
        for (const r of owned) r.dispose();
        owned.length = 0;
        for (const o of [...scene.children]) {
            if (o.isInstancedMesh) o.dispose(); // frees the instance buffers' GPU copies
            scene.remove(o);
        }
    }

    resize(16, 9);
    update(0, 0);

    return {
        scene, camera, school, fish, plants, bubbles, rocks,
        textures: [caustics],
        clearColor: new THREE.Color().setRGB(...rgb(PALETTE.fogDeep), THREE.SRGBColorSpace),
        update, resize, stats, dispose,
    };
}
