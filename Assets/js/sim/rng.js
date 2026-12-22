// Seeded randomness. Everything the aquarium draws or moves derives from one seed, so a
// seed always gives the same tank.

/** FNV-1a over the seed's string form, as an unsigned 32-bit integer. */
export function hashSeed(seed) {
    const text = String(seed);
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

/** mulberry32: a small, fast generator returning floats in [0, 1). */
export function makeRng(seed) {
    let state = hashSeed(seed);
    return function rng() {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Helpers over any rng() function. */
export const range = (rng, min, max) => min + (max - min) * rng();
export const pick = (rng, list) => list[Math.floor(rng() * list.length) % list.length];
