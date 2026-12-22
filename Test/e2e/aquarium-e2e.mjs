// LullAquarium live E2E on the throwaway kb-e2e-lull-aquarium stack (http://localhost:18255, made-up data).
// From the harness (kanboard-plugins/), with Lull and Harbor checked out next to this plugin:
//   docker compose -f LullAquarium/Test/e2e/docker-compose.yml up -d
//   PLAYWRIGHT=$PWD/node_modules/playwright node LullAquarium/Test/e2e/aquarium-e2e.mjs
//   docker compose -f LullAquarium/Test/e2e/docker-compose.yml down -v
// Evidence (WebP) goes to $AQUARIUM_E2E_OUT (default: reports/lull-aquarium-e2e in the harness).
// CHROME_ARGS overrides the browser flags (default: use the host GPU; Lull's own E2E uses SwiftShader).
import {execFileSync, spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = 'http://localhost:18255';
const CONTAINER = 'kb-e2e-lull-aquarium';
const OUT = process.env.AQUARIUM_E2E_OUT || resolve(HERE, '../../../reports/lull-aquarium-e2e');
mkdirSync(OUT, {recursive: true});

const results = [];
const consoleErrors = [];
const record = (step, ok, evidence) => {
    results.push({step, ok, evidence});
    console.log(`${ok ? 'PASS' : 'FAIL'} ${step} :: ${typeof evidence === 'string' ? evidence : JSON.stringify(evidence)}`);
};
const check = (cond, msg) => { if (!cond) throw new Error(msg); };
async function step(name, page, fn) {
    try {
        record(name, true, (await fn()) ?? 'ok');
    } catch (e) {
        const shot = join(OUT, `fail-${name.replace(/[^a-z0-9]+/gi, '-')}.png`);
        try { await page.screenshot({path: shot}); } catch { /* page gone */ }
        record(name, false, `${e.message.split('\n')[0]} (shot ${shot})`);
    }
}

// ── Seed (made-up data) ─────────────────────────────────────────────────────
const PHP = `$in = json_decode(stream_get_contents(STDIN), true);
$p = new PDO('sqlite:/var/www/app/data/db.sqlite');
$p->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$s = $p->prepare($in['sql']); $s->execute($in['params']);
echo json_encode($s->columnCount() ? $s->fetchAll(PDO::FETCH_ASSOC) : []);`;
function sql(query, params = []) {
    const r = spawnSync('docker', ['exec', '-i', CONTAINER, 'php', '-r', PHP], {input: JSON.stringify({sql: query, params}), encoding: 'utf8'});
    if (r.status !== 0) throw new Error(`sql failed: ${r.stderr || r.stdout}`);
    return JSON.parse(r.stdout || '[]');
}
const setting = (option, value) => {
    if (sql('SELECT 1 FROM settings WHERE option = ?', [option]).length) sql('UPDATE settings SET value = ? WHERE option = ?', [value, option]);
    else sql('INSERT INTO settings (option, value) VALUES (?, ?)', [option, value]);
};
const appToken = sql("SELECT value FROM settings WHERE option = 'api_token'")[0].value;
setting('application_url', `${BASE}/`);
let rpcId = 1;
async function rpc(method, params = {}) {
    const res = await fetch(`${BASE}/jsonrpc.php`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`jsonrpc:${appToken}`).toString('base64')},
        body: JSON.stringify({jsonrpc: '2.0', method, id: rpcId++, params}),
    });
    const json = await res.json();
    if (json.error) throw new Error(`${method}: ${JSON.stringify(json.error)}`);
    return json.result;
}
const PASSWORD = 'aquarium-e2e-pass-1';
let robin = (await rpc('getUserByName', {username: 'robin.e2e'}))?.id;
if (!robin) robin = await rpc('createUser', {username: 'robin.e2e', password: PASSWORD, name: 'Robin Example', role: 'app-user'});
await rpc('createProject', {name: 'Aquarium demo board', owner_id: robin}).catch(() => null);
const theme = (t) => sql('UPDATE users SET theme = ? WHERE id IN (?, 1)', [t, robin]);
sql("DELETE FROM user_has_metadata WHERE name LIKE 'lull_%'");

