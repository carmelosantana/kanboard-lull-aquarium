// Integration tests against Lull's vendored three.js. In CI the harness clones Lull next to
// this plugin (plugins/Lull), the same layout as the dev checkout.

import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';

import {makeRng} from '../../Assets/js/sim/rng.js';
import {QUALITY} from '../../Assets/js/sim/quality.js';

const here = dirname(fileURLToPath(import.meta.url));
const threePath = join(here, '../../../Lull/Assets/vendor/three/three.module.js');
const haveThree = existsSync(threePath);
const skip = haveThree ? false : 'Lull/Assets/vendor/three is not checked out next to this plugin';
const THREE = haveThree ? await import(pathToFileURL(threePath).href) : null;
const {default: saver} = await import('../../Assets/js/aquarium.js');
const {buildWorld} = await import('../../Assets/js/render/world.js');

class FakeRenderer {
    static compiled = [];
    static uploaded = [];
    constructor(opts) {
        this.opts = opts;
        this.renders = 0;
        this.disposed = false;
        this.size = null;
        this.pixelRatio = null;
        FakeRenderer.last = this;
    }
    setPixelRatio(r) { this.pixelRatio = r; }
    setSize(w, h, style) { this.size = [w, h, style]; }
    setClearColor() {}
    compileAsync(scene, camera) { FakeRenderer.compiled.push([scene, camera]); return Promise.resolve(scene); }
    initTexture(t) { FakeRenderer.uploaded.push(t); }
    render(scene, camera) { assert.ok(scene.isScene && camera.isCamera); this.renders++; }
    dispose() { this.disposed = true; }
}

function fakeClock() {
    let now = 0, next = 1;
    const pending = new Map();
    return {
        now: () => now,
        requestFrame(cb) { const h = next++; pending.set(h, cb); return h; },
        cancelFrame(h) { pending.delete(h); },
        tick(ms = 1000 / 60) {
            now += ms;
            const due = [...pending.values()];
            pending.clear();
            for (const cb of due) cb(now);
        },
        get pending() { return pending.size; },
    };
}

function makeCtx(over = {}) {
    const seed = over.seed ?? 1234;
    const errors = [];
    return {
        THREE: {...THREE, WebGLRenderer: FakeRenderer},
        seed,
        rng: makeRng(seed),
        reducedMotion: false,
        quality: 'medium',
        clock: fakeClock(),
        pixelRatio: 1,
        onError: (e) => errors.push(e),
        contract: 1,
        errors,
        ...over,
    };
}

const canvas = {width: 300, height: 150, getContext: () => null};

function resources(scene) {
    const geos = new Set(), mats = new Set(), texs = new Set();
    const addTex = (v) => { if (v && v.isTexture) texs.add(v); };
    scene.traverse((o) => {
        if (o.geometry) geos.add(o.geometry);
        for (const m of [].concat(o.material ?? [])) {
            mats.add(m);
            for (const u of Object.values(m.uniforms ?? {})) addTex(u.value);
            for (const v of Object.values(m)) addTex(v);
        }
    });
    addTex(scene.background);
    return {geos, mats, texs};
}

function watchDisposal(set) {
    const fired = new Set();
    for (const r of set) r.addEventListener('dispose', () => fired.add(r));
    return fired;
}

test('the module exports the aquarium saver', {skip}, () => {
    assert.equal(saver.id, 'aquarium');
    assert.equal(typeof saver.create, 'function');
});

test('create returns the lifecycle and draws through ctx.clock', {skip}, async () => {
    const ctx = makeCtx();
    const inst = await saver.create(canvas, ctx);
    for (const k of ['start', 'stop', 'resize', 'dispose']) assert.equal(typeof inst[k], 'function');
    const r = FakeRenderer.last;
    assert.equal(r.opts.canvas, canvas);
    assert.equal(r.pixelRatio, 1);
    inst.resize(800, 450);
    assert.deepEqual(r.size, [800, 450, false]);
    assert.equal(ctx.clock.pending, 0, 'nothing scheduled before start');
    inst.start();
    inst.start();
    assert.equal(ctx.clock.pending, 1, 'start is idempotent');
    for (let i = 0; i < 5; i++) ctx.clock.tick();
    assert.equal(r.renders, 5);
    inst.stop();
    assert.equal(ctx.clock.pending, 0, 'stop leaves no frame scheduled');
    ctx.clock.tick();
    assert.equal(r.renders, 5);
    inst.start();
    ctx.clock.tick();
    assert.equal(r.renders, 6);
    inst.stop();
    inst.dispose();
    assert.ok(r.disposed);
    assert.deepEqual(ctx.errors, []);
});

