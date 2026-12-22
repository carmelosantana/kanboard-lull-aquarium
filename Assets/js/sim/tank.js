// The tank's volume and its rocks. The sim swims inside TANK; rocks are spheres the
// fish steer around (the renderer draws them as lumpy stones over the same spheres).

import {range} from './rng.js';

export const TANK = Object.freeze({
    min: Object.freeze([-8, 0, -4]),
    max: Object.freeze([8, 6, 4]),
});

export function insideBounds(p, margin = 0) {
    for (let k = 0; k < 3; k++) {
        if (p[k] < TANK.min[k] + margin || p[k] > TANK.max[k] - margin) return false;
    }
    return true;
}

/** Rocks resting on the sand, kept clear of the walls and of each other. */
export function makeTank(rng, rockCount = 5) {
    const obstacles = [];
    let tries = 0;
    while (obstacles.length < rockCount && tries++ < 200) {
        const r = range(rng, 0.5, 1.3);
        const rock = {
            x: range(rng, TANK.min[0] + r + 0.5, TANK.max[0] - r - 0.5),
            y: TANK.min[1] + r * range(rng, 0.25, 0.6),
            z: range(rng, TANK.min[2] + r + 0.3, TANK.max[2] - r - 0.3),
            r,
        };
        const clear = obstacles.every((o) => Math.hypot(o.x - rock.x, o.z - rock.z) > o.r + rock.r + 0.4);
        if (clear) obstacles.push(rock);
    }
    return {obstacles};
}
