// Renders the saver in headless Chromium at each quality and reports shader/console errors,
// real draw calls and triangles, and saves a frame per run. Not the Lull eval harness: a
// quick check that works before Lull's harness exists.
//
// From the harness (kanboard-plugins/):
//   PLAYWRIGHT=$PWD/node_modules/playwright node LullAquarium/Test/e2e/render-check.mjs [outDir]
// THUMBNAIL=LullAquarium/Assets/img/aquarium.png renders only the 320×180 settings thumbnail.

import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdirSync, readFileSync, statSync} from 'node:fs';
import {dirname, extname, join, normalize, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGINS = resolve(HERE, '../../..');
const OUT = resolve(process.argv[2] || join(HERE, '../../../reports/lull-aquarium'));
mkdirSync(OUT, {recursive: true});

const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png'};
const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = join(PLUGINS, path);
    if (!file.startsWith(PLUGINS) || !(path.startsWith('/Lull/') || path.startsWith('/LullAquarium/'))) { res.writeHead(403).end(); return; }
    try {
        if (!statSync(file).isFile()) throw new Error('not a file');
        res.writeHead(200, {'content-type': TYPES[extname(file)] || 'application/octet-stream'}).end(readFileSync(file));
    } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/LullAquarium/Test/e2e/preview.html`;

const browser = await chromium.launch({args: (process.env.CHROME_ARGS || '--enable-gpu --ignore-gpu-blocklist --use-angle=default').split(' ')});
const results = [];
let failed = false;

if (process.env.THUMBNAIL) {
    const page = await browser.newPage({viewport: {width: 320, height: 180}});
    await page.goto(`${base}?seed=7&quality=high&reduced=0&virtual=1`);
    await page.waitForFunction(() => window.lullReady || window.lullError, null, {timeout: 30000});
    await page.evaluate(() => window.lullStep(300));
    await page.screenshot({path: resolve(process.env.THUMBNAIL)});
    console.log(`thumbnail: ${resolve(process.env.THUMBNAIL)}`);
    await browser.close();
    server.close();
    process.exit(0);
}

for (const [quality, reduced, w, h] of [['low', 0, 1280, 720], ['medium', 0, 1280, 720], ['high', 0, 1920, 1080], ['medium', 1, 1280, 720], ['low', 0, 390, 844]]) {
    const page = await browser.newPage({viewport: {width: w, height: h}});
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${base}?seed=7&quality=${quality}&reduced=${reduced}&virtual=1`);
    await page.waitForFunction(() => window.lullReady || window.lullError, null, {timeout: 30000});
    const stats = await page.evaluate(() => window.lullStep(240));
    const gpu = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
    });
    // Drive one virtual frame per animation frame and time both the CPU side of each
    // frame and the interval between frames (meaningful only on a real GPU).
    const ms = await page.evaluate(async () => {
        const cpu = [], gaps = [];
        let prev = await new Promise((r) => requestAnimationFrame(r));
        for (let i = 0; i < 180; i++) {
            const t0 = performance.now();
            window.lullStep(1);
            cpu.push(performance.now() - t0);
            const t = await new Promise((r) => requestAnimationFrame(r));
            gaps.push(t - prev);
            prev = t;
        }
        const p = (a, q) => [...a].sort((x, y) => x - y)[Math.floor(a.length * q)];
        return {cpuP50: p(cpu, 0.5), cpuP95: p(cpu, 0.95), frameP95: p(gaps, 0.95), fps: 1000 / (gaps.reduce((x, y) => x + y, 0) / gaps.length)};
    });
    const shot = join(OUT, `aquarium-${quality}${reduced ? '-reduced' : ''}-${w}x${h}.png`);
    await page.screenshot({path: shot});
    await page.evaluate(() => window.lullDispose());
    const row = {quality, reduced: Boolean(reduced), viewport: `${w}x${h}`, ...stats, frameMs: ms, gpu, errors, shot};
    results.push(row);
    if (errors.length) failed = true;
    console.log(JSON.stringify(row));
    await page.close();
}

await browser.close();
server.close();
process.exit(failed ? 1 : 0);
