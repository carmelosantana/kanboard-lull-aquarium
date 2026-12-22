// Repeat-run determinism check in a real browser: create the saver on a fresh canvas N times with
// the same seed, step the same frames, hash the pixels, and diff any run that differs from the
// first. Mirrors Lull's `deterministic` check, but repeats it so an intermittent mismatch shows up.
//
// From the harness (kanboard-plugins/):
//   PLAYWRIGHT=$PWD/node_modules/playwright node LullAquarium/Test/e2e/determinism-check.mjs [quality] [runs]
// Exit 1 when any run differs. CHROME_ARGS overrides the browser flags (default: the host GPU).

import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFileSync, statSync} from 'node:fs';
import {dirname, extname, join, normalize, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGINS = resolve(HERE, '../../..');
const quality = process.argv[2] || 'high';
const runs = Number(process.argv[3] || 8);
const frames = Number(process.env.FRAMES || 120);

const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript'};
const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (path === '/blank') { res.writeHead(200, {'content-type': 'text/html'}).end('<!DOCTYPE html><html><body style="margin:0;background:#000"></body></html>'); return; }
    const file = join(PLUGINS, path);
    if (!file.startsWith(PLUGINS) || !(path.startsWith('/Lull/') || path.startsWith('/LullAquarium/'))) { res.writeHead(403).end(); return; }
    try {
        if (!statSync(file).isFile()) throw new Error('not a file');
        res.writeHead(200, {'content-type': TYPES[extname(file)] || 'application/octet-stream'}).end(readFileSync(file));
    } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({args: (process.env.CHROME_ARGS || '--enable-gpu --ignore-gpu-blocklist').split(' ').filter(Boolean)});
const page = await browser.newPage({viewport: {width: 960, height: 540}});
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); else if (process.env.HIDE !== undefined) console.log(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`${origin}/blank`);

const result = await page.evaluate(async ({origin, quality, runs, frames, aa, hide, noAsync}) => {
    const T = await import(`${origin}/Lull/Assets/vendor/three/three.module.js`);
    // AA=0|1 forces the renderer's antialias flag (diagnosis only).
    // NOASYNC=1 hides compileAsync, so create() skips the parallel warm-up (diagnosis only).
    class Renderer extends T.WebGLRenderer { constructor(o) { super(aa === null ? o : {...o, antialias: aa}); if (noAsync) this.compileAsync = undefined; } }
    const THREE = {...T, WebGLRenderer: Renderer};
    const {default: saver} = await import(`${origin}/LullAquarium/Assets/js/aquarium.js`);
    const mulberry = (seed) => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const scratch = document.createElement('canvas');
    const s2d = scratch.getContext('2d', {willReadFrequently: true});
    const out = [];
    let first = null;
    for (let r = 0; r < runs; r++) {
        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'width:960px;height:540px;display:block';
        document.body.appendChild(canvas);
        let t = 0, next = 1, queue = new Map();
        const clock = {
            now: () => t,
            requestFrame: (cb) => { const h = next++; queue.set(h, cb); return h; },
            cancelFrame: (h) => queue.delete(h),
        };
        const inst = await saver.create(canvas, {
            THREE, seed: 1, rng: mulberry(1), reducedMotion: false, quality, clock,
            pixelRatio: 1, onError: (e) => console.error(String(e)), contract: 1,
        });
        inst.resize(960, 540);
        // HIDE=i,j hides scene children by index (diagnosis only).
        for (const i of hide) inst.scene.children[i].visible = false;
        if (r === 0) console.log('children: ' + inst.scene.children.map((o, i) => i + ':' + (o.isPoints ? 'points' : o.isInstancedMesh ? 'instanced' + o.count : 'mesh')).join(' '));
        inst.start();
        for (let i = 0; i < frames; i++) {
            t += 1000 / 60;
            const run = queue;
            queue = new Map();
            for (const cb of run.values()) cb(t);
        }
        scratch.width = canvas.width;
        scratch.height = canvas.height;
        s2d.drawImage(canvas, 0, 0);
        const px = s2d.getImageData(0, 0, scratch.width, scratch.height).data;
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', px))).slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
        let diff = null;
        if (!first) first = new Uint8Array(px);
        else {
            let n = 0, max = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
            for (let i = 0; i < px.length; i += 4) {
                const d = Math.max(Math.abs(px[i] - first[i]), Math.abs(px[i + 1] - first[i + 1]), Math.abs(px[i + 2] - first[i + 2]));
                if (d) {
                    n++; max = Math.max(max, d);
                    const p = i / 4, x = p % scratch.width, y = Math.floor(p / scratch.width);
                    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
                }
            }
            diff = n ? {pixels: n, maxDelta: max, box: [x0, y0, x1, y1]} : null;
        }
        out.push({run: r, hash, diff});
        inst.stop();
        inst.dispose();
        canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
        canvas.remove();
    }
    return out;
}, {origin, quality, runs, frames, aa: process.env.AA === undefined ? null : process.env.AA === '1', noAsync: process.env.NOASYNC === '1', hide: (process.env.HIDE || '').split(',').filter(Boolean).map(Number)});

for (const r of result) console.log(JSON.stringify(r));
const hashes = new Set(result.map((r) => r.hash));
console.log(`quality ${quality}: ${runs} runs, ${hashes.size} distinct frame${hashes.size === 1 ? '' : 's'}; errors: ${errors.length ? errors.slice(0, 3).join(' | ') : 'none'}`);
await browser.close();
server.close();
process.exit(hashes.size === 1 && errors.length === 0 ? 0 : 1);
