// Seeded spawn. Fish are stored structure-of-arrays (Float32Array) so the per-frame step
// and the instance upload stay allocation-free. Fish of one species are contiguous, so
// each species maps to one InstancedMesh over a slice of the arrays.

import {range} from './rng.js';
import {SPECIES} from './species.js';
import {TANK} from './tank.js';

/** Largest-remainder split of count by species share; every species gets one if it fits. */
export function allocate(count, species = SPECIES) {
    const n = species.length;
    if (count <= 0) return species.map(() => 0);
    const floor = count >= n ? 1 : 0;
    const rest = count - floor * n;
    const raw = species.map((s) => s.share * rest);
    const out = raw.map((r) => floor + Math.floor(r));
    let left = count - out.reduce((a, b) => a + b, 0);
    const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let k = 0; left > 0; k = (k + 1) % n, left--) out[order[k][1]]++;
    return out;
}

function clearOfRocks(x, y, z, obstacles, pad) {
    return obstacles.every((o) => Math.hypot(x - o.x, y - o.y, z - o.z) > o.r + pad);
}

export function spawnSchool(rng, tank, count) {
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const species = new Uint8Array(count);
    const phase = new Float32Array(count);
    const scale = new Float32Array(count);
    const ranges = [];

    const height = TANK.max[1] - TANK.min[1];
    const margin = 0.6;
    const counts = allocate(count);
    let i = 0;
    counts.forEach((n, s) => {
        const sp = SPECIES[s];
        const yLo = TANK.min[1] + height * sp.depthBand[0];
        const yHi = TANK.min[1] + height * sp.depthBand[1];
        const yMin = Math.max(yLo, TANK.min[1] + margin);
        const yMax = Math.min(yHi, TANK.max[1] - margin);
        // A few school centres per species; loners (eels, puffers) spread wider.
        const spread = 0.6 + 3 * (1 - Math.min(1, sp.weights.cohesion));
        const centre = [range(rng, -5, 5), range(rng, yMin, yMax), range(rng, -2, 2)];
        const heading = range(rng, 0, Math.PI * 2);
        ranges.push({species: s, start: i, count: n});
        for (let k = 0; k < n; k++, i++) {
            let x = 0, y = 0, z = 0;
            for (let attempt = 0; attempt < 40; attempt++) {
                x = clamp(centre[0] + range(rng, -spread, spread), TANK.min[0] + margin, TANK.max[0] - margin);
                y = clamp(centre[1] + range(rng, -spread, spread) * 0.5, yMin, yMax);
                z = clamp(centre[2] + range(rng, -spread, spread), TANK.min[2] + margin, TANK.max[2] - margin);
                if (clearOfRocks(x, y, z, tank.obstacles, 0.3)) break;
                if (attempt === 39) y = yMax; // above every rock: rocks sit low
            }
            pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
            const yaw = heading + range(rng, -0.4, 0.4);
            const pitch = range(rng, -0.1, 0.1);
            const speed = range(rng, sp.speed.min, sp.speed.max);
            vel[i * 3] = Math.cos(yaw) * Math.cos(pitch) * speed;
            vel[i * 3 + 1] = Math.sin(pitch) * speed;
            vel[i * 3 + 2] = Math.sin(yaw) * Math.cos(pitch) * speed;
            species[i] = s;
            phase[i] = range(rng, 0, Math.PI * 2);
            scale[i] = range(rng, 0.8, 1.2);
        }
    });

    return {count, pos, vel, species, phase, scale, ranges};
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