// ── Browser helpers ─────────────────────────────────────────────────────────
const args = (process.env.CHROME_ARGS || '--enable-gpu --ignore-gpu-blocklist').split(' ').filter(Boolean);
const browser = await chromium.launch({headless: true, args});
const VIEWS = {
    desktop: {viewport: {width: 1280, height: 800}, deviceScaleFactor: 1},
    phone: {viewport: {width: 375, height: 812}, deviceScaleFactor: 2, isMobile: true, hasTouch: true},
};
const shots = [];
async function shot(page, name, locator = null) {
    const png = join(OUT, `${name}.png`);
    const webp = join(OUT, `${name}.webp`);
    if (locator) await locator.screenshot({path: png});
    else await page.screenshot({path: png});
    execFileSync('convert', [png, '-strip', '-quality', '80', webp]);
    rmSync(png);
    shots.push({name: `${name}.webp`, kb: Math.round(statSync(webp).size / 1024)});
    return webp;
}
async function context(view, {reducedMotion = 'no-preference'} = {}) {
    const ctx = await browser.newContext({...VIEWS[view], reducedMotion});
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[${view}] ${m.text()}`); });
    page.on('pageerror', (e) => consoleErrors.push(`[${view}] pageerror ${e.message}`));
    return {ctx, page};
}
async function login(page, user, pass) {
    await page.goto(`${BASE}/?controller=AuthController&action=login`);
    await page.fill('input[name="username"]', user);
    await page.fill('input[name="password"]', pass);
    await Promise.all([page.waitForNavigation(), page.click('button[type="submit"], input[type="submit"]')]);
}
const shellState = (page) => page.evaluate(() => (window.LullShell && window.LullShell.state ? window.LullShell.state() : 'missing'));
async function waitState(page, want, ms = 20000) {
    const until = Date.now() + ms;
    let s;
    while (Date.now() < until) {
        s = await shellState(page);
        if (want.includes(s)) return s;
        await page.waitForTimeout(100);
    }
    throw new Error(`overlay state ${s}, wanted ${want.join('|')}`);
}
const settingsUrl = (uid) => `${BASE}/?controller=LullSettingsController&action=show&plugin=Lull&user_id=${uid}`;
async function openFromMenu(page) {
    await page.goto(`${BASE}/?controller=DashboardController&action=show`);
    await page.click('[data-slot="user-menu-trigger"], .header .dropdown > a.dropdown-menu');
    await page.click('[data-lull-start]:visible');
}

// ── 1. Settings: Aquarium is offered with its thumbnail; choose it ──────────
theme('light');
{
    const {ctx, page} = await context('desktop');
    await login(page, 'robin.e2e', PASSWORD);
    await step('settings offer Aquarium with its thumbnail', page, async () => {
        await page.goto(settingsUrl(robin));
        const radio = page.locator('input[name="lull_saver"][value="aquarium"]');
        check(await radio.count() === 1, 'no aquarium radio');
        const option = page.locator('.lull-picker label, .lull-picker [role="radio"], .lull-picker > *').filter({has: radio}).first();
        const text = (await option.innerText()).trim();
        check(/Aquarium/.test(text), `option text "${text}"`);
        const img = option.locator('img');
        check(await img.count() >= 1, 'no thumbnail image');
        const loaded = await img.first().evaluate((el) => el.complete && el.naturalWidth > 0 ? `${el.naturalWidth}×${el.naturalHeight}` : null);
        check(loaded, 'thumbnail did not load');
        return `option "${text.replace(/\s+/g, ' ')}", thumbnail ${loaded}`;
    });
    await step('saving Aquarium keeps it selected', page, async () => {
        await page.check('input[name="lull_saver"][value="aquarium"]');
        await Promise.all([page.waitForNavigation(), page.click('form.lull-form button[type="submit"]')]);
        check(await page.locator('.alert-success').count() > 0, 'no success flash');
        check(await page.isChecked('input[name="lull_saver"][value="aquarium"]'), 'not kept');
        return 'saved';
    });
    await ctx.close();
}

// ── 2. Matrix: settings and the running overlay, desktop/phone × light/dark ──
for (const [view, t] of [['desktop', 'light'], ['desktop', 'dark'], ['phone', 'light'], ['phone', 'dark']]) {
    theme(t);
    const {ctx, page} = await context(view);
    await login(page, 'robin.e2e', PASSWORD);
    const tag = `${view}-${t}`;
    await step(`[${tag}] settings page`, page, async () => {
        await page.goto(settingsUrl(robin));
        await page.locator('input[name="lull_saver"][value="aquarium"]').scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        return await shot(page, `settings-${tag}`);
    });
    await step(`[${tag}] the aquarium runs full screen in the overlay`, page, async () => {
        await openFromMenu(page);
        const s = await waitState(page, ['running', 'fallback']);
        await page.waitForTimeout(4000);
        const shown = await page.$eval('.lull-overlay', (el) => el.dataset.saver);
        check(s === 'running' && shown === 'aquarium', `state ${s}, showing ${shown}`);
        const box = await page.locator('.lull-overlay').boundingBox();
        check(box && box.width === VIEWS[view].viewport.width && box.height === VIEWS[view].viewport.height, `overlay box ${JSON.stringify(box)}`);
        const canvas = await page.$eval('.lull-overlay canvas', (c) => ({w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight}));
        check(canvas.w > 0 && canvas.h > 0, 'empty canvas');
        await shot(page, `overlay-${tag}`);
        return `state ${s}, ${box.width}×${box.height}, buffer ${canvas.w}×${canvas.h}`;
    });
    await step(`[${tag}] the first input dismisses it`, page, async () => {
        const before = page.url();
        if (view === 'phone') await page.touchscreen.tap(30, 30);
        else await page.keyboard.press('s');
        await page.waitForTimeout(600);
        check(await shellState(page) === 'closed', 'still open');
        check(await page.locator('.lull-overlay').count() === 0, 'overlay element left behind');
        check(page.url() === before, `navigated to ${page.url()}`);
        return 'dismissed, no navigation';
    });
    await step(`[${tag}] it opens again after a dismiss`, page, async () => {
        await openFromMenu(page);
        await waitState(page, ['running']);
        await page.waitForTimeout(1500);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(600);
        check(await shellState(page) === 'closed', 'still open');
        return 'reopened and closed';
    });
    await ctx.close();
}

// ── 3. Reduced motion still runs the aquarium ───────────────────────────────
theme('light');
{
    const {ctx, page} = await context('desktop', {reducedMotion: 'reduce'});
    await login(page, 'robin.e2e', PASSWORD);
    await step('reduced motion runs the calm aquarium', page, async () => {
        await openFromMenu(page);
        const s = await waitState(page, ['running', 'fallback']);
        await page.waitForTimeout(3000);
        check(s === 'running', `state ${s}`);
        await shot(page, 'overlay-desktop-reduced-motion');
        await page.keyboard.press('Escape');
        return `state ${s}`;
    });
    await ctx.close();
}

// ── 4. Admin: Lull lists the aquarium with no errors or warnings ────────────
for (const t of ['light', 'dark']) {
    theme(t);
    const {ctx, page} = await context('desktop');
    await login(page, 'admin', 'admin');
    await step(`[admin-${t}] Lull's admin page lists Aquarium from LullAquarium`, page, async () => {
        await page.goto(`${BASE}/?controller=LullAdminController&action=show&plugin=Lull`);
        const body = await page.locator('body').innerText();
        check(/Aquarium/.test(body) && /LullAquarium/.test(body), 'aquarium not listed');
        const row = page.locator('tr, li, .lull-saver, section').filter({hasText: 'LullAquarium'}).last();
        const rowText = (await row.innerText()).replace(/\s+/g, ' ').trim();
        check(!/error|warning|could not|must/i.test(rowText), `problem shown: ${rowText}`);
        await shot(page, `admin-${t}`);
        return rowText.slice(0, 160);
    });
    await ctx.close();
}

await browser.close();
theme('light');

const ours = consoleErrors.filter((e) => !/Content Security Policy/.test(e));
record('no console errors', ours.length === 0, ours.length ? ours.slice(0, 5) : 'none');
writeFileSync(join(OUT, 'results.json'), JSON.stringify({results, shots, consoleErrors}, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed; shots: ${shots.map((s) => `${s.name} (${s.kb} KB)`).join(', ')}`);
process.exit(failed ? 1 : 0);
