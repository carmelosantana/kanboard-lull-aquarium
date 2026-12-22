// Procedural textures. Nothing is fetched: the caustics are a tileable Worley web
// (F2 − F1 of feature points on a torus), so bright filaments outline dark cells the way
// light focused by surface ripples does. The shader pans two copies of it against each
// other to animate.

import {range} from './rng.js';

export function causticPattern(rng, size, cells = 7) {
    const pts = [];
    for (let cy = 0; cy < cells; cy++) {
        for (let cx = 0; cx < cells; cx++) {
            pts.push([(cx + range(rng, 0.1, 0.9)) / cells, (cy + range(rng, 0.1, 0.9)) / cells]);
        }
    }
    const out = new Uint8Array(size * size);
    const width = 0.35 / cells; // filament half-width in texture units
    for (let y = 0; y < size; y++) {
        const v = (y + 0.5) / size;
        const gy = Math.floor(v * cells);
        for (let x = 0; x < size; x++) {
            const u = (x + 0.5) / size;
            const gx = Math.floor(u * cells);
            let f1 = Infinity, f2 = Infinity;
            for (let oy = -1; oy <= 1; oy++) {
                for (let ox = -1; ox <= 1; ox++) {
                    const cx = (gx + ox + cells) % cells, cy = (gy + oy + cells) % cells;
                    const p = pts[cy * cells + cx];
                    // Wrap the distance so the texture tiles.
                    let dx = Math.abs(u - p[0]); dx = Math.min(dx, 1 - dx);
                    let dy = Math.abs(v - p[1]); dy = Math.min(dy, 1 - dy);
                    const d = Math.hypot(dx, dy);
                    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
                }
            }
            const edge = Math.max(0, 1 - (f2 - f1) / width);
            out[y * size + x] = Math.round(255 * edge ** 2.2);
        }
    }
    return out;
}