test('create warms up shaders and textures before the first frame', {skip}, async () => {
    FakeRenderer.compiled = [];
    FakeRenderer.uploaded = [];
    const ctx = makeCtx();
    const pending = saver.create(canvas, ctx);
    assert.ok(pending instanceof Promise, 'create returns a promise while it compiles');
    const inst = await pending;
    assert.equal(FakeRenderer.compiled.length, 1);
    assert.equal(FakeRenderer.compiled[0][0], inst.scene);
    assert.ok(FakeRenderer.uploaded.length >= 1 && FakeRenderer.uploaded.every((t) => t.isTexture));
    assert.equal(FakeRenderer.last.renders, 0, 'nothing drawn before start');
    inst.dispose();
});

test('a renderer without compileAsync still creates', {skip}, async () => {
    class Plain extends FakeRenderer {}
    Plain.prototype.compileAsync = undefined;
    Plain.prototype.initTexture = undefined;
    const inst = await saver.create(canvas, makeCtx({THREE: {...THREE, WebGLRenderer: Plain}}));
    inst.dispose();
});

test('dispose during the warm-up leaves nothing running', {skip}, async () => {
    const ctx = makeCtx();
    const inst = await saver.create(canvas, ctx);
    inst.dispose();
    inst.start();
    assert.equal(ctx.clock.pending, 0, 'start after dispose does nothing');
});

// MSAA made the high tier's frames differ between same-seed runs on a real GPU (Lull's
// `deterministic` check failed 2 runs in 6; Test/e2e/determinism-check.mjs reproduces it), while
// the same frames without MSAA were identical every time. So no tier asks for it.
test('no quality tier asks the GPU for multisampling', {skip}, async () => {
    for (const quality of ['low', 'medium', 'high']) {
        const inst = await saver.create(canvas, makeCtx({quality}));
        assert.equal(FakeRenderer.last.opts.antialias, false, quality);
        inst.dispose();
    }
});

test('resize updates the camera aspect', {skip}, () => {
    const world = buildWorld(THREE, {rng: makeRng(1), quality: 'low', reducedMotion: false});
    world.resize(1000, 500);
    assert.equal(world.camera.aspect, 2);
    world.resize(390, 844);
    assert.ok(Math.abs(world.camera.aspect - 390 / 844) < 1e-9);
    world.dispose();
});

test('dispose frees every geometry, material and texture, across ten cycles', {skip}, async () => {
    for (let cycle = 0; cycle < 10; cycle++) {
        const ctx = makeCtx({seed: cycle, quality: ['low', 'medium', 'high'][cycle % 3]});
        const inst = await saver.create(canvas, ctx);
        inst.resize(640, 360);
        inst.start();
        for (let i = 0; i < 3; i++) ctx.clock.tick();
        const scene = inst.scene;
        const {geos, mats, texs} = resources(scene);
        assert.ok(geos.size >= 8 && mats.size >= 8 && texs.size >= 1, 'the scene holds resources');
        const g = watchDisposal(geos), m = watchDisposal(mats), t = watchDisposal(texs);
        inst.stop();
        inst.dispose();
        assert.equal(g.size, geos.size, `cycle ${cycle}: geometries freed`);
        assert.equal(m.size, mats.size, `cycle ${cycle}: materials freed`);
        assert.equal(t.size, texs.size, `cycle ${cycle}: textures freed`);
        assert.equal(scene.children.length, 0, 'scene emptied');
        assert.equal(ctx.clock.pending, 0);
    }
});

const run = (opts, frames = 120) => {
    const world = buildWorld(THREE, {rng: makeRng(opts.seed ?? 7), quality: 'medium', reducedMotion: false, ...opts});
    world.resize(1280, 720);
    const fishTrack = [], camTrack = [];
    for (let f = 0; f <= frames; f++) {
        world.update(f / 60, f === 0 ? 0 : 1 / 60);
        fishTrack.push(Float32Array.from(world.school.pos));
        camTrack.push(world.camera.position.toArray());
    }
    const matrices = world.fish.map((m) => Array.from(m.instanceMatrix.array));
    world.dispose();
    return {fishTrack, camTrack, matrices};
};

test('the same seed renders the same tank, another seed a different one', {skip}, () => {
    const a = run({seed: 11}), b = run({seed: 11}), c = run({seed: 12});
    assert.deepEqual(a.matrices, b.matrices);
    assert.deepEqual(a.camTrack, b.camTrack);
    assert.notDeepEqual(a.matrices, c.matrices);
});

test('quality tiers scale the fish and bubble counts', {skip}, () => {
    const counts = ['low', 'medium', 'high'].map((quality) => {
        const w = buildWorld(THREE, {rng: makeRng(3), quality, reducedMotion: false});
        const fish = w.fish.reduce((n, m) => n + m.count, 0);
        const bubbles = w.bubbles.geometry.getAttribute('position').count;
        const plants = w.plants.count;
        w.dispose();
        return {fish, bubbles, plants};
    });
    assert.deepEqual(counts.map((c) => c.fish), [QUALITY.low.fishCount, QUALITY.medium.fishCount, QUALITY.high.fishCount]);
    assert.ok(counts[0].bubbles < counts[1].bubbles && counts[1].bubbles < counts[2].bubbles);
    assert.ok(counts[0].plants < counts[1].plants && counts[1].plants < counts[2].plants);
});

