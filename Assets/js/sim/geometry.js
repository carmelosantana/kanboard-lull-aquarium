// Procedural meshes as plain typed arrays, so they can be tested without three.js.
// The renderer copies them into BufferGeometry attributes.
//
// A fish points along +x: the nose sits at x = +length/2, the tail tip at -length/2.
// `flex` is 0 at the nose and 1 at the tail tip; the vertex shader bends the body
// sideways by flex², so the head stays steady and the tail beats.
// `fin` is 1 on fin vertices (drawn translucent) and 0 on the body.

const PROFILE = {
    // [a, b, floor]: height(t) ∝ t^a (1-t)^b, never thinner than floor near the tail.
    spindle: [0.6, 1.0, 0.15],
    torpedo: [0.35, 0.9, 0.18],
    disc: [0.5, 0.8, 0.12],
    round: [0.5, 0.6, 0.2],
    ribbon: [0.15, 0.5, 0],
};

const TAIL = {
    // [spread angle, ray length at angle fraction f in 0..1]
    fork: [0.55, (f) => 0.5 + 0.5 * f],
    lyre: [0.6, (f) => 0.45 + 0.55 * f * f],
    fan: [0.75, (f) => 1 - 0.2 * f * f],
};

const DORSAL = {spindle: 0.3, torpedo: 0.25, disc: 0.45};

class MeshBuilder {
    constructor() {
        this.p = [];
        this.uv = [];
        this.flex = [];
        this.fin = [];
        this.idx = [];
    }

    vertex(x, y, z, u, v, flex, fin) {
        this.p.push(x, y, z);
        this.uv.push(u, v);
        this.flex.push(flex);
        this.fin.push(fin);
        return this.p.length / 3 - 1;
    }

    tri(a, b, c) {
        this.idx.push(a, b, c);
    }

    finish(extra = {}) {
        const positions = new Float32Array(this.p);
        const indices = new Uint16Array(this.idx);
        return {
            positions,
            normals: vertexNormals(positions, indices),
            uvs: new Float32Array(this.uv),
            flex: new Float32Array(this.flex),
            fin: new Float32Array(this.fin),
            indices,
            ...extra,
        };
    }
}

/** Area-weighted vertex normals; a vertex with no area (a collapsed tip) faces +x. */
export function vertexNormals(positions, indices) {
    const n = new Float32Array(positions.length);
    for (let t = 0; t < indices.length; t += 3) {
        const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
        const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
        const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const i of [a, b, c]) { n[i] += nx; n[i + 1] += ny; n[i + 2] += nz; }
    }
    for (let i = 0; i < n.length; i += 3) {
        const len = Math.hypot(n[i], n[i + 1], n[i + 2]);
        if (len < 1e-12) { n[i] = 1; n[i + 1] = 0; n[i + 2] = 0; }
        else { n[i] /= len; n[i + 1] /= len; n[i + 2] /= len; }
    }
    return n;
}

