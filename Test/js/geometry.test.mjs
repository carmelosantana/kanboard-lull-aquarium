import assert from 'node:assert/strict';
import {test} from 'node:test';

import {SPECIES, speciesById} from '../../Assets/js/sim/species.js';
import {buildFishMesh, buildKelpMesh} from '../../Assets/js/sim/geometry.js';

const bbox = (positions) => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) {
        for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], positions[i + k]);
            max[k] = Math.max(max[k], positions[i + k]);
        }
    }
    return {min, max, size: max.map((v, k) => v - min[k])};
};

const bodyOnly = (mesh) => {
    const out = [];
    for (let v = 0; v < mesh.fin.length; v++) {
        if (mesh.fin[v] === 0) out.push(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]);
    }
    return out;
};

for (const sp of SPECIES) {
    test(`${sp.id}: a well-formed mesh`, () => {
        const m = buildFishMesh(sp, 14);
        const verts = m.positions.length / 3;
        assert.ok(verts > 20);
        assert.equal(m.normals.length, verts * 3);
        assert.equal(m.uvs.length, verts * 2);
        assert.equal(m.flex.length, verts);
        assert.equal(m.fin.length, verts);
        assert.equal(m.indices.length % 3, 0);
        for (const i of m.indices) assert.ok(i >= 0 && i < verts);
        for (const v of m.positions) assert.ok(Number.isFinite(v));
        for (let v = 0; v < verts; v++) {
            const len = Math.hypot(m.normals[v * 3], m.normals[v * 3 + 1], m.normals[v * 3 + 2]);
            assert.ok(Math.abs(len - 1) < 1e-4, `unit normal at ${v}`);
        }
    });

    test(`${sp.id}: sized to the species and pointing along +x`, () => {
        const m = buildFishMesh(sp, 14);
        const b = bbox(m.positions);
        assert.ok(Math.abs(b.size[0] - sp.length) / sp.length < 0.12, `length ${b.size[0]} vs ${sp.length}`);
        const body = bbox(bodyOnly(m));
        assert.ok(Math.abs(body.size[1] - sp.height) / sp.height < 0.15, `height ${body.size[1]} vs ${sp.height}`);
        assert.ok(Math.abs(body.size[2] - sp.width) / sp.width < 0.15, `width ${body.size[2]} vs ${sp.width}`);
        // The nose (largest x) does not flex; the tail tip flexes fully.
        let nose = 0, tail = 0;
        for (let v = 0; v < m.flex.length; v++) {
            if (m.positions[v * 3] > m.positions[nose * 3]) nose = v;
            if (m.positions[v * 3] < m.positions[tail * 3]) tail = v;
        }
        assert.equal(m.flex[nose], 0);
        assert.ok(m.flex[tail] > 0.95);
    });

    test(`${sp.id}: flex rises from nose to tail`, () => {
        const m = buildFishMesh(sp, 14);
        for (let a = 0; a < m.flex.length; a++) {
            assert.ok(m.flex[a] >= 0 && m.flex[a] <= 1);
        }
        const pairs = [];
        for (let v = 0; v < m.flex.length; v++) pairs.push([m.positions[v * 3], m.flex[v]]);
        pairs.sort((p, q) => q[0] - p[0]);
        for (let k = 1; k < pairs.length; k++) {
            assert.ok(pairs[k][1] >= pairs[k - 1][1] - 1e-6, 'flex never drops toward the tail');
        }
    });
}

test('body profiles differ in shape', () => {
    const ratio = (id) => {
        const b = bbox(bodyOnly(buildFishMesh(speciesById(id), 14)));
        return {hl: b.size[1] / b.size[0], wh: b.size[2] / b.size[1]};
    };
    assert.ok(ratio('moonplate').hl > 0.7, 'disc is tall');
    assert.ok(ratio('silkeel').hl < 0.12, 'ribbon is long');
    assert.ok(ratio('lanternpuff').wh > 0.7, 'round is plump');
    assert.ok(ratio('glassfin').wh < 0.6, 'spindle is slim');
});

test('more segments means more triangles, inside a per-fish budget', () => {
    for (const sp of SPECIES) {
        const lo = buildFishMesh(sp, 10).indices.length / 3;
        const hi = buildFishMesh(sp, 18).indices.length / 3;
        assert.ok(lo < hi, `${sp.id} scales`);
        assert.ok(hi <= 700, `${sp.id} high tier ${hi} triangles`);
    }
});

test('kelp is a tapered ribbon whose sway weight grows with height', () => {
    const m = buildKelpMesh(10);
    const verts = m.positions.length / 3;
    assert.equal(m.sway.length, verts);
    assert.equal(m.uvs.length, verts * 2);
    const b = bbox(m.positions);
    assert.ok(Math.abs(b.min[1]) < 1e-9 && Math.abs(b.max[1] - 1) < 1e-9, 'unit height from the sand');
    for (let v = 0; v < verts; v++) {
        assert.ok(Math.abs(m.sway[v] - m.positions[v * 3 + 1] ** 1.5) < 1e-6);
    }
    assert.ok(buildKelpMesh(6).indices.length < m.indices.length);
});
