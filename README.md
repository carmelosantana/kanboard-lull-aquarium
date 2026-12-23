# Lull Aquarium

A calm fish-tank screensaver for [Lull](https://github.com/carmelosantana/kanboard-lull), the Kanboard
screensaver shell. Five invented species school over a sand floor among rocks and kelp, with caustics,
god rays, rising bubbles, depth fog and a slow camera drift. Everything is procedural: no images or
textures are downloaded, and the same seed always gives the same tank.

## Entries

The plugin holds one aquarium per AI model, all built from the same brief. This page describes the first one,
**Aquarium (Opus)**. The others live in `entries/`, each as the exact file blind judges scored in Lull's eval.
GLM and Muse scored under 60, so they play in rotation only as favorites.

## Install

1. Install Lull 0.1.0 or later. Lull Aquarium requires it.
2. Install Lull Aquarium from ModMenu, or unzip the release into `plugins/LullAquarium`.
3. In Lull's settings, pick any of the aquariums, or rotate them all.

Needs Kanboard 1.2.47 or later and PHP 8.4 or later. The plugin adds no routes, settings or tables.

## The tank

| Species | Body | Markings | Habit |
| --- | --- | --- | --- |
| Glassfin | slim spindle, forked tail | glowing lateral line | tight schools, upper water |
| Dartback | torpedo, lyre tail | chevrons | fast schools, mid water |
| Moonplate | tall disc with sails | broad bands | loose groups, slow |
| Lanternpuff | round, fan tail | glowing spots | loners near the rocks |
| Silk eel | long ribbon | shifting gradient | whole-body wave along the sand |

- **Schooling.** Boids steering per species (separation from every fish, alignment and cohesion with
  their own kind), look-ahead wall and rock avoidance, a preferred depth band and a turn-rate limit.
- **Drawing.** One instanced draw per species, all sharing one shader program; the body wave is done in
  the vertex shader. 12 draw calls and 8 programs at every quality. Shaders compile and the caustics
  upload inside `create()`, before the first frame.
- **Quality.** `low`, `medium` and `high` scale the fish (28, 64, 120), bubbles, kelp, god rays, the
  caustics texture and mesh detail. Phones get `low` from Lull.
- **Reduced motion.** Fish swim at 30 % speed with slower tails and turns; caustics, kelp, bubbles and
  the camera drift slow down to match.

## Development

The saver is buildless JavaScript under `Assets/js/`: `sim/` is plain logic (seeded RNG, species,
boids, spawn, meshes, caustics) and `render/` builds the three.js scene from it, using Lull's copy of
three.js passed in as `ctx.THREE`.

```bash
node --test 'Test/js/*.test.mjs'                 # simulation and three.js integration
../testing/run-plugin-tests.sh LullAquarium       # PHPUnit, from the harness; also runs the node suite
node ../Lull/tools/eval.mjs aquarium              # Lull's eval harness, scored against spec.json
```

Live check on a throwaway Kanboard with Lull mounted (desktop and phone, light and dark, reduced
motion, Lull's admin page), from the harness:

```bash
docker compose -f LullAquarium/Test/e2e/docker-compose.yml up -d
PLAYWRIGHT=$PWD/node_modules/playwright node LullAquarium/Test/e2e/aquarium-e2e.mjs
docker compose -f LullAquarium/Test/e2e/docker-compose.yml down -v
```

`spec.json`'s budgets are set for Lull's eval harness as it runs by default: SwiftShader (software
GL), medium quality, 960×540. On a real GPU the tank holds 60 fps with under 1 ms of script a frame.

The three.js integration tests import `../Lull/Assets/vendor/three/three.module.js`, so check Lull out
next to this plugin. `Test/e2e/render-check.mjs` renders every quality in headless Chromium and reports
draw calls, triangles and console errors; `THUMBNAIL=… node Test/e2e/render-check.mjs` re-renders the
settings thumbnail.

## Licence

MIT. The thumbnail is rendered by the saver itself and is covered by the same licence.
