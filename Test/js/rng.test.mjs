import assert from 'node:assert/strict';
import {test} from 'node:test';

import {hashSeed, makeRng} from '../../Assets/js/sim/rng.js';

test('the same seed gives the same sequence', () => {
    const a = makeRng(42);
    const b = makeRng(42);
    const seqA = Array.from({length: 50}, () => a());
    const seqB = Array.from({length: 50}, () => b());
    assert.deepEqual(seqA, seqB);
});

test('different seeds give different sequences', () => {
    const a = makeRng(1);
    const b = makeRng(2);
    assert.notDeepEqual(Array.from({length: 5}, () => a()), Array.from({length: 5}, () => b()));
});

test('values sit in [0, 1)', () => {
    const r = makeRng('kelp');
    for (let i = 0; i < 2000; i++) {
        const v = r();
        assert.ok(v >= 0 && v < 1, `out of range: ${v}`);
    }
});

test('string and number seeds hash to a stable 32-bit integer', () => {
    assert.equal(hashSeed('reef'), hashSeed('reef'));
    assert.notEqual(hashSeed('reef'), hashSeed('reed'));
    assert.equal(hashSeed(7), hashSeed(7));
    for (const s of ['', 'x', 0, 123456789, -5, 3.5]) {
        const h = hashSeed(s);
        assert.ok(Number.isInteger(h) && h >= 0 && h <= 0xffffffff, `bad hash for ${s}: ${h}`);
    }
});
