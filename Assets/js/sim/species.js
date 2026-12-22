// The tank's residents. All five are invented for this saver: each has its own body
// profile (the geometry builder reads it) and its own skin pattern (the fragment shader
// reads it), plus the numbers the schooling sim needs.
//
// Units: the tank is about 16 wide, 6 tall and 8 deep; a fish is 0.3 to 1.4 long.
// depthBand is the fraction of the tank height a species prefers (0 = sand, 1 = surface).
// The body wave: lateral bend = flexAmp · length · flex^envelope · sin(phase − waveK · flex),
// so a high waveK and an envelope of 1 make an eel's whole body undulate.

export const PATTERN_CODE = {stripe: 0, spots: 1, bands: 2, chevron: 3, gradient: 4};

export const SPECIES = Object.freeze([
    {
        id: 'glassfin',
        name: 'Glassfin',
        profile: 'spindle',
        pattern: 'stripe',
        tail: 'fork',
        length: 0.34, height: 0.11, width: 0.05,
        palette: {base: '#9fd8e6', accent: '#ff5f7a', belly: '#e9f6f8'},
        speed: {min: 0.7, max: 1.6},
        maxForce: 2.4,
        perception: 1.1,
        weights: {separation: 1.6, alignment: 1.2, cohesion: 1.0},
        depthBand: [0.45, 0.85],
        tailHz: 4.2,
        flexAmp: 0.32,
        waveK: 3.0,
        envelope: 2,
        share: 0.36,
    },
    {
        id: 'dartback',
        name: 'Dartback',
        profile: 'torpedo',
        pattern: 'chevron',
        tail: 'lyre',
        length: 0.55, height: 0.15, width: 0.09,
        palette: {base: '#3c6f9e', accent: '#f2c14e', belly: '#d7e3ea'},
        speed: {min: 1.0, max: 2.3},
        maxForce: 2.0,
        perception: 1.6,
        weights: {separation: 1.4, alignment: 1.5, cohesion: 0.9},
        depthBand: [0.3, 0.7],
        tailHz: 3.4,
        flexAmp: 0.24,
        waveK: 3.2,
        envelope: 2,
        share: 0.24,
    },
    {
        id: 'moonplate',
        name: 'Moonplate',
        profile: 'disc',
        pattern: 'bands',
        tail: 'fan',
        length: 0.62, height: 0.58, width: 0.07,
        palette: {base: '#e8dcc0', accent: '#3a2f4a', belly: '#f7f1e3'},
        speed: {min: 0.35, max: 0.8},
        maxForce: 0.9,
        perception: 2.0,
        weights: {separation: 1.8, alignment: 0.5, cohesion: 0.4},
        depthBand: [0.35, 0.75],
        tailHz: 1.6,
        flexAmp: 0.18,
        waveK: 2.4,
        envelope: 2,
        share: 0.14,
    },
    {
        id: 'lanternpuff',
        name: 'Lanternpuff',
        profile: 'round',
        pattern: 'spots',
        tail: 'fan',
        length: 0.42, height: 0.3, width: 0.26,
        palette: {base: '#e0874a', accent: '#fff3b0', belly: '#f6d5b5'},
        speed: {min: 0.25, max: 0.6},
        maxForce: 0.8,
        perception: 1.4,
        weights: {separation: 2.0, alignment: 0.3, cohesion: 0.3},
        depthBand: [0.15, 0.55],
        tailHz: 2.4,
        flexAmp: 0.14,
        waveK: 2.0,
        envelope: 2,
        share: 0.14,
    },
    {
        id: 'silkeel',
        name: 'Silk eel',
        profile: 'ribbon',
        pattern: 'gradient',
        tail: 'point',
        length: 1.4, height: 0.12, width: 0.08,
        palette: {base: '#3d3a78', accent: '#7fd9ff', belly: '#cfc6ea'},
        speed: {min: 0.3, max: 0.75},
        maxForce: 0.7,
        perception: 2.2,
        weights: {separation: 2.2, alignment: 0.1, cohesion: 0.05},
        depthBand: [0.04, 0.3],
        tailHz: 0.9,
        flexAmp: 0.13,
        waveK: 9.0,
        envelope: 1,
        share: 0.12,
    },
]);

const byId = new Map(SPECIES.map((s) => [s.id, s]));

export function speciesById(id) {
    return byId.get(id);
}
