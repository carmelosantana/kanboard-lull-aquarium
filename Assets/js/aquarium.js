// LullAquarium: a fish tank for the Lull screensaver shell (addon contract v1).
//
// Lull imports this module and calls create(canvas, ctx). Everything comes from ctx:
// three.js (ctx.THREE), randomness (ctx.rng), time and frames (ctx.clock), quality and
// reduced motion. No DOM, no listeners, no network.

import {qualityTier} from './sim/quality.js';
import {buildWorld} from './render/world.js';

export default {
    id: 'aquarium',

    create(canvas, ctx) {
        const {THREE, clock} = ctx;
        const tier = qualityTier(ctx.quality);
        const renderer = new THREE.WebGLRenderer({canvas, antialias: tier.antialias, powerPreference: 'low-power'});
        renderer.setPixelRatio(ctx.pixelRatio || 1);
        const world = buildWorld(THREE, {rng: ctx.rng, quality: ctx.quality, reducedMotion: ctx.reducedMotion});
        renderer.setClearColor(world.clearColor, 1);

        let handle = 0;
        let last = null;
        let disposed = false;

        const frame = (now) => {
            handle = 0;
            const dt = last === null ? 0 : (now - last) / 1000;
            last = now;
            world.update(now / 1000, dt);
            renderer.render(world.scene, world.camera);
            handle = clock.requestFrame(frame);
        };

        const stop = () => {
            if (handle) clock.cancelFrame(handle);
            handle = 0;
        };

        const instance = {
            start() {
                if (handle || disposed) return;
                last = null; // a pause never turns into one giant simulation step
                handle = clock.requestFrame(frame);
            },
            stop,
            resize(w, h) {
                renderer.setSize(w, h, false);
                world.resize(w, h);
            },
            dispose() {
                if (disposed) return;
                disposed = true;
                stop();
                world.dispose();
                renderer.dispose();
            },
            // Not part of the contract: lets tests inspect what dispose() frees.
            scene: world.scene,
        };

        // Compile every shader and upload the caustics before the first frame (the contract
        // lets create() return a promise). Without this the first seconds of the overlay
        // hitch while programs link, worst on software GL right after other savers ran.
        for (const texture of world.textures) renderer.initTexture?.(texture);
        const compiled = renderer.compileAsync ? renderer.compileAsync(world.scene, world.camera) : null;
        return Promise.resolve(compiled).then(() => instance);
    },
};
