import assert from 'node:assert/strict';
import {test} from 'node:test';

import {SPECIES, speciesById} from '../../Assets/js/sim/species.js';
import {QUALITY, motionProfile, qualityTier} from '../../Assets/js/sim/quality.js';

test('there are several species with unique ids', () => {
    assert.ok(SPECIES.length >= 4, 'at least four species');
    const ids = SPECIES.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.equal(speciesById(id).id, id);
    assert.equal(speciesById('nope'), undefined);
});

test('each species has its own body profile and skin pattern', () => {
    const profiles = new Set(SPECIES.map((s) => s.profile));
    const patterns = new Set(SPECIES.map((s) => s.pattern));
    assert.equal(profiles.size, SPECIES.length, 'one body profile per species');
    assert.equal(patterns.size, SPECIES.length, 'one skin pattern per species');
});

test('species parameters are in sane ranges', () => {
    let share = 0;
    for (const s of SPECIES) {
        assert.ok(s.length > 0 && s.height > 0 && s.width > 0, `${s.id} dimensions`);
        assert.ok(s.speed.min > 0 && s.speed.min < s.speed.max, `${s.id} speed`);
        assert.ok(s.maxForce > 0, `${s.id} maxForce`);
        assert.ok(s.perception > s.length, `${s.id} sees past its own body`);
        const [lo, hi] = s.depthBand;
        assert.ok(lo >= 0 && hi <= 1 && lo < hi, `${s.id} depth band`);
        for (const k of ['separation', 'alignment', 'cohesion']) {
            assert.ok(s.weights[k] >= 0, `${s.id} ${k}`);
        }
        assert.ok(s.tailHz > 0 && s.flexAmp > 0 && s.flexAmp < 1, `${s.id} tail`);
        assert.ok(s.waveK > 0, `${s.id} wave number`);
        assert.ok(s.envelope >= 1 && s.envelope <= 2, `${s.id} flex envelope`);
        assert.match(s.palette.base, /^#[0-9a-f]{6}$/i);
        assert.match(s.palette.accent, /^#[0-9a-f]{6}$/i);
        assert.match(s.palette.belly, /^#[0-9a-f]{6}$/i);
        share += s.share;
    }
    assert.ok(Math.abs(share - 1) < 1e-9, 'population shares sum to 1');
});

test('eels undulate along the whole body; finned fish beat mostly at the tail', () => {
    const eel = speciesById('silkeel');
    for (const s of SPECIES) {
        if (s === eel) continue;
        assert.ok(eel.waveK > s.waveK, `${s.id} has a shorter body wave than the eel`);
        assert.ok(eel.envelope < s.envelope, `${s.id} bends more at the tail than along the body`);
    }
});

test('quality tiers scale fish count and effects upward', () => {
    const {low, medium, high} = QUALITY;
    for (const key of ['fishCount', 'bubbles', 'godRays', 'plants', 'causticSize']) {
        assert.ok(low[key] < medium[key] && medium[key] < high[key], `${key} rises with quality`);
    }
    assert.ok(low.maxPixelRatio <= medium.maxPixelRatio && medium.maxPixelRatio <= high.maxPixelRatio);
});

test('no tier uses MSAA, which made GPU frames differ between same-seed runs', () => {
    for (const [name, tier] of Object.entries(QUALITY)) assert.equal(tier.antialias, false, name);
});

test('an unknown quality falls back to medium', () => {
    assert.equal(qualityTier('ultra'), QUALITY.medium);
    assert.equal(qualityTier(undefined), QUALITY.medium);
    assert.equal(qualityTier('low'), QUALITY.low);
});

test('reduced motion slows everything and removes rapid movement', () => {
    const normal = motionProfile(false);
    const calm = motionProfile(true);
    assert.equal(normal.speedScale, 1);
    assert.ok(calm.speedScale <= 0.4);
    assert.ok(calm.tailHzScale <= 0.5);
    assert.ok(calm.cameraDrift < normal.cameraDrift);
    assert.ok(calm.bubbleSpeed < normal.bubbleSpeed);
    assert.ok(calm.causticSpeed < normal.causticSpeed);
    assert.ok(calm.maxTurnRate < normal.maxTurnRate);
});
