import assert from 'node:assert/strict';
import {test} from 'node:test';

import {makeRng} from '../../Assets/js/sim/rng.js';
import {SPECIES, speciesById} from '../../Assets/js/sim/species.js';
import {TANK, makeTank, insideBounds} from '../../Assets/js/sim/tank.js';
import {spawnSchool} from '../../Assets/js/sim/spawn.js';
import {motionProfile} from '../../Assets/js/sim/quality.js';
import {createSim, schoolFrom} from '../../Assets/js/sim/boids.js';

const open = {obstacles: []};
const normal = motionProfile(false);
const accel = (sim, i) => [sim.acc[i * 3], sim.acc[i * 3 + 1], sim.acc[i * 3 + 2]];
const speedOf = (s, i) => Math.hypot(s.vel[i * 3], s.vel[i * 3 + 1], s.vel[i * 3 + 2]);
const mid = [0, 3, 0];

test('separation pushes close neighbours apart', () => {
    const school = schoolFrom([
        {species: 'glassfin', pos: [0, 3, 0], vel: [1, 0, 0]},
        {species: 'glassfin', pos: [0, 3, 0.08], vel: [1, 0, 0]},
    ]);
    const sim = createSim({school, tank: open, motion: normal});
    sim.computeForces();
    assert.ok(accel(sim, 0)[2] < 0, 'fish 0 pushed to -z');
    assert.ok(accel(sim, 1)[2] > 0, 'fish 1 pushed to +z');
});

test('alignment turns a fish toward its school mates heading', () => {
    const school = schoolFrom([
        {species: 'dartback', pos: [0, 3, 0], vel: [1.5, 0, 0]},
        {species: 'dartback', pos: [0.9, 3, 0], vel: [0, 0, 1.5]},
        {species: 'dartback', pos: [-0.9, 3, 0], vel: [0, 0, 1.5]},
    ]);
    const sim = createSim({school, tank: open, motion: normal});
    sim.computeForces();
    assert.ok(accel(sim, 0)[2] > 0, 'fish 0 steers toward +z');
});

test('cohesion pulls a fish toward the school centre', () => {
    const sp = speciesById('glassfin');
    const d = sp.perception * 0.8;
    const school = schoolFrom([
        {species: 'glassfin', pos: [0, 3, 0], vel: [1, 0, 0]},
        {species: 'glassfin', pos: [0, 3, d], vel: [1, 0, 0]},
        {species: 'glassfin', pos: [0.1, 3, d], vel: [1, 0, 0]},
    ]);
    const sim = createSim({school, tank: open, motion: normal});
    sim.computeForces();
    assert.ok(accel(sim, 0)[2] > 0, 'fish 0 drawn toward +z');
});

test('only school mates of the same species align and cohere', () => {
    const school = schoolFrom([
        {species: 'glassfin', pos: [0, 3, 0], vel: [1, 0, 0]},
        {species: 'dartback', pos: [0, 3, 0.9], vel: [0, 0, 1.5]},
    ]);
    const sim = createSim({school, tank: open, motion: normal});
    sim.computeForces();
    const [, , az] = accel(sim, 0);
    assert.ok(Math.abs(az) < 1e-6 || az < 0, 'no pull toward another species');
});

test('a fish swimming at a wall is steered back inside', () => {
    for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
        const pos = [...mid];
        pos[axis] = sign > 0 ? TANK.max[axis] - 0.3 : TANK.min[axis] + 0.3;
        const vel = [0, 0, 0];
        vel[axis] = sign * 1.2;
        const sim = createSim({school: schoolFrom([{species: 'glassfin', pos, vel}]), tank: open, motion: normal});
        sim.computeForces();
        assert.ok(Math.sign(accel(sim, 0)[axis]) === -sign, `axis ${axis} sign ${sign}`);
    }
});

test('a fish heading into a rock steers around it', () => {
    const tank = {obstacles: [{x: 2, y: 1, z: 0, r: 1}]};
    const school = schoolFrom([{species: 'dartback', pos: [0, 1.15, 0.05], vel: [2, 0, 0]}]);
    const sim = createSim({school, tank, motion: normal});
    sim.computeForces();
    const a = accel(sim, 0);
    assert.ok(a[1] > 0 || a[2] > 0, 'pushed off the line to the rock centre');
    assert.ok(a[0] < 0, 'braked against the rock');
});