test('fish are drawn instanced, one draw per species', {skip}, () => {
    const w = buildWorld(THREE, {rng: makeRng(3), quality: 'high', reducedMotion: false});
    assert.ok(w.fish.length >= 4);
    for (const m of w.fish) {
        assert.ok(m.isInstancedMesh);
        assert.ok(m.geometry.getAttribute('aFlex'), 'tail-flex attribute');
        assert.ok(m.geometry.getAttribute('aPhase')?.isInstancedBufferAttribute, 'per-fish phase');
        assert.match(m.material.vertexShader, /aFlex/);
    }
    // One shared program (cheap to compile and JIT); each species selects its own skin
    // pattern and colours through uniforms.
    assert.equal(new Set(w.fish.map((m) => m.material.fragmentShader)).size, 1, 'one fish program');
    const patterns = w.fish.map((m) => m.material.uniforms.uPattern.value);
    assert.equal(new Set(patterns).size, w.fish.length, 'own skin pattern per species');
    const shapes = new Set(w.fish.map((m) => Array.from(m.geometry.getAttribute('position').array).join(',')));
    assert.equal(shapes.size, w.fish.length, 'own body mesh per species');
    w.dispose();
});

test('the tank compiles at most eight distinct programs', {skip}, () => {
    const w = buildWorld(THREE, {rng: makeRng(3), quality: 'high', reducedMotion: false});
    const sources = new Set();
    w.scene.traverse((o) => { if (o.material) sources.add(o.material.vertexShader + '\u0000' + o.material.fragmentShader); });
    assert.ok(sources.size <= 8, `${sources.size} programs`);
    w.dispose();
});

test('high quality stays inside the draw-call and triangle budgets', {skip}, () => {
    const spec = JSON.parse(readFileSync(join(here, '../../spec.json'), 'utf8'));
    const w = buildWorld(THREE, {rng: makeRng(3), quality: 'high', reducedMotion: false});
    const s = w.stats();
    assert.ok(s.drawCalls <= spec.budgets.drawCallsMax, `draw calls ${s.drawCalls}`);
    assert.ok(s.triangles <= spec.budgets.trianglesMax, `triangles ${s.triangles}`);
    w.dispose();
});

test('reduced motion halves frame-to-frame change or better', {skip}, () => {
    const delta = (track) => {
        let sum = 0;
        for (let f = 1; f < track.length; f++) {
            for (let k = 0; k < track[f].length; k++) sum += Math.abs(track[f][k] - track[f - 1][k]);
        }
        return sum / (track.length - 1);
    };
    const normal = run({seed: 5, reducedMotion: false});
    const calm = run({seed: 5, reducedMotion: true});
    assert.ok(delta(calm.fishTrack) <= delta(normal.fishTrack) * 0.5, 'fish move at most half as much');
    assert.ok(delta(calm.camTrack) <= delta(normal.camTrack) * 0.5, 'camera drifts at most half as much');
});

test('saver code uses only ctx for time, randomness and three.js', () => {
    const root = join(here, '../../Assets/js');
    const files = [];
    const walk = (d) => {
        for (const e of readdirSync(d, {withFileTypes: true})) {
            if (e.isDirectory()) walk(join(d, e.name));
            else if (e.name.endsWith('.js')) files.push(join(d, e.name));
        }
    };
    walk(root);
    for (const f of files) {
        const src = readFileSync(f, 'utf8');
        for (const bad of [/Math\.random/, /Date\.now/, /performance\.now/, /requestAnimationFrame/, /setTimeout/, /setInterval/,
            /\bwindow\./, /\bdocument\./, /from ['"]three['"]/, /import\(['"]three/, /https?:\/\//, /\bfetch\(/]) {
            assert.doesNotMatch(src, bad, `${f} uses ${bad}`);
        }
    }
});

const scorePath = join(here, '../../../Lull/Assets/js/eval/score.js');
test('spec.json passes Lull\'s validator and every auto item is one Lull measures',
    {skip: existsSync(scorePath) ? false : 'Lull/Assets/js/eval/score.js is not checked out'}, async () => {
        const {AUTO_CHECKS, validateSpec} = await import(pathToFileURL(scorePath).href);
        const spec = JSON.parse(readFileSync(join(here, '../../spec.json'), 'utf8'));
        assert.deepEqual(validateSpec(spec), []);
        for (const item of spec.rubric.filter((r) => r.check === 'auto')) {
            assert.ok(item.id in AUTO_CHECKS, `${item.id} is in the auto-check catalog`);
        }
        for (const id of ['loads', 'no-errors', 'deterministic', 'seed-varies', 'no-leaks', 'stops-cleanly', 'reduced-motion', 'resize', 'non-blank']) {
            assert.ok(spec.rubric.some((r) => r.id === id && r.check === 'auto'), `spec checks ${id}`);
        }
    });
