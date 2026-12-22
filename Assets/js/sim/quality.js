// Quality tiers and the reduced-motion profile. Lull passes ctx.quality and
// ctx.reducedMotion; everything that costs GPU time or moves quickly is read from here.

export const QUALITY = Object.freeze({
    low: Object.freeze({
        fishCount: 28,
        bubbles: 40,
        godRays: 3,
        plants: 10,
        causticSize: 128,
        maxPixelRatio: 1,
        antialias: false,
        plantSegments: 6,
        fishSegments: 10,
    }),
    medium: Object.freeze({
        fishCount: 64,
        bubbles: 110,
        godRays: 5,
        plants: 18,
        causticSize: 256,
        maxPixelRatio: 1.5,
        antialias: false,
        plantSegments: 10,
        fishSegments: 14,
    }),
    high: Object.freeze({
        fishCount: 120,
        bubbles: 220,
        godRays: 8,
        plants: 28,
        causticSize: 512,
        maxPixelRatio: 2,
        antialias: false,
        plantSegments: 14,
        fishSegments: 18,
    }),
});

// No tier uses MSAA. On a real GPU, multisampling made same-seed frames differ by a few
// pixels between runs (where bubbles, god rays and sand overlap), so Lull's `deterministic`
// check failed intermittently; it also doubled the frame time on software GL. Edges are
// smoothed by the pixel ratio Lull passes instead (up to 2 at high).
export function qualityTier(name) {
    return Object.hasOwn(QUALITY, name) ? QUALITY[name] : QUALITY.medium;
}

/** How fast things may move. Reduced motion keeps the tank alive but drifting slowly. */
export function motionProfile(reducedMotion) {
    return reducedMotion
        ? {speedScale: 0.3, tailHzScale: 0.4, cameraDrift: 0.15, bubbleSpeed: 0.12, causticSpeed: 0.2, swaySpeed: 0.3, maxTurnRate: 0.5}
        : {speedScale: 1, tailHzScale: 1, cameraDrift: 1, bubbleSpeed: 0.55, causticSpeed: 1, swaySpeed: 1, maxTurnRate: 2.2};
}
