// Schooling. Reynolds-style boids over a uniform grid: separation from every nearby fish,
// alignment and cohesion with fish of the same species, look-ahead wall and rock
// avoidance, a pull back toward the species' preferred depth, and a slow seeded wander.
// After steering, the turn rate and speed are clamped and positions are kept inside the
// walls and outside the rocks, so the sim stays valid whatever the frame time.
//
// The step allocates nothing: all scratch lives in typed arrays made in createSim().

import {SPECIES, speciesById} from './species.js';
import {TANK} from './tank.js';

const MAX_FRAME = 0.1; // seconds simulated per step() at most (tab switches, stalls)
const SUBSTEP = 1 / 60;
const WALL_RANGE = 1.4;
const WALL_LOOKAHEAD = 0.6; // seconds of travel checked against the walls
const WALL_FORCE = 4;
const ROCK_RANGE = 1.0;
const ROCK_FORCE = 5;
const DEPTH_FORCE = 0.6;
const WANDER = 0.25;
const SKIN = 0.1; // how close to a wall a fish may get

const F = new Float64Array(3);
const W = new Float64Array(3);

/** Reynolds steering into out: desired velocity minus current, limited to maxForce. */
function steerToward(out, dx, dy, dz, weight, maxSpeed, maxForce, vx, vy, vz) {
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-9 || weight === 0) return;
    let tx = (dx / len) * maxSpeed - vx, ty = (dy / len) * maxSpeed - vy, tz = (dz / len) * maxSpeed - vz;
    const tl = Math.hypot(tx, ty, tz);
    if (tl > maxForce) { const s = maxForce / tl; tx *= s; ty *= s; tz *= s; }
    out[0] += tx * weight; out[1] += ty * weight; out[2] += tz * weight;
}

/** Soft inward push from the two walls on axis k, felt within WALL_RANGE. */
function wallPush(out, k, p) {
    const dLo = p - TANK.min[k], dHi = TANK.max[k] - p;
    if (dLo < WALL_RANGE) out[k] += ((WALL_RANGE - Math.max(dLo, 0)) / WALL_RANGE) ** 2;
    if (dHi < WALL_RANGE) out[k] -= ((WALL_RANGE - Math.max(dHi, 0)) / WALL_RANGE) ** 2;
}

/** Build a school by hand (tests, previews). */
export function schoolFrom(list) {
    const count = list.length;
    const school = {
        count,
        pos: new Float32Array(count * 3),
        vel: new Float32Array(count * 3),
        species: new Uint8Array(count),
        phase: new Float32Array(count),
        scale: new Float32Array(count).fill(1),
        ranges: [],
    };
    list.forEach((f, i) => {
        school.pos.set(f.pos, i * 3);
        school.vel.set(f.vel, i * 3);
        school.species[i] = SPECIES.indexOf(speciesById(f.species));
        school.phase[i] = f.phase ?? 0;
    });
    return school;
}