test('rocks are never entered over a long swim', () => {
    const rng = makeRng('rocks');
    const tank = makeTank(rng);
    const school = spawnSchool(rng, tank, 120);
    const sim = createSim({school, tank, motion: normal});
    for (let step = 0; step < 1800; step++) {
        sim.step(1 / 60);
        for (let i = 0; i < school.count; i++) {
            for (const o of tank.obstacles) {
                const d = Math.hypot(school.pos[i * 3] - o.x, school.pos[i * 3 + 1] - o.y, school.pos[i * 3 + 2] - o.z);
                assert.ok(d > o.r * 0.9, `fish ${i} entered a rock at step ${step}`);
            }
        }
    }
});

test('the school stays in the tank, finite, and within species speeds', () => {
    const rng = makeRng(77);
    const tank = makeTank(rng);
    const school = spawnSchool(rng, tank, 120);
    const sim = createSim({school, tank, motion: normal});
    for (let step = 0; step < 3600; step++) sim.step(1 / 60);
    for (let i = 0; i < school.count; i++) {
        const p = [school.pos[i * 3], school.pos[i * 3 + 1], school.pos[i * 3 + 2]];
        assert.ok(p.every(Number.isFinite), `fish ${i} finite`);
        assert.ok(insideBounds(p), `fish ${i} inside: ${p}`);
        const sp = SPECIES[school.species[i]];
        const v = speedOf(school, i);
        assert.ok(v >= sp.speed.min * 0.999 && v <= sp.speed.max * 1.001, `fish ${i} speed ${v}`);
    }
});

test('a long frame gap does not tunnel fish through the walls', () => {
    const school = schoolFrom([{species: 'dartback', pos: [7.5, 3, 0], vel: [2.3, 0, 0]}]);
    const sim = createSim({school, tank: open, motion: normal});
    sim.step(5);
    assert.ok(insideBounds([school.pos[0], school.pos[1], school.pos[2]]));
});

test('the same seed swims the same path', () => {
    const run = () => {
        const rng = makeRng('same');
        const tank = makeTank(rng);
        const school = spawnSchool(rng, tank, 64);
        const sim = createSim({school, tank, motion: normal});
        for (let s = 0; s < 600; s++) sim.step(1 / 60);
        return Array.from(school.pos);
    };
    assert.deepEqual(run(), run());
});

test('fish drift back toward their depth band', () => {
    const eel = speciesById('silkeel');
    const school = schoolFrom([{species: 'silkeel', pos: [0, 5.2, 0], vel: [eel.speed.min, 0, 0]}]);
    const sim = createSim({school, tank: open, motion: normal});
    sim.computeForces();
    assert.ok(accel(sim, 0)[1] < 0, 'eel near the surface is pulled down');
});

test('reduced motion caps speed and turn rate', () => {
    const calm = motionProfile(true);
    const rng = makeRng('calm');
    const tank = makeTank(rng);
    const school = spawnSchool(rng, tank, 64);
    const sim = createSim({school, tank, motion: calm});
    const prev = new Float32Array(school.vel);
    let worstTurn = 0;
    for (let step = 0; step < 900; step++) {
        prev.set(school.vel);
        sim.step(1 / 60);
        for (let i = 0; i < school.count; i++) {
            const sp = SPECIES[school.species[i]];
            assert.ok(speedOf(school, i) <= sp.speed.max * calm.speedScale * 1.001, 'slow');
            const a = [prev[i * 3], prev[i * 3 + 1], prev[i * 3 + 2]];
            const b = [school.vel[i * 3], school.vel[i * 3 + 1], school.vel[i * 3 + 2]];
            const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b));
            worstTurn = Math.max(worstTurn, Math.acos(Math.min(1, Math.max(-1, cos))) * 60);
        }
    }
    assert.ok(worstTurn <= calm.maxTurnRate * 1.05, `turn rate ${worstTurn} rad/s`);
});