export function buildFishMesh(sp, segments) {
    const L = sp.length;
    const xNose = L / 2;
    const flexAt = (x) => Math.min(1, Math.max(0, (xNose - x) / L));
    const pointTail = sp.tail === 'point';
    const bodyLen = pointTail ? L : L * 0.78;
    const radial = segments >= 16 ? 10 : 8;
    const [a, b, floor] = PROFILE[sp.profile];
    const m = new MeshBuilder();

    // Body: a nose vertex, then `segments` elliptical rings to the tail base.
    const raw = [];
    for (let s = 1; s <= segments; s++) {
        const t = s / segments;
        let h = Math.pow(t, a) * Math.pow(1 - t, b);
        raw.push(h);
    }
    const peak = Math.max(...raw);
    const profile = raw.map((h, s) => {
        const t = (s + 1) / segments;
        const norm = h / peak;
        // The floor only applies past the widest point, so the nose still tapers.
        return t > 0.5 ? Math.max(norm, floor) : norm;
    });

    const nose = m.vertex(xNose, 0, 0, 0, 0.5, 0, 0);
    const halfH = sp.height / 2;
    let prevRing = null;
    profile.forEach((k, s) => {
        const t = (s + 1) / segments;
        const x = xNose - t * bodyLen;
        const ring = [];
        for (let r = 0; r < radial; r++) {
            const phi = (r / radial) * Math.PI * 2;
            const y = Math.sin(phi) * halfH * k;
            const z = Math.cos(phi) * (sp.width / 2) * k;
            ring.push(m.vertex(x, y, z, flexAt(x), 0.5 + y / sp.height, flexAt(x), 0));
        }
        for (let r = 0; r < radial; r++) {
            const r2 = (r + 1) % radial;
            if (prevRing === null) m.tri(nose, ring[r2], ring[r]);
            else {
                m.tri(prevRing[r], prevRing[r2], ring[r2]);
                m.tri(prevRing[r], ring[r2], ring[r]);
            }
        }
        prevRing = ring;
    });
    const tailHalf = halfH * profile[profile.length - 1];

    // Tail fin: a fan of rays from the tail base, scaled so it ends at the tail tip.
    if (!pointTail) {
        const [spread, rayLen] = TAIL[sp.tail];
        const rays = segments >= 16 ? 8 : 6;
        const xBase = xNose - bodyLen;
        const finLen = L - bodyLen;
        const angles = [], lens = [];
        for (let j = 0; j <= rays; j++) {
            const th = -spread + (2 * spread * j) / rays;
            angles.push(th);
            lens.push(rayLen(Math.abs(th) / spread));
        }
        const reach = Math.max(...angles.map((th, j) => lens[j] * Math.cos(th)));
        const scale = finLen / reach;
        const centre = m.vertex(xBase, 0, 0, flexAt(xBase), 0.5, flexAt(xBase), 1);
        const inner = [], outer = [];
        angles.forEach((th, j) => {
            const len = lens[j] * scale;
            for (const [list, f] of [[inner, 0.5], [outer, 1]]) {
                const x = xBase - Math.cos(th) * len * f;
                const y = Math.sin(th) * len * f + Math.sign(th) * tailHalf * f * 0.5;
                list.push(m.vertex(x, y, 0, flexAt(x), 0.5 + y / sp.height, flexAt(x), 1));
            }
        });
        for (let j = 0; j < rays; j++) {
            m.tri(centre, inner[j], inner[j + 1]);
            m.tri(inner[j], outer[j], outer[j + 1]);
            m.tri(inner[j], outer[j + 1], inner[j + 1]);
        }
    }

    // Dorsal fin (and a matching ventral fin on the disc): a swept-back sail.
    const sail = DORSAL[sp.profile];
    if (sail) {
        const sides = sp.profile === 'disc' ? [1, -1] : [1];
        const ringH = (t) => halfH * profile[Math.max(0, Math.min(profile.length - 1, Math.round(t * segments) - 1))];
        for (const side of sides) {
            const base = [0.3, 0.5, 0.7].map((t) => {
                const x = xNose - t * bodyLen;
                return m.vertex(x, side * ringH(t) * 0.95, 0, flexAt(x), 0.5 + (side * ringH(t)) / sp.height, flexAt(x), 1);
            });
            const ax = xNose - 0.78 * bodyLen;
            const ay = side * (ringH(0.5) + sp.height * sail);
            const apex = m.vertex(ax, ay, 0, flexAt(ax), 0.5 + ay / sp.height, flexAt(ax), 1);
            m.tri(base[0], base[1], apex);
            m.tri(base[1], base[2], apex);
        }
    }

    return m.finish();
}

/** A unit-height kelp blade (y from 0 to 1), tapering; sway = y^1.5. */
export function buildKelpMesh(segments) {
    const m = new MeshBuilder();
    let prev = null;
    for (let s = 0; s <= segments; s++) {
        const y = s / segments;
        const half = 0.5 * (1 - 0.75 * y) + 0.05 * Math.sin(y * Math.PI * 3);
        const row = [m.vertex(-half, y, 0, 0, y, 0, 0), m.vertex(half, y, 0, 1, y, 0, 0)];
        if (prev) {
            m.tri(prev[0], prev[1], row[1]);
            m.tri(prev[0], row[1], row[0]);
        }
        prev = row;
    }
    const mesh = m.finish();
    const sway = new Float32Array(mesh.positions.length / 3);
    for (let v = 0; v < sway.length; v++) sway[v] = mesh.positions[v * 3 + 1] ** 1.5;
    delete mesh.flex;
    delete mesh.fin;
    mesh.sway = sway;
    return mesh;
}
