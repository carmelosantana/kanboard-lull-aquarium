import assert from 'node:assert/strict';
import {test} from 'node:test';

import {makeRng} from '../../Assets/js/sim/rng.js';
import {causticPattern} from '../../Assets/js/sim/textures.js';

test('caustics are deterministic from the seed', () => {
    assert.deepEqual(causticPattern(makeRng(4), 64), causticPattern(makeRng(4), 64));
    assert.notDeepEqual(causticPattern(makeRng(4), 64), causticPattern(makeRng(5), 64));
});

test('caustics have bright filaments over dark cells', () => {
    const px = causticPattern(makeRng(8), 128);
    assert.equal(px.length, 128 * 128);
    let min = 255, max = 0, bright = 0;
    for (const v of px) {
        min = Math.min(min, v);
        max = Math.max(max, v);
        if (v > 160) bright++;
    }
    assert.ok(min < 40 && max > 220, `range ${min}..${max}`);
    const share = bright / px.length;
    assert.ok(share > 0.03 && share < 0.4, `bright share ${share}`);
});

test('caustics tile without a seam', () => {
    const size = 128;
    const px = causticPattern(makeRng(2), size);
    // Compare the wrap-around step with the average step between any two adjacent columns/rows.
    const colStep = (a, b) => { let t = 0; for (let y = 0; y < size; y++) t += Math.abs(px[y * size + a] - px[y * size + b]); return t; };
    const rowStep = (a, b) => { let t = 0; for (let x = 0; x < size; x++) t += Math.abs(px[a * size + x] - px[b * size + x]); return t; };
    let avgCol = 0, avgRow = 0;
    for (let k = 0; k < size - 1; k++) { avgCol += colStep(k, k + 1); avgRow += rowStep(k, k + 1); }
    avgCol /= size - 1;
    avgRow /= size - 1;
    assert.ok(colStep(size - 1, 0) < avgCol * 2, `column seam ${colStep(size - 1, 0)} vs ${avgCol}`);
    assert.ok(rowStep(size - 1, 0) < avgRow * 2, `row seam ${rowStep(size - 1, 0)} vs ${avgRow}`);
});