export function createSim({school, tank, motion}) {
    const n = school.count;
    const acc = new Float32Array(n * 3);
    const obstacles = tank.obstacles;

    const cell = Math.max(...SPECIES.map((s) => s.perception));
    const dims = [0, 1, 2].map((k) => Math.max(1, Math.ceil((TANK.max[k] - TANK.min[k]) / cell)));
    const cells = dims[0] * dims[1] * dims[2];
    const cellStart = new Int32Array(cells + 1);
    const cellFill = new Int32Array(cells);
    const items = new Int32Array(n);
    const fishCell = new Int32Array(n);

    const height = TANK.max[1] - TANK.min[1];
    let time = 0;

    const cellIndex = (k, v) => Math.min(dims[k] - 1, Math.max(0, Math.floor((v - TANK.min[k]) / cell)));

    function buildGrid() {
        cellStart.fill(0);
        for (let i = 0; i < n; i++) {
            const c = cellIndex(0, school.pos[i * 3])
                + dims[0] * (cellIndex(1, school.pos[i * 3 + 1]) + dims[1] * cellIndex(2, school.pos[i * 3 + 2]));
            fishCell[i] = c;
            cellStart[c + 1]++;
        }
        for (let c = 0; c < cells; c++) cellStart[c + 1] += cellStart[c];
        cellFill.set(cellStart.subarray(0, cells));
        for (let i = 0; i < n; i++) items[cellFill[fishCell[i]]++] = i;
    }

    function computeForces() {
        buildGrid();
        const {pos, vel, species, phase} = school;
        for (let i = 0; i < n; i++) {
            const sp = SPECIES[species[i]];
            const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
            const vx = vel[i * 3], vy = vel[i * 3 + 1], vz = vel[i * 3 + 2];
            const maxSpeed = sp.speed.max * motion.speedScale;
            const per2 = sp.perception * sp.perception;

            let sx = 0, sy = 0, sz = 0;
            let ax = 0, ay = 0, az = 0;
            let cx = 0, cy = 0, cz = 0;
            let mates = 0;

            const gx = cellIndex(0, px), gy = cellIndex(1, py), gz = cellIndex(2, pz);
            for (let z = Math.max(0, gz - 1); z <= Math.min(dims[2] - 1, gz + 1); z++) {
                for (let y = Math.max(0, gy - 1); y <= Math.min(dims[1] - 1, gy + 1); y++) {
                    for (let x = Math.max(0, gx - 1); x <= Math.min(dims[0] - 1, gx + 1); x++) {
                        const c = x + dims[0] * (y + dims[1] * z);
                        for (let k = cellStart[c]; k < cellStart[c + 1]; k++) {
                            const j = items[k];
                            if (j === i) continue;
                            const dx = px - pos[j * 3], dy = py - pos[j * 3 + 1], dz = pz - pos[j * 3 + 2];
                            const d2 = dx * dx + dy * dy + dz * dz;
                            if (d2 > per2) continue;
                            const other = SPECIES[species[j]];
                            const sep = sp.length * 1.5 + other.length * 0.5;
                            if (d2 < sep * sep && d2 > 1e-10) {
                                const inv = 1 / d2;
                                sx += dx * inv; sy += dy * inv; sz += dz * inv;
                            }
                            if (species[j] === species[i]) {
                                ax += vel[j * 3]; ay += vel[j * 3 + 1]; az += vel[j * 3 + 2];
                                cx += pos[j * 3]; cy += pos[j * 3 + 1]; cz += pos[j * 3 + 2];
                                mates++;
                            }
                        }
                    }
                }
            }

            F[0] = 0; F[1] = 0; F[2] = 0;
            steerToward(F, sx, sy, sz, sp.weights.separation, maxSpeed, sp.maxForce, vx, vy, vz);
            if (mates > 0) {
                steerToward(F, ax, ay, az, sp.weights.alignment, maxSpeed, sp.maxForce, vx, vy, vz);
                steerToward(F, cx / mates - px, cy / mates - py, cz / mates - pz, sp.weights.cohesion, maxSpeed, sp.maxForce, vx, vy, vz);
            }
            let fx = F[0], fy = F[1], fz = F[2];

            // Walls: the current position and a look-ahead point both feel a soft push inward.
            W[0] = 0; W[1] = 0; W[2] = 0;
            for (let t = 0; t <= WALL_LOOKAHEAD; t += WALL_LOOKAHEAD) {
                wallPush(W, 0, px + vx * t);
                wallPush(W, 1, py + vy * t);
                wallPush(W, 2, pz + vz * t);
            }
            fx += W[0] * WALL_FORCE * sp.maxForce;
            fy += W[1] * WALL_FORCE * sp.maxForce;
            fz += W[2] * WALL_FORCE * sp.maxForce;

            // Rocks: push out along the surface normal, stronger the closer the fish is.
            for (let o = 0; o < obstacles.length; o++) {
                const rock = obstacles[o];
                for (let t = 0; t <= WALL_LOOKAHEAD; t += WALL_LOOKAHEAD) {
                    const dx = px + vx * t - rock.x, dy = py + vy * t - rock.y, dz = pz + vz * t - rock.z;
                    const len = Math.hypot(dx, dy, dz);
                    const gap = len - rock.r;
                    if (gap < ROCK_RANGE && len > 1e-9) {
                        const s = ((ROCK_RANGE - Math.max(gap, 0)) / ROCK_RANGE) ** 2 * ROCK_FORCE * sp.maxForce / len;
                        fx += dx * s; fy += dy * s; fz += dz * s;
                    }
                }
            }

            // Depth band.
            const frac = (py - TANK.min[1]) / height;
            if (frac < sp.depthBand[0]) fy += (sp.depthBand[0] - frac) * height * DEPTH_FORCE * sp.maxForce;
            else if (frac > sp.depthBand[1]) fy -= (frac - sp.depthBand[1]) * height * DEPTH_FORCE * sp.maxForce;

            // Seeded wander: zero at t = 0 for phase 0, slow and smooth after.
            const ph = phase[i];
            fx += Math.sin(time * 0.31 + ph) * WANDER * sp.maxForce;
            fy += Math.sin(time * 0.23 + ph * 1.7) * WANDER * 0.3 * sp.maxForce;
            fz += Math.sin(time * 0.27 + ph * 2.3) * WANDER * sp.maxForce;

            acc[i * 3] = fx; acc[i * 3 + 1] = fy; acc[i * 3 + 2] = fz;
        }
    }

    function integrate(dt) {
        const {pos, vel, species} = school;
        const maxTurn = motion.maxTurnRate * dt;
        for (let i = 0; i < n; i++) {
            const sp = SPECIES[species[i]];
            const ox = vel[i * 3], oy = vel[i * 3 + 1], oz = vel[i * 3 + 2];
            const oLen = Math.hypot(ox, oy, oz) || 1e-6;
            let nx = ox + acc[i * 3] * dt, ny = oy + acc[i * 3 + 1] * dt, nz = oz + acc[i * 3 + 2] * dt;
            let nLen = Math.hypot(nx, ny, nz);

            // Turn-rate limit: rotate the old heading toward the new one by at most maxTurn.
            const ax = ox / oLen, ay = oy / oLen, az = oz / oLen;
            let bx, by, bz;
            if (nLen < 1e-6) { bx = ax; by = ay; bz = az; nLen = oLen; }
            else { bx = nx / nLen; by = ny / nLen; bz = nz / nLen; }
            const cos = Math.min(1, Math.max(-1, ax * bx + ay * by + az * bz));
            const angle = Math.acos(cos);
            if (angle > maxTurn) {
                let sin = Math.sin(angle);
                if (sin < 1e-6) {
                    // Straight reversal: turn about the vertical axis instead.
                    bx = -az; by = 0; bz = ax;
                    const l = Math.hypot(bx, bz) || 1;
                    bx /= l; bz /= l;
                    const t = maxTurn;
                    bx = ax * Math.cos(t) + bx * Math.sin(t);
                    by = ay * Math.cos(t);
                    bz = az * Math.cos(t) + bz * Math.sin(t);
                } else {
                    const t = maxTurn / angle;
                    const wa = Math.sin((1 - t) * angle) / sin, wb = Math.sin(t * angle) / sin;
                    bx = ax * wa + bx * wb; by = ay * wa + by * wb; bz = az * wa + bz * wb;
                }
            }
            const lo = sp.speed.min * motion.speedScale, hi = sp.speed.max * motion.speedScale;
            const speed = Math.min(hi, Math.max(lo, nLen));
            const bl = Math.hypot(bx, by, bz) || 1;
            vel[i * 3] = (bx / bl) * speed; vel[i * 3 + 1] = (by / bl) * speed; vel[i * 3 + 2] = (bz / bl) * speed;

            pos[i * 3] += vel[i * 3] * dt;
            pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
            pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
            confine(i);
        }
    }

    function clampToWalls(i) {
        for (let k = 0; k < 3; k++) {
            const v = school.pos[i * 3 + k];
            school.pos[i * 3 + k] = Math.min(TANK.max[k] - SKIN, Math.max(TANK.min[k] + SKIN, v));
        }
    }

    function confine(i) {
        const pos = school.pos;
        clampToWalls(i);
        for (let o = 0; o < obstacles.length; o++) {
            const rock = obstacles[o];
            const dx = pos[i * 3] - rock.x, dy = pos[i * 3 + 1] - rock.y, dz = pos[i * 3 + 2] - rock.z;
            const len = Math.hypot(dx, dy, dz);
            if (len < rock.r + 0.02) {
                // Out along the normal; straight up if the fish sits at the very centre.
                const s = len > 1e-9 ? (rock.r + 0.02) / len : 0;
                pos[i * 3] = rock.x + (len > 1e-9 ? dx * s : 0);
                pos[i * 3 + 1] = rock.y + (len > 1e-9 ? dy * s : rock.r + 0.02);
                pos[i * 3 + 2] = rock.z + (len > 1e-9 ? dz * s : 0);
            }
        }
        clampToWalls(i);
    }

    function step(frameDt) {
        let left = Math.min(MAX_FRAME, Math.max(0, frameDt));
        while (left > 1e-9) {
            const dt = Math.min(SUBSTEP, left);
            computeForces();
            integrate(dt);
            time += dt;
            left -= dt;
        }
    }

    return {school, acc, computeForces, step, get time() { return time; }};
}
