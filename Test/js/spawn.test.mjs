import assert from 'node:assert/strict';
import {test} from 'node:test';

import {makeRng} from '../../Assets/js/sim/rng.js';
import {SPECIES} from '../../Assets/js/sim/species.js';
import {TANK, makeTank, insideBounds} from '../../Assets/js/sim/tank.js';
import {spawnSchool} from '../../Assets/js/sim/spawn.js';

const snapshot = (school) => ({
    pos: Array.from(school.pos),
    vel: Array.from(school.vel),
    species: Array.from(school.species),
    phase: Array.from(school.phase),
    scale: Array.from(school.scale),
});

test('the tank layout is deterministic from the seed', () => {
    assert.deepEqual(makeTank(makeRng('a')), makeTank(makeRng('a')));
    assert.notDeepEqual(makeTank(makeRng('a')).obstacles, makeTank(makeRng('b')).obstacles);
});

test('rocks sit on the sand and inside the walls', () => {
    const tank = makeTank(makeRng(9));
    assert.ok(tank.obstacles.length >= 3);
    for (const o of tank.obstacles) {
        assert.ok(o.r > 0);
        assert.ok(o.y - o.r <= TANK.min[1] + 0.2, 'rock touches the sand');
        assert.ok(o.x - o.r >= TANK.min[0] && o.x + o.r <= TANK.max[0]);
        assert.ok(o.z - o.r >= TANK.min[2] && o.z + o.r <= TANK.max[2]);
    }
});

test('a seed always spawns the same school', () => {
    const tank = makeTank(makeRng(5));
    const a = spawnSchool(makeRng(5), tank, 60);
    const b = spawnSchool(makeRng(5), tank, 60);
    assert.deepEqual(snapshot(a), snapshot(b));
    const c = spawnSchool(makeRng(6), tank, 60);
    assert.notDeepEqual(snapshot(a).pos, snapshot(c).pos);
});

test('spawn gives the requested count and every species a place', () => {
    const tank = makeTank(makeRng(1));
    const school = spawnSchool(makeRng(1), tank, 64);
    assert.equal(school.count, 64);
    assert.equal(school.pos.length, 64 * 3);
    const counts = SPECIES.map((_, i) => school.species.filter((s) => s === i).length);
    for (const [i, n] of counts.entries()) assert.ok(n >= 1, `${SPECIES[i].id} spawned`);
    const glassfin = counts[SPECIES.findIndex((s) => s.id === 'glassfin')];
    const eel = counts[SPECIES.findIndex((s) => s.id === 'silkeel')];
    assert.ok(glassfin > eel, 'shares shape the population');
});

test('spawned fish start inside the tank, clear of rocks, in their depth band, moving', () => {
    const tank = makeTank(makeRng(3));
    const school = spawnSchool(makeRng(3), tank, 120);
    const height = TANK.max[1] - TANK.min[1];
    for (let i = 0; i < school.count; i++) {
        const p = [school.pos[i * 3], school.pos[i * 3 + 1], school.pos[i * 3 + 2]];
        assert.ok(insideBounds(p, 0.3), `fish ${i} inside with margin`);
        for (const o of tank.obstacles) {
            assert.ok(Math.hypot(p[0] - o.x, p[1] - o.y, p[2] - o.z) > o.r, `fish ${i} clear of rock`);
        }
        const sp = SPECIES[school.species[i]];
        const frac = (p[1] - TANK.min[1]) / height;
        assert.ok(frac >= sp.depthBand[0] - 1e-6 && frac <= sp.depthBand[1] + 1e-6, `fish ${i} depth`);
        const v = Math.hypot(school.vel[i * 3], school.vel[i * 3 + 1], school.vel[i * 3 + 2]);
        assert.ok(v >= sp.speed.min - 1e-6 && v <= sp.speed.max + 1e-6, `fish ${i} speed ${v}`);
    }
});

test('a tiny count still spawns without throwing', () => {
    const tank = makeTank(makeRng(2));
    assert.equal(spawnSchool(makeRng(2), tank, 0).count, 0);
    assert.equal(spawnSchool(makeRng(2), tank, 2).count, 2);
});
